# backend/apps/estate_app/signals.py
from django.db.models.signals import post_save, post_delete
from django.dispatch import receiver
from django.db.models import Avg
from .models import Message, User, Review, QuickOrder, Reservation, ContactRequest, Estate


def _get_ws_utils():
    from . import ws_utils
    return ws_utils


def _notify_safe(user, n_type, title_key, body_key, body_params=None, link=None):
    """Wrapper around notify_user that never raises — safe to call from signals."""
    try:
        from .notifications_utils import notify_user
        notify_user(
            user=user,
            n_type=n_type,
            title_key=title_key,
            body_key=body_key,
            body_params=body_params or {},
            link=link,
        )
    except Exception as e:
        print(f"[signals] notify_safe failed: {e}")


def _recalculate_estate_rating(estate):
    result = estate.reviews.filter(parent__isnull=True).aggregate(avg=Avg('rating'))
    avg = result['avg']
    estate.rating = f"{round(avg, 1):.1f}" if avg is not None else "0.0"
    estate.save(update_fields=['rating'])


@receiver(post_save, sender=Review)
def review_post_save(sender, instance, created, **kwargs):
    try:
        _recalculate_estate_rating(instance.estate)
        if created:
            from .activity_tracker import record_activity
            record_activity(
                event_type='review_created',
                action_label=f"Avis {instance.rating}★ laissé par {instance.name} sur « {instance.estate.name} »",
                user=instance.user,
                estate=instance.estate,
                path=f"/housing/{instance.estate_id}",
                metadata={'rating': instance.rating, 'comment': instance.comment[:140], 'guest_name': instance.name},
            )
            _notify_safe(
                user=instance.estate.owner,
                n_type='new_review',
                title_key='notification.new_review_title',
                body_key='notification.new_review_body',
                body_params={'estate': instance.estate.name, 'user': instance.name},
                link='/dashboard',
            )
    except Exception as e:
        print(f"[signals] review_post_save error: {e}")


@receiver(post_delete, sender=Review)
def review_post_delete(sender, instance, **kwargs):
    try:
        _recalculate_estate_rating(instance.estate)
    except Exception as e:
        print(f"[signals] review_post_delete error: {e}")


@receiver(post_save, sender=Message)
def message_post_save(sender, instance, created, **kwargs):
    if not created:
        return
    try:
        ws = _get_ws_utils()
        sender_name = (
            f"{instance.sender.first_name} {instance.sender.last_name}".strip()
            or instance.sender.username.split('@')[0]
        )
        ws.broadcast_chat_message(instance)
        recipient = (
            instance.conversation.owner
            if instance.sender_id == instance.conversation.client_id
            else instance.conversation.client
        )
        _notify_safe(
            user=recipient,
            n_type='new_message',
            title_key='notification.new_message_title',
            body_key='notification.new_message_body',
            body_params={'sender': sender_name, 'text': instance.text[:50]},
            link='/messages',
        )
        from .activity_tracker import record_activity
        est = instance.conversation.estate if instance.conversation else None
        record_activity(
            event_type='message_send',
            action_label=f"Message envoyé par {sender_name}" + (f" concernant « {est.name} »" if est else ""),
            user=instance.sender,
            estate=est,
            path='/messages',
        )
    except Exception as e:
        print(f"[signals] message_post_save error: {e}")


@receiver(post_save, sender=User)
def user_verification_post_save(sender, instance, created, update_fields, **kwargs):
    """
    Only fires when is_verified is explicitly saved via update_fields=['is_verified'].
    This prevents any notification during registration (create_user) or any other
    unrelated user.save() call.
    """
    # Skip: new user creation
    if created:
        return
    # Skip: save didn't explicitly target is_verified
    if not update_fields or 'is_verified' not in (update_fields or []):
        return
    # Skip: was set to False (reject action)
    if not instance.is_verified:
        return
    # Skip: not an owner
    if instance.user_type != 'owner':
        return

    _notify_safe(
        user=instance,
        n_type='verification_status',
        title_key='notification.verified_title',
        body_key='notification.verified_body',
        link='/dashboard',
    )


@receiver(post_save, sender=QuickOrder)
def quick_order_post_save(sender, instance, created, **kwargs):
    try:
        from .activity_tracker import record_activity
        if created:
            record_activity(
                event_type='booking_created',
                action_label=f"Demande de réservation par {instance.name} sur « {instance.estate.name} »",
                user=instance.user,
                estate=instance.estate,
                room_category=instance.room_category,
                path=f"/housing/{instance.estate_id}",
                metadata={'guest_name': instance.name, 'phone': instance.phone, 'status': instance.status},
            )
            _notify_safe(
                user=instance.estate.owner,
                n_type='new_booking',
                title_key='notification.new_booking_title',
                body_key='notification.new_booking_body',
                body_params={'estate': instance.estate.name, 'client': instance.name},
                link='/dashboard',
            )
        else:
            if instance.status in ['accepted', 'rejected'] and instance.user:
                _notify_safe(
                    user=instance.user,
                    n_type='new_booking',
                    title_key='notification.booking_update_title',
                    body_key=f'notification.booking_{instance.status}_body',
                    body_params={'estate': instance.estate.name},
                    link='/dashboard' if instance.status == 'accepted' else '/',
                )
    except Exception as e:
        print(f"[signals] quick_order_post_save error: {e}")


from django.contrib.auth.signals import user_logged_in, user_logged_out
from .utils import log_audit

