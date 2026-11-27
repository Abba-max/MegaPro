import hashlib
import logging
from datetime import timedelta
from django.utils import timezone

logger = logging.getLogger(__name__)


def extract_ip(request) -> str | None:
    if not request:
        return None
    xff = request.META.get('HTTP_X_FORWARDED_FOR')
    if xff:
        return xff.split(',')[0].strip()
    return request.META.get('REMOTE_ADDR')


def parse_user_agent(ua: str) -> tuple[str, str, str]:
    """Return (device_type, browser, os_name) from User-Agent string."""
    if not ua:
        return ('desktop', 'Navigateur', 'Inconnu')
    ua_l = ua.lower()

    # Device type
    if any(t in ua_l for t in ('ipad', 'tablet', 'playbook', 'silk')) or (
        'android' in ua_l and 'mobile' not in ua_l
    ):
        device = 'tablet'
    elif any(m in ua_l for m in ('mobi', 'iphone', 'ipod', 'android', 'opera mini', 'iemobile')):
        device = 'mobile'
    else:
        device = 'desktop'

    # Browser
    if 'edg/' in ua_l or 'edge/' in ua_l:
        browser = 'Edge'
    elif 'opr/' in ua_l or 'opera' in ua_l:
        browser = 'Opera'
    elif 'samsungbrowser' in ua_l:
        browser = 'Samsung Internet'
    elif 'chrome/' in ua_l and 'safari/' in ua_l:
        browser = 'Chrome'
    elif 'firefox/' in ua_l:
        browser = 'Firefox'
    elif 'safari/' in ua_l and 'chrome/' not in ua_l:
        browser = 'Safari'
    else:
        browser = 'Navigateur Web'

    # OS
    if 'android' in ua_l:
        os_name = 'Android'
    elif 'iphone' in ua_l or 'ipad' in ua_l or 'ios' in ua_l:
        os_name = 'iOS'
    elif 'windows' in ua_l:
        os_name = 'Windows'
    elif 'mac os' in ua_l or 'macintosh' in ua_l:
        os_name = 'macOS'
    elif 'linux' in ua_l:
        os_name = 'Linux'
    else:
        os_name = 'Autre OS'

    return (device, browser, os_name)


def resolve_session_key(request=None, explicit_key: str | None = None) -> str:
    if explicit_key and len(str(explicit_key).strip()) >= 8:
        return str(explicit_key).strip()[:64]
    if request:
        hdr = request.META.get('HTTP_X_VISITOR_ID', '').strip()
        if len(hdr) >= 8:
            return hdr[:64]
        ip = extract_ip(request) or '0.0.0.0'
        ua = request.META.get('HTTP_USER_AGENT', '')
        digest = hashlib.sha256(f"{ip}|{ua}".encode('utf-8')).hexdigest()[:24]
        return f"srv-{digest}"
    return ''


def get_user_display_role(user) -> tuple[str, str]:
    """Return (display_name, role_label_fr) for a User or anonymous."""
    if not user or not getattr(user, 'is_authenticated', False):
        return ('', 'Visiteur')
    full_name = f"{user.first_name} {user.last_name}".strip() or user.username
    if user.is_staff or user.is_superuser or user.user_type == 'admin':
        role = 'Admin'
    elif user.user_type == 'owner':
        role = 'Bailleur'
    else:
        cat_map = {'1': 'Étudiant', '2': 'Parent', '3': 'Résident', '4': 'Visiteur'}
        role = cat_map.get(str(user.visitor_category or '1'), 'Étudiant')
    return (full_name, role)


def get_or_create_session(
    request=None,
    session_key: str | None = None,
    user=None,
    path: str = '',
    referrer: str = '',
    estate=None,
):
    from .models import VisitorSession, ActivityEvent

    s_key = resolve_session_key(request, session_key)
    if not s_key:
        return None

    auth_user = user if (user and getattr(user, 'is_authenticated', False)) else None
    if not auth_user and request and getattr(request, 'user', None) and request.user.is_authenticated:
        auth_user = request.user

    ip = extract_ip(request)
    ua = request.META.get('HTTP_USER_AGENT', '') if request else ''
    device, browser, os_name = parse_user_agent(ua)

    session, created = VisitorSession.objects.get_or_create(
        session_key=s_key,
        defaults={
            'user': auth_user,
            'ip_address': ip,
            'user_agent': ua[:1000],
            'device_type': device,
            'browser': browser,
            'os': os_name,
            'referrer': (referrer or '')[:500],
            'landing_page': (path or '/')[:255],
            'current_page': (path or '/')[:255],
            'current_estate': estate,
        },
    )

    dirty_fields = ['last_seen']
    if auth_user and session.user_id != auth_user.id:
        session.user = auth_user
        dirty_fields.append('user')
        # Stitch prior anonymous events in this session to the newly authenticated user
        ActivityEvent.objects.filter(session=session, user__isnull=True).update(user=auth_user)

    if ip and session.ip_address != ip:
        session.ip_address = ip
        dirty_fields.append('ip_address')
    if ua and not session.user_agent:
        session.user_agent = ua[:1000]
        session.device_type = device
        session.browser = browser
        session.os = os_name
        dirty_fields.extend(['user_agent', 'device_type', 'browser', 'os'])
    if path and not path.startswith('/app-admin'):
        session.current_page = path[:255]
        dirty_fields.append('current_page')
    if estate is not None:
        session.current_estate = estate
        dirty_fields.append('current_estate')

    if not created:
        session.save(update_fields=list(set(dirty_fields)))
    return session


def record_activity(
    event_type: str,
    action_label: str,
    request=None,
    user=None,
    session_key: str | None = None,
    estate=None,
    room_category=None,
    path: str = '',
    referrer: str = '',
    metadata: dict | None = None,
    dedupe_seconds: int = 0,
):
    """Safely record an ActivityEvent and update its VisitorSession."""
    try:
        from .models import ActivityEvent

        auth_user = user if (user and getattr(user, 'is_authenticated', False)) else None
        if not auth_user and request and getattr(request, 'user', None) and request.user.is_authenticated:
            auth_user = request.user

        session = get_or_create_session(
            request=request,
            session_key=session_key,
            user=auth_user,
            path=path,
            referrer=referrer,
            estate=estate,
        )
        if not auth_user and session and session.user_id:
            auth_user = session.user

        if dedupe_seconds > 0:
            cutoff = timezone.now() - timedelta(seconds=dedupe_seconds)
            qs = ActivityEvent.objects.filter(event_type=event_type, created_at__gte=cutoff)
            if session:
                qs = qs.filter(session=session)
            elif auth_user:
                qs = qs.filter(user=auth_user)
            if estate:
                qs = qs.filter(estate=estate)
            if path:
                qs = qs.filter(path=path[:255])
            if qs.exists():
                return qs.first()

        ip = extract_ip(request) or (session.ip_address if session else None)
        ua = request.META.get('HTTP_USER_AGENT', '') if request else (session.user_agent if session else '')
        device, _, _ = parse_user_agent(ua)

        event = ActivityEvent.objects.create(
            session=session,
            user=auth_user,
            estate=estate,
            room_category=room_category,
            event_type=event_type,
            action_label=action_label[:255],
            path=(path or '')[:255],
            metadata=metadata or {},
            ip_address=ip,
            device_type=device,
        )

        if session:
            if event_type in ('page_view', 'estate_view', 'map_explore'):
                session.page_views_count = (session.page_views_count or 0) + 1
            session.actions_count = (session.actions_count or 0) + 1
            session.save(update_fields=['page_views_count', 'actions_count', 'last_seen'])

        return event
    except Exception as exc:
        logger.warning("record_activity error (%s): %s", event_type, exc)
        return None