@receiver(user_logged_in)
def log_user_login(sender, request, user, **kwargs):
    log_audit(user=user, action="CONNEXION", request=request, result="SUCCESS", details=f"Utilisateur {user.username} s'est connecté.")
    try:
        from .activity_tracker import record_activity, get_user_display_role
        name, role = get_user_display_role(user)
        record_activity(
            event_type='auth_login',
            action_label=f"Connexion de {name} ({role})",
            request=request,
            user=user,
            path='/login',
            dedupe_seconds=5,
        )
    except Exception as e:
        print(f"[signals] activity login error: {e}")

@receiver(user_logged_out)
def log_user_logout(sender, request, user, **kwargs):
    if user is None:  # logout called without an authenticated user
        return
    log_audit(user=user, action="DÉCONNEXION", request=request, result="SUCCESS", details=f"Utilisateur {user.username} s'est déconnecté.")
    try:
        from .activity_tracker import record_activity, get_user_display_role
        if user:
            name, role = get_user_display_role(user)
            record_activity(
                event_type='auth_logout',
                action_label=f"Déconnexion de {name} ({role})",
                request=request,
                user=user,
                path='/logout',
            )
    except Exception as e:
        print(f"[signals] activity logout error: {e}")


@receiver(post_save, sender=Reservation)
def reservation_activity_signal(sender, instance, created, **kwargs):
    try:
        from .activity_tracker import record_activity
        est = instance.room_category.estate if instance.room_category else None
        rc_name = instance.room_category.name if instance.room_category else 'Chambre'
        est_name = est.name if est else 'Cité'
        if created:
            record_activity(
                event_type='booking_created',
                action_label=f"Réservation demandée : {rc_name} à « {est_name} »",
                user=instance.user,
                estate=est,
                room_category=instance.room_category,
                path=f"/housing/{est.id}" if est else '/dashboard',
                metadata={'reservation_id': instance.id, 'status': instance.status, 'total_price': float(instance.total_price or 0)},
            )
        else:
            st = (instance.status or '').upper()
            if st == 'ACCEPTED':
                record_activity(
                    event_type='booking_accepted',
                    action_label=f"Réservation acceptée pour {rc_name} à « {est_name} »",
                    user=instance.user,
                    estate=est,
                    room_category=instance.room_category,
                    path='/dashboard',
                )
            elif st in ('REJECTED', 'CANCELLED'):
                ev_t = 'booking_cancelled' if st == 'CANCELLED' else 'booking_rejected'
                lbl = 'annulée' if st == 'CANCELLED' else 'refusée'
                record_activity(
                    event_type=ev_t,
                    action_label=f"Réservation {lbl} pour {rc_name} à « {est_name} »",
                    user=instance.user,
                    estate=est,
                    room_category=instance.room_category,
                    path='/dashboard',
                )
    except Exception as e:
        print(f"[signals] reservation_activity_signal error: {e}")


@receiver(post_save, sender=ContactRequest)
def contact_activity_signal(sender, instance, created, **kwargs):
    if not created:
        return
    try:
        from .activity_tracker import record_activity
        target = f" pour « {instance.estate.name} »" if instance.estate else ""
        record_activity(
            event_type='contact_submit',
            action_label=f"Demande de contact envoyée par {instance.name}{target}",
            user=instance.user,
            estate=instance.estate,
            path=f"/housing/{instance.estate_id}" if instance.estate_id else '/contact',
            metadata={'guest_name': instance.name, 'email': instance.email, 'phone': instance.phone},
        )
    except Exception as e:
        print(f"[signals] contact_activity_signal error: {e}")


@receiver(post_save, sender=Estate)
def estate_activity_signal(sender, instance, created, update_fields, **kwargs):
    if update_fields and set(update_fields) == {'rating'}:
        return
    try:
        from .activity_tracker import record_activity
        if created:
            record_activity(
                event_type='estate_created',
                action_label=f"Nouvelle cité publiée : « {instance.name} » ({instance.location})",
                user=instance.owner,
                estate=instance,
                path=f"/housing/{instance.id}",
            )
        else:
            record_activity(
                event_type='estate_updated',
                action_label=f"Mise à jour de la cité « {instance.name} »",
                user=instance.owner,
                estate=instance,
                path=f"/housing/{instance.id}",
                dedupe_seconds=30,
            )
    except Exception as e:
        print(f"[signals] estate_activity_signal error: {e}")


@receiver(post_save, sender=User)
def manage_user_profile(sender, instance, created, **kwargs):
    from .models import UserProfile
    try:
        if created:
            UserProfile.objects.get_or_create(user=instance)
        else:
            if not hasattr(instance, 'profile'):
                UserProfile.objects.get_or_create(user=instance)
    except Exception as e:
        print(f"[signals] manage_user_profile error: {e}")


def _bump_estates_cache(sender, **kwargs):
    from django.core.cache import cache
    try:
        cache.set('estates_cache_version', int(cache.get('estates_cache_version', 1)) + 1, None)
    except Exception:
        pass


for _model_name in ('Estate', 'RoomCategory', 'Room', 'Review', 'Reservation', 'QuickOrder', 'EstateImage', 'RoomImage'):
    try:
        from . import models as _m
        _cls = getattr(_m, _model_name, None)
        if _cls is not None:
            post_save.connect(_bump_estates_cache, sender=_cls, weak=False)
            post_delete.connect(_bump_estates_cache, sender=_cls, weak=False)
    except Exception:
        pass