def backfill_existing_activities():
    """
    One-time idempotent backfill of existing DB records into ActivityEvent
    so historical users, estates, bookings, reviews, messages, and logins appear immediately.
    """
    try:
        from .models import (
            ActivityEvent, User, Estate, Reservation, QuickOrder,
            Review, ContactRequest, Message, AuditLog
        )
        if ActivityEvent.objects.filter(metadata__backfilled=True).exists():
            return

        to_insert = []

        for u in User.objects.all():
            name, role = get_user_display_role(u)
            ev = ActivityEvent(
                user=u,
                event_type='auth_signup',
                action_label=f"Inscription sur la plateforme ({role})",
                path='/signup',
                metadata={'backfilled': True, 'actor_name': name, 'role': role},
            )
            ev._backfill_dt = u.date_joined
            to_insert.append(ev)

        for e in Estate.objects.select_related('owner').all():
            ev = ActivityEvent(
                user=e.owner,
                estate=e,
                event_type='estate_created',
                action_label=f"Publication de la cité « {e.name} » ({e.location})",
                path=f"/housing/{e.id}",
                metadata={'backfilled': True, 'location': e.location},
            )
            ev._backfill_dt = e.publishedAt
            to_insert.append(ev)

        for r in Reservation.objects.select_related('user', 'room_category__estate').all():
            est = r.room_category.estate if r.room_category else None
            ev = ActivityEvent(
                user=r.user,
                estate=est,
                room_category=r.room_category,
                event_type='booking_created',
                action_label=f"Réservation : {r.room_category.name if r.room_category else 'Chambre'} à {est.name if est else 'Cité'}",
                path=f"/housing/{est.id}" if est else '/dashboard',
                metadata={'backfilled': True, 'status': r.status, 'total_price': float(r.total_price or 0)},
            )
            ev._backfill_dt = r.created_at
            to_insert.append(ev)

        for o in QuickOrder.objects.select_related('user', 'estate', 'room_category').all():
            ev = ActivityEvent(
                user=o.user,
                estate=o.estate,
                room_category=o.room_category,
                event_type='booking_created',
                action_label=f"Demande de réservation par {o.name} sur « {o.estate.name} »",
                path=f"/housing/{o.estate_id}",
                metadata={'backfilled': True, 'guest_name': o.name, 'status': o.status},
            )
            ev._backfill_dt = o.created_at
            to_insert.append(ev)

        for rev in Review.objects.select_related('user', 'estate').all():
            ev = ActivityEvent(
                user=rev.user,
                estate=rev.estate,
                event_type='review_created',
                action_label=f"Avis {rev.rating}★ laissé sur « {rev.estate.name} »",
                path=f"/housing/{rev.estate_id}",
                metadata={'backfilled': True, 'rating': rev.rating, 'comment': rev.comment[:140], 'guest_name': rev.name},
            )
            ev._backfill_dt = rev.created_at
            to_insert.append(ev)

        for c in ContactRequest.objects.select_related('user', 'estate').all():
            target = f" pour « {c.estate.name} »" if c.estate else ""
            ev = ActivityEvent(
                user=c.user,
                estate=c.estate,
                event_type='contact_submit',
                action_label=f"Message de contact envoyé par {c.name}{target}",
                path=f"/housing/{c.estate_id}" if c.estate_id else '/contact',
                metadata={'backfilled': True, 'guest_name': c.name, 'email': c.email},
            )
            ev._backfill_dt = c.submitted_at
            to_insert.append(ev)

        for m in Message.objects.select_related('sender', 'conversation__estate').all()[:100]:
            est = m.conversation.estate if m.conversation else None
            ev = ActivityEvent(
                user=m.sender,
                estate=est,
                event_type='message_send',
                action_label=f"Message envoyé à propos de « {est.name} »" if est else "Message envoyé",
                path='/messages',
                metadata={'backfilled': True},
            )
            ev._backfill_dt = m.created_at
            to_insert.append(ev)

        for al in AuditLog.objects.select_related('user').filter(action__icontains='CONNEXION')[:50]:
            ev = ActivityEvent(
                user=al.user,
                event_type='auth_login',
                action_label=f"Connexion de {al.user.username if al.user else 'utilisateur'}",
                path='/login',
                ip_address=al.ip_address,
                metadata={'backfilled': True},
            )
            ev._backfill_dt = al.created_at
            to_insert.append(ev)

        for ev in to_insert:
            ev.save()
            if getattr(ev, '_backfill_dt', None):
                ActivityEvent.objects.filter(pk=ev.pk).update(created_at=ev._backfill_dt)
    except Exception as exc:
        logger.warning("backfill_existing_activities skipped: %s", exc)
