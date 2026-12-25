from datetime import timedelta
from django.db.models import Count, Q
from django.db.models.functions import TruncDate, ExtractHour
from django.utils import timezone
from rest_framework.decorators import throttle_classes
from .throttles import ActivityThrottle
from rest_framework import permissions, status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from .models import (
    User, Estate, RoomCategory, Review, QuickOrder, Reservation,
    ContactRequest, Conversation, Message, VisitorSession, ActivityEvent
)
from .permissions import IsEyangAdmin
from .activity_tracker import (
    record_activity, get_user_display_role, backfill_existing_activities
)


PAGE_NAME_MAP = {
    '/': 'Accueil — Liste des logements',
    '/map-search': 'Carte interactive d’Eyang',
    '/contact': 'Contact & Support',
    '/login': 'Connexion',
    '/signup': 'Inscription',
    '/dashboard': 'Espace utilisateur',
    '/profile': 'Profil personnel',
    '/messages': 'Messagerie bailleurs',
    '/privacy': 'Confidentialité',
    '/terms': 'Conditions d’utilisation',
}


def _human_page_label(path: str) -> str:
    if not path:
        return 'Accueil — Liste des logements'
    clean = path.split('?')[0].rstrip('/') or '/'
    if clean in PAGE_NAME_MAP:
        return PAGE_NAME_MAP[clean]
    if clean.startswith('/housing/'):
        return f"Fiche cité ({clean})"
    return clean


def _format_actor(user, session=None, metadata=None) -> dict:
    meta = metadata or {}
    if user:
        name, role = get_user_display_role(user)
        return {
            'user_id': user.id,
            'name': name,
            'role': role,
            'email': user.email or user.username,
            'is_authenticated': True,
        }
    guest_name = meta.get('guest_name')
    short_id = session.session_key[:6].upper() if session else 'ANON'
    return {
        'user_id': None,
        'name': guest_name or f"Visiteur #{short_id}",
        'role': 'Visiteur anonyme',
        'email': meta.get('email') or None,
        'is_authenticated': False,
    }


def _estate_image_url(estate, request) -> str | None:
    try:
        first_img = estate.images.first()
        if first_img and first_img.image:
            url = first_img.image.url
            return request.build_absolute_uri(url) if not url.startswith('http') else url
    except Exception:
        pass
    return None


@api_view(['POST'])
@permission_classes([permissions.AllowAny])
@throttle_classes([ActivityThrottle])
def track_activity_view(request):
    """Public lightweight ingestion endpoint for visitor & user activity tracking."""
    data = request.data or {}
    event_type = (data.get('event_type') or 'page_view').strip()
    path = (data.get('path') or '').strip()
    referrer = (data.get('referrer') or '').strip()
    session_key = (data.get('session_key') or '').strip()
    metadata = data.get('metadata') if isinstance(data.get('metadata'), dict) else {}

    if path.startswith('/app-admin') and event_type == 'page_view':
        return Response({'ok': True, 'ignored': 'admin_nav'}, status=status.HTTP_200_OK)

    # Heartbeat only refreshes VisitorSession.last_seen ("En direct") without adding duplicate timeline rows
    if metadata.get('heartbeat'):
        from .activity_tracker import get_or_create_session
        get_or_create_session(request=request, session_key=session_key or None, path=path, referrer=referrer)
        return Response({'ok': True, 'heartbeat': True}, status=status.HTTP_200_OK)

    estate = None
    estate_id = data.get('estate_id')
    if estate_id:
        try:
            estate = Estate.objects.filter(pk=int(estate_id)).first()
        except (ValueError, TypeError):
            estate = None
    elif path.startswith('/housing/'):
        try:
            eid = int(path.split('/housing/')[1].split('/')[0].split('?')[0])
            estate = Estate.objects.filter(pk=eid).first()
            if event_type == 'page_view':
                event_type = 'estate_view'
        except (ValueError, TypeError, IndexError):
            pass

    room_cat = None
    room_cat_id = data.get('room_category_id')
    if room_cat_id:
        try:
            room_cat = RoomCategory.objects.filter(pk=int(room_cat_id)).first()
        except (ValueError, TypeError):
            room_cat = None

    action_label = (data.get('action_label') or '').strip()
    if not action_label:
        if event_type == 'estate_view' and estate:
            action_label = f"A consulté la cité « {estate.name} » ({estate.location})"
        elif event_type == 'room_view' and room_cat:
            action_label = f"A regardé le type de chambre « {room_cat.name} » à {estate.name if estate else ''}".strip()
        elif event_type == 'search':
            q_txt = metadata.get('query') or ''
            filters_list = metadata.get('filters') or []
            summary = ', '.join(filters_list) if filters_list else 'tous critères'
            action_label = f"Recherche : « {q_txt} » ({summary})" if q_txt else f"Filtrage logements : {summary}"
        elif event_type == 'map_explore':
            action_label = "Exploration des cités sur la carte interactive"
        elif event_type == 'favorite_add' and estate:
            action_label = f"A ajouté « {estate.name} » en favori"
        elif event_type == 'contact_click' and estate:
            action_label = f"A ouvert la demande de réservation sur « {estate.name} »"
        elif event_type == 'message_start' and estate:
            action_label = f"A ouvert la discussion avec le bailleur de « {estate.name} »"
        else:
            action_label = f"Visite de la page : {_human_page_label(path)}"

    dedupe = 25 if event_type in ('page_view', 'estate_view', 'map_explore') else 5
    record_activity(
        event_type=event_type,
        action_label=action_label,
        request=request,
        session_key=session_key or None,
        estate=estate,
        room_category=room_cat,
        path=path,
        referrer=referrer,
        metadata=metadata,
        dedupe_seconds=dedupe,
    )
    return Response({'ok': True}, status=status.HTTP_201_CREATED)


def _compute_estate_diagnostics(
    e, views_cnt, uniq_vis, room_v, inquiries_cnt, bookings_cnt, accepted_cnt,
    avg_rating, revs_cnt, perks, missing_perks, avail_rooms, total_rooms
):
    """Build easy-to-understand French diagnostics, score breakdown, strengths, and tips."""
    # Score breakdown out of 100
    rating_pts = round((avg_rating / 5.0) * 35) if avg_rating > 0 else 10
    booking_pts = min(25, bookings_cnt * 8 + accepted_cnt * 5 + inquiries_cnt * 2)
    perks_pts = min(25, len(perks) * 5)
    prox_pts = 8 if (e.distance and e.distance <= 600) else (5 if (e.distance and e.distance <= 1500) else 2)
    trust_pts = (7 if e.is_verified else 2) + prox_pts
    total_score = min(99, rating_pts + booking_pts + perks_pts + trust_pts)

    strengths = []
    if e.is_verified:
        strengths.append("Identité et logement vérifiés par l’administration")
    if 'Forage' in perks:
        strengths.append("Eau assurée (Forage disponible contre les coupures)")
    if 'Groupe élec.' in perks:
        strengths.append("Secours électrique disponible (Groupe électrogène)")
    if 'WiFi' in perks:
        strengths.append("Connexion Internet WiFi incluse")
    if 'Sécurisé' in perks:
        strengths.append("Cité clôturée / sécurisée (gardien ou caméras)")
    if e.distance and e.distance <= 600:
        strengths.append(f"Très proche du campus ({e.distance} m à pied)")
    if avg_rating >= 4.0 and revs_cnt > 0:
        strengths.append(f"Excellente réputation étudiante ({avg_rating}/5 sur {revs_cnt} avis)")
    if bookings_cnt > 0:
        strengths.append(f"Déjà sollicitée ({bookings_cnt} demande(s) de réservation)")

    improvements = []
    if not e.is_verified:
        improvements.append("En attente de validation administrative")
    if revs_cnt == 0:
        improvements.append("Aucun avis étudiant publié pour le moment")
    if 'Forage' in missing_perks:
        improvements.append("Forage non renseigné (critère n°1 des étudiants)")
    if total_rooms > 0 and avail_rooms == 0:
        improvements.append("Complet : plus aucune chambre libre actuellement")
    elif views_cnt >= 5 and bookings_cnt == 0 and inquiries_cnt == 0:
        improvements.append("Consultée mais sans contact : vérifier le prix ou enrichir les photos")

    # Plain-French interest diagnostic
    if bookings_cnt > 0 and views_cnt > 0:
        diag_status = 'high'
        diag_text = f"Forte attractivité : génère des consultations ({views_cnt}) et des réservations concrètes ({bookings_cnt})."
    elif inquiries_cnt > 0:
        diag_status = 'good'
        diag_text = f"Intérêt actif : les visiteurs prennent contact avec le bailleur ({inquiries_cnt} échange(s))."
    elif views_cnt >= 3:
        diag_status = 'watch'
        diag_text = f"Cité regardée ({views_cnt} fois) mais les visiteurs hésitent encore à réserver."
    elif views_cnt > 0:
        diag_status = 'new'
        diag_text = f"Début de visibilité ({views_cnt} vue(s) enregistrée(s))."
    else:
        diag_status = 'idle'
        diag_text = "Aucune consultation enregistrée sur la période choisie."

    return {
        'score_total': total_score,
        'score_breakdown': {
            'rating_pts': rating_pts,
            'rating_max': 35,
            'booking_pts': booking_pts,
            'booking_max': 25,
            'perks_pts': perks_pts,
            'perks_max': 25,
            'trust_pts': trust_pts,
            'trust_max': 15,
        },
        'strengths': strengths[:5],
        'improvements': improvements[:3],
        'diagnostic_status': diag_status,
        'diagnostic_text': diag_text,
    }


@api_view(['GET'])
@permission_classes([IsEyangAdmin])
def admin_analytics_view(request):
    """Deep, pedagogical Admin Analytics & Activity endpoint."""
    backfill_existing_activities()

    now = timezone.now()
    period = request.query_params.get('period', '30d')
    actor_filter = request.query_params.get('actor_filter', 'all')
    event_filter = request.query_params.get('event_filter', 'all')
    estate_filter = request.query_params.get('estate_id', '')
    search_q = (request.query_params.get('q') or '').strip()

    if period == 'today':
        since = now.replace(hour=0, minute=0, second=0, microsecond=0)
    elif period == '7d':
        since = now - timedelta(days=7)
    elif period == '30d':
        since = now - timedelta(days=30)
    else:
        since = None

    today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    live_cutoff = now - timedelta(minutes=15)

    # ── 1. Live Now ("Qui fait quoi maintenant") ─────────────────────────────
    live_sessions_qs = (
        VisitorSession.objects
        .filter(last_seen__gte=live_cutoff)
        .select_related('user', 'current_estate')
        .prefetch_related('events')
        .order_by('-last_seen')[:30]
    )
    live_now = []
    live_auth_count = 0
    live_anon_count = 0
    for s in live_sessions_qs:
        actor = _format_actor(s.user, session=s)
        if actor['is_authenticated']:
            live_auth_count += 1
        else:
            live_anon_count += 1
        secs_ago = max(0, int((now - s.last_seen).total_seconds()))
        dur_mins = max(1, int((s.last_seen - s.first_seen).total_seconds() // 60))
        last_ev = s.events.first()
        live_now.append({
            'session_key': s.session_key,
            'short_id': s.session_key[:6].upper(),
            'user_id': actor['user_id'],
            'actor_name': actor['name'],
            'actor_role': actor['role'],
            'actor_email': actor['email'],
            'is_authenticated': actor['is_authenticated'],
            'device_type': s.device_type,
            'browser': s.browser,
            'os': s.os,
            'ip_address': s.ip_address,
            'current_page': s.current_page,
            'current_page_label': _human_page_label(s.current_page),
            'current_estate_id': s.current_estate_id,
            'current_estate_name': s.current_estate.name if s.current_estate else None,
            'last_action_label': last_ev.action_label if last_ev else _human_page_label(s.current_page),
            'page_views_count': s.page_views_count,
            'actions_count': s.actions_count,
            'session_duration_min': dur_mins,
            'seconds_ago': secs_ago,
            'last_seen': s.last_seen.isoformat(),
        })

    # ── 2. Period QuerySets & KPIs ───────────────────────────────────────────
    sessions_period = VisitorSession.objects.all()
    events_period = ActivityEvent.objects.all()
    if since:
        sessions_period = sessions_period.filter(last_seen__gte=since)
        events_period = events_period.filter(created_at__gte=since)

    unique_visitors = sessions_period.count()
    returning_visitors = sessions_period.filter(page_views_count__gt=1).count()
    today_visitors = VisitorSession.objects.filter(last_seen__gte=today_start).count()
    total_page_views = events_period.filter(event_type__in=['page_view', 'estate_view', 'map_explore']).count()
    total_estate_views = events_period.filter(event_type='estate_view').count()
    total_searches = events_period.filter(event_type__in=['search', 'map_explore']).count()
    avg_pages = round(total_page_views / unique_visitors, 1) if unique_visitors > 0 else 0.0

    total_users = User.objects.filter(is_active=True).count()
    students_count = User.objects.filter(is_active=True, user_type='visitor').count()
    owners_count = User.objects.filter(is_active=True, user_type='owner').count()

    total_estates = Estate.objects.count()
    published_estates = Estate.objects.filter(status='published').count()
    pending_verifications = Estate.objects.filter(status='published', is_verified=False).count()
    pending_payments = QuickOrder.objects.filter(status='paid', is_payment_verified=False).count()

    total_bookings = QuickOrder.objects.count() + Reservation.objects.count()
    total_reviews = Review.objects.count()
    total_inquiries = ContactRequest.objects.count() + Conversation.objects.count()

    # ── 3. Per-User Summary ("Qui a fait quoi — Par compte inscrit") ─────────
    all_users_qs = User.objects.all().prefetch_related(
        'activity_events__estate', 'reservations', 'quick_orders', 'reviews', 'sent_messages'
    ).order_by('-date_joined')
    users_activity_summary = []
    for u in all_users_qs:
        u_name, u_role = get_user_display_role(u)
        u_events = list(u.activity_events.all()[:50])
        est_seen = []
        for ue in u_events:
            if ue.estate and ue.estate.name not in est_seen:
                est_seen.append(ue.estate.name)
        last_act = u_events[0] if u_events else None
        users_activity_summary.append({
            'user_id': u.id,
            'name': u_name,
            'email': u.email or u.username,
            'role': u_role,
            'phone': u.contact or '',
            'joined_at': u.date_joined.isoformat(),
            'last_login': u.last_login.isoformat() if u.last_login else None,
            'last_action_at': last_act.created_at.isoformat() if last_act else u.date_joined.isoformat(),
            'last_action_label': last_act.action_label if last_act else 'Compte créé',
            'total_actions': len(u_events),
            'estates_viewed': est_seen[:4],
            'bookings_count': u.reservations.count() + u.quick_orders.count(),
            'reviews_count': u.reviews.count(),
            'messages_count': u.sent_messages.count(),
        })

    # ── 4. Hostel Deep Intelligence ("Intérêt des Cités" & "Meilleurs Choix") ──
    all_estates = (
        Estate.objects
        .select_related('owner')
        .prefetch_related('images', 'room_categories', 'reviews', 'quick_orders', 'conversations', 'contact_requests')
    )

    ev_estate_qs = events_period.filter(estate__isnull=False)
    estate_event_stats = {}
    for row in ev_estate_qs.values('estate_id', 'event_type').annotate(
        cnt=Count('id'),
        uniq_sess=Count('session_id', distinct=True),
        uniq_users=Count('user_id', distinct=True),
    ):
        eid = row['estate_id']
        d = estate_event_stats.setdefault(eid, {
            'views': 0, 'unique_visitors': 0, 'room_views': 0,
            'favorites': 0, 'contact_clicks': 0
        })
        et = row['event_type']
        if et == 'estate_view':
            d['views'] += row['cnt']
            d['unique_visitors'] += max(row['uniq_sess'], row['uniq_users'], (1 if row['cnt'] > 0 else 0))
        elif et == 'room_view':
            d['room_views'] += row['cnt']
        elif et == 'favorite_add':
            d['favorites'] += row['cnt']
        elif et in ('contact_click', 'message_start'):
            d['contact_clicks'] += row['cnt']

    # Room views breakdown per room category
    room_view_map = {}
    for r_row in ev_estate_qs.filter(event_type='room_view', room_category__isnull=False).values(
        'estate_id', 'room_category__name'
    ).annotate(cnt=Count('id')):
        room_view_map.setdefault(r_row['estate_id'], []).append({
            'name': r_row['room_category__name'],
            'views': r_row['cnt']
        })

    res_counts = {}
    res_accepted = {}
    for row in Reservation.objects.values('room_category__estate_id', 'status').annotate(cnt=Count('id')):
        eid = row['room_category__estate_id']
        if eid:
            res_counts[eid] = res_counts.get(eid, 0) + row['cnt']
            if row['status'] == 'ACCEPTED':
                res_accepted[eid] = res_accepted.get(eid, 0) + row['cnt']

    estates_intel = []
    for e in all_estates:
        est_ev = estate_event_stats.get(e.id, {})
        views_cnt = est_ev.get('views', 0)
        uniq_vis = est_ev.get('unique_visitors', 0)
        room_v = est_ev.get('room_views', 0)
        favs = est_ev.get('favorites', 0)

        qo_list = list(e.quick_orders.all())
        qo_cnt = len(qo_list)
        qo_acc = sum(1 for q in qo_list if q.status == 'accepted')
        bookings_cnt = qo_cnt + res_counts.get(e.id, 0)
        accepted_cnt = qo_acc + res_accepted.get(e.id, 0)

        conv_cnt = len(e.conversations.all())
        creq_cnt = len(e.contact_requests.all())
        inquiries_cnt = conv_cnt + creq_cnt + est_ev.get('contact_clicks', 0)

        revs = [r for r in e.reviews.all() if r.parent_id is None]
        revs_cnt = len(revs)
        avg_rating = round(sum(r.rating for r in revs) / revs_cnt, 1) if revs_cnt > 0 else float(e.rating or 0)

        rcs = list(e.room_categories.all())
        min_price = min((rc.price for rc in rcs if rc.price), default=0)
        max_price = max((rc.price for rc in rcs if rc.price), default=0)
        total_rooms = sum((rc.total_rooms or 0) for rc in rcs)
        avail_rooms = sum(max(0, rc.available_rooms or 0) for rc in rcs)

        perks = []
        missing_perks = []
        if e.forage == '1' or e.borehole_forage:
            perks.append('Forage')
        else:
            missing_perks.append('Forage')
        if e.generator == '1' or e.generator_available:
            perks.append('Groupe élec.')
        else:
            missing_perks.append('Groupe élec.')
        if e.wifi:
            perks.append('WiFi')
        else:
            missing_perks.append('WiFi')
        if e.security_guard or e.cctv or e.fence:
            perks.append('Sécurisé')
        if e.restaurant == '1' or e.restaurant_on_site:
            perks.append('Restaurant')
        if e.water_bills:
            perks.append('Eau incluse')

        interest_score = (
            views_cnt * 2 + uniq_vis * 4 + room_v * 3
            + favs * 6 + inquiries_cnt * 10 + bookings_cnt * 18
        )

        engaged = bookings_cnt + conv_cnt + creq_cnt
        denom = max(views_cnt, engaged, 1)
        conversion_rate = min(100, round((engaged / denom) * 100, 1)) if (views_cnt > 0 or engaged > 0) else 0.0

        diag = _compute_estate_diagnostics(
            e, views_cnt, uniq_vis, room_v, inquiries_cnt, bookings_cnt, accepted_cnt,
            avg_rating, revs_cnt, perks, missing_perks, avail_rooms, total_rooms
        )

        owner_name = f"{e.owner.first_name} {e.owner.last_name}".strip() or e.owner.username if e.owner else 'Bailleur'

        estates_intel.append({
            'id': e.id,
            'name': e.name,
            'location': e.location,
            'distance': e.distance,
            'owner_name': owner_name,
            'is_verified': e.is_verified,
            'status': e.status,
            'image': _estate_image_url(e, request),
            'min_price': min_price,
            'max_price': max_price,
            'rating': avg_rating,
            'reviews_count': revs_cnt,
            'views_count': views_cnt,
            'unique_visitors': uniq_vis,
            'room_views': room_v,
            'popular_rooms': room_view_map.get(e.id, []),
            'room_categories_summary': [
                {'name': rc.name, 'price': rc.price, 'available': rc.available_rooms, 'total': rc.total_rooms}
                for rc in rcs
            ],
            'favorites_count': favs,
            'inquiries_count': inquiries_cnt,
            'conversations_count': conv_cnt,
            'contact_requests_count': creq_cnt,
            'bookings_count': bookings_cnt,
            'accepted_bookings': accepted_cnt,
            'total_rooms': total_rooms,
            'available_rooms': avail_rooms,
            'perks': perks,
            'interest_score': interest_score,
            'conversion_rate': conversion_rate,
            'best_choice_score': diag['score_total'],
            'score_breakdown': diag['score_breakdown'],
            'strengths': diag['strengths'],
            'improvements': diag['improvements'],
            'diagnostic_status': diag['diagnostic_status'],
            'diagnostic_text': diag['diagnostic_text'],
        })

    top_interesting = sorted(
        estates_intel,
        key=lambda x: (x['interest_score'], x['views_count'], x['bookings_count'], x['rating']),
        reverse=True
    )

    best_choices = sorted(
        [x for x in estates_intel if x['status'] == 'published'] or estates_intel,
        key=lambda x: (x['best_choice_score'], x['bookings_count'], x['rating'], x['views_count']),
        reverse=True
    )
    badge_labels = [
        'Meilleur Choix #1',
        'Coup de cœur étudiants',
        'Très demandé',
        'Valeur sûre',
    ]
    for idx, item in enumerate(best_choices):
        item['rank'] = idx + 1
        item['badge'] = badge_labels[idx] if idx < len(badge_labels) else f"Classé #{idx + 1}"

    # ── 5. Search & Student Needs Insights ───────────────────────────────────
    search_events = list(
        events_period.filter(event_type__in=['search', 'map_explore'])
        .select_related('user', 'session')
        .order_by('-created_at')[:150]
    )
    filter_tally = {}
    recent_queries = []
    detailed_searches = []
    search_only_cnt = 0

    for sev in search_events:
        meta = sev.metadata or {}
        if sev.event_type == 'search':
            search_only_cnt += 1
        flts = meta.get('filters') or []
        for flt in flts:
            filter_tally[flt] = filter_tally.get(flt, 0) + 1
        q_str = (meta.get('query') or '').strip()
        if q_str and len(recent_queries) < 15 and q_str not in recent_queries:
            recent_queries.append(q_str)
        if sev.event_type == 'search' and len(detailed_searches) < 30:
            act = _format_actor(sev.user, session=sev.session, metadata=meta)
            detailed_searches.append({
                'id': sev.id,
                'actor_name': act['name'],
                'actor_role': act['role'],
                'session_key': sev.session.session_key if sev.session else None,
                'user_id': act['user_id'],
                'query': q_str,
                'filters': flts,
                'path': sev.path,
                'created_at': sev.created_at.isoformat(),
            })

    denom_searches = max(1, search_only_cnt)
    top_filters = [
        {
            'name': k,
            'count': v,
            'pct': min(100, round((v / denom_searches) * 100))
        }
        for k, v in sorted(filter_tally.items(), key=lambda item: item[1], reverse=True)[:10]
    ]

    # ── 6. Visitor Breakdown, Top Pages, OS/Browser, Peak Hours & 14d Traffic ─
    dev_counts = {'mobile': 0, 'desktop': 0, 'tablet': 0}
    os_tally = {}
    browser_tally = {}
    actor_counts = {'anonymous': 0, 'student': 0, 'owner': 0, 'admin': 0}

    for s in sessions_period.select_related('user'):
        dt = s.device_type or 'desktop'
        dev_counts[dt] = dev_counts.get(dt, 0) + 1
        if s.os:
            os_tally[s.os] = os_tally.get(s.os, 0) + 1
        if s.browser:
            browser_tally[s.browser] = browser_tally.get(s.browser, 0) + 1

        if not s.user:
            actor_counts['anonymous'] += 1
        elif s.user.is_staff or s.user.user_type == 'admin':
            actor_counts['admin'] += 1
        elif s.user.user_type == 'owner':
            actor_counts['owner'] += 1
        else:
            actor_counts['student'] += 1

    # Top pages visited
    page_rows = (
        events_period
        .filter(event_type__in=['page_view', 'estate_view', 'map_explore'])
        .exclude(path='')
        .values('path')
        .annotate(views=Count('id'), visitors=Count('session_id', distinct=True))
        .order_by('-views')[:10]
    )
    top_pages = [
        {
            'path': r['path'],
            'label': _human_page_label(r['path']),
            'views': r['views'],
            'visitors': max(r['visitors'], 1 if r['views'] > 0 else 0),
        }
        for r in page_rows
    ]

    # Peak time-of-day slots (easy to understand!)
    hour_rows = (
        events_period
        .annotate(hr=ExtractHour('created_at'))
        .values('hr')
        .annotate(cnt=Count('id'))
    )
    slots = [
        {'id': 'morning', 'label': 'Matin (06h – 12h)', 'count': 0},
        {'id': 'afternoon', 'label': 'Après-midi (12h – 18h)', 'count': 0},
        {'id': 'evening', 'label': 'Soirée (18h – 23h)', 'count': 0},
        {'id': 'night', 'label': 'Nuit (23h – 06h)', 'count': 0},
    ]
    for hr_r in hour_rows:
        h = hr_r['hr']
        if h is None:
            continue
        if 6 <= h < 12:
            slots[0]['count'] += hr_r['cnt']
        elif 12 <= h < 18:
            slots[1]['count'] += hr_r['cnt']
        elif 18 <= h < 23:
            slots[2]['count'] += hr_r['cnt']
        else:
            slots[3]['count'] += hr_r['cnt']

    days_14_ago = (now - timedelta(days=13)).replace(hour=0, minute=0, second=0, microsecond=0)
    daily_views_raw = (
        ActivityEvent.objects
        .filter(created_at__gte=days_14_ago)
        .annotate(day=TruncDate('created_at'))
        .values('day')
        .annotate(
            views=Count('id', filter=Q(event_type__in=['page_view', 'estate_view', 'map_explore'])),
            actions=Count('id'),
            visitors=Count('session_id', distinct=True),
            bookings=Count('id', filter=Q(event_type='booking_created')),
        )
    )
    daily_map = {r['day']: r for r in daily_views_raw if r['day']}
    daily_traffic = []
    for i in range(14):
        d_dt = (days_14_ago + timedelta(days=i)).date()
        row = daily_map.get(d_dt, {})
        daily_traffic.append({
            'date': d_dt.isoformat(),
            'label': d_dt.strftime('%d/%m'),
            'views': row.get('views', 0),
            'actions': row.get('actions', 0),
            'visitors': row.get('visitors', 0),
            'bookings': row.get('bookings', 0),
        })

    # ── 7. Recent Visitor Sessions ───────────────────────────────────────────
    recent_sessions_qs = (
        sessions_period
        .select_related('user', 'current_estate')
        .prefetch_related('events__estate')
        .order_by('-last_seen')[:250]
    )
    recent_sessions = []
    for s in recent_sessions_qs:
        actor = _format_actor(s.user, session=s)
        viewed_names = []
        for ev in s.events.all():
            if ev.estate and ev.estate.name not in viewed_names:
                viewed_names.append(ev.estate.name)
            if len(viewed_names) >= 5:
                break
        dur_mins = max(1, int((s.last_seen - s.first_seen).total_seconds() // 60))
        recent_sessions.append({
            'session_key': s.session_key,
            'short_id': s.session_key[:6].upper(),
            'user_id': actor['user_id'],
            'actor_name': actor['name'],
            'actor_role': actor['role'],
            'actor_email': actor['email'],
            'is_authenticated': actor['is_authenticated'],
            'device_type': s.device_type,
            'browser': s.browser,
            'os': s.os,
            'ip_address': s.ip_address,
            'landing_page': s.landing_page,
            'landing_page_label': _human_page_label(s.landing_page),
            'current_page': s.current_page,
            'current_page_label': _human_page_label(s.current_page),
            'current_estate_name': s.current_estate.name if s.current_estate else None,
            'estates_viewed': viewed_names,
            'page_views_count': s.page_views_count,
            'actions_count': s.actions_count,
            'duration_min': dur_mins,
            'first_seen': s.first_seen.isoformat(),
            'last_seen': s.last_seen.isoformat(),
            'is_online': s.last_seen >= live_cutoff,
        })

    # ── 8. Filtered Activity Stream ("Qui a fait quoi") ──────────────────────
    feed_qs = (
        events_period
        .select_related('user', 'session', 'estate', 'room_category')
        .order_by('-created_at')
    )

    if actor_filter == 'visitors':
        feed_qs = feed_qs.filter(user__isnull=True)
    elif actor_filter == 'students':
        feed_qs = feed_qs.filter(user__isnull=False, user__user_type='visitor')
    elif actor_filter == 'owners':
        feed_qs = feed_qs.filter(user__isnull=False, user__user_type='owner')

    if event_filter == 'estate_view':
        feed_qs = feed_qs.filter(event_type__in=['estate_view', 'room_view', 'favorite_add'])
    elif event_filter == 'search':
        feed_qs = feed_qs.filter(event_type__in=['search', 'map_explore'])
    elif event_filter == 'booking':
        feed_qs = feed_qs.filter(event_type__startswith='booking_')
    elif event_filter == 'contact':
        feed_qs = feed_qs.filter(event_type__in=['contact_click', 'contact_submit', 'message_start', 'message_send'])
    elif event_filter == 'review':
        feed_qs = feed_qs.filter(event_type__in=['review_created', 'review_liked'])
    elif event_filter == 'auth':
        feed_qs = feed_qs.filter(event_type__startswith='auth_')
    elif event_filter == 'page_view':
        feed_qs = feed_qs.filter(event_type='page_view')

    if estate_filter:
        try:
            feed_qs = feed_qs.filter(estate_id=int(estate_filter))
        except (ValueError, TypeError):
            pass

    if search_q:
        feed_qs = feed_qs.filter(
            Q(action_label__icontains=search_q)
            | Q(estate__name__icontains=search_q)
            | Q(user__username__icontains=search_q)
            | Q(user__first_name__icontains=search_q)
            | Q(user__last_name__icontains=search_q)
            | Q(user__email__icontains=search_q)
            | Q(ip_address__icontains=search_q)
            | Q(path__icontains=search_q)
        )

    activity_feed = []
    for ev in feed_qs[:350]:
        if isinstance(ev.metadata, dict) and ev.metadata.get('heartbeat'):
            continue
        if len(activity_feed) >= 300:
            break
        actor = _format_actor(ev.user, session=ev.session, metadata=ev.metadata)
        activity_feed.append({
            'id': ev.id,
            'event_type': ev.event_type,
            'action_label': ev.action_label,
            'actor_name': actor['name'],
            'actor_role': actor['role'],
            'actor_email': actor['email'],
            'user_id': actor['user_id'],
            'is_authenticated': actor['is_authenticated'],
            'session_key': ev.session.session_key if ev.session else None,
            'short_session': ev.session.session_key[:6].upper() if ev.session else None,
            'estate_id': ev.estate_id,
            'estate_name': ev.estate.name if ev.estate else None,
            'room_name': ev.room_category.name if ev.room_category else None,
            'path': ev.path,
            'page_label': _human_page_label(ev.path),
            'device_type': ev.device_type or (ev.session.device_type if ev.session else 'desktop'),
            'browser': ev.session.browser if ev.session else '',
            'os': ev.session.os if ev.session else '',
            'ip_address': ev.ip_address,
            'metadata': ev.metadata or {},
            'created_at': ev.created_at.isoformat(),
        })

    # ── 9. Plain-French Easy Summary Sentences ───────────────────────────────
    top_est = top_interesting[0] if top_interesting else None
    best_est = best_choices[0] if best_choices else None
    top_flt = top_filters[0]['name'] if top_filters else None

    plain_summary = {
        'audience': (
            f"{unique_visitors} visiteur(s) unique(s) ont navigué sur la plateforme "
            f"(dont {today_visitors} aujourd’hui), générant {total_page_views} page(s) vue(s) "
            f"et une moyenne de {avg_pages} page(s) par visiteur."
        ),
        'interest': (
            f"La cité qui suscite le plus d’intérêt est « {top_est['name']} » ({top_est['views_count']} vue(s), "
            f"{top_est['bookings_count']} réservation(s))."
            if top_est else "Aucune cité publiée pour le moment : dès qu’un bailleur ajoute une cité, son attractivité s’affichera ici."
        ),
        'best_choice': (
            f"Le meilleur choix actuel est « {best_est['name']} » avec un score global de {best_est['best_choice_score']}/100."
            if best_est else "Le classement des meilleurs choix s’activera automatiquement dès la publication des premières cités."
        ),
        'demand': (
            f"Le critère le plus recherché par les étudiants est « {top_flt} » ({total_searches} recherche(s) effectuée(s))."
            if top_flt else f"{total_searches} recherche(s) ou exploration(s) de la carte enregistrée(s) sur cette période."
        ),
    }

    return Response({
        'kpis': {
            'active_now': {
                'total': live_auth_count + live_anon_count,
                'authenticated': live_auth_count,
                'anonymous': live_anon_count,
            },
            'unique_visitors': unique_visitors,
            'returning_visitors': returning_visitors,
            'today_visitors': today_visitors,
            'avg_pages_per_visitor': avg_pages,
            'total_page_views': total_page_views,
            'total_estate_views': total_estate_views,
            'total_searches': total_searches,
            'total_users': total_users,
            'students_count': students_count,
            'owners_count': owners_count,
            'total_estates': total_estates,
            'published_estates': published_estates,
            'pending_verifications': pending_verifications,
            'pending_payments': pending_payments,
            'total_bookings': total_bookings,
            'total_reviews': total_reviews,
            'total_inquiries': total_inquiries,
        },
        'plain_summary': plain_summary,
        'live_now': live_now,
        'users_activity_summary': users_activity_summary,
        'top_interesting_estates': top_interesting,
        'best_choice_estates': best_choices,
        'all_estates_list': [{'id': e['id'], 'name': e['name']} for e in estates_intel],
        'search_insights': {
            'total_searches': total_searches,
            'top_filters': top_filters,
            'recent_queries': recent_queries,
            'detailed_searches': detailed_searches,
        },
        'visitor_breakdown': {
            'by_device': dev_counts,
            'by_actor': actor_counts,
            'by_os': [{'name': k, 'count': v} for k, v in sorted(os_tally.items(), key=lambda x: x[1], reverse=True)],
            'by_browser': [{'name': k, 'count': v} for k, v in sorted(browser_tally.items(), key=lambda x: x[1], reverse=True)],
            'top_pages': top_pages,
            'time_slots': slots,
            'daily_traffic': daily_traffic,
        },
        'recent_sessions': recent_sessions,
        'activity_feed': activity_feed,
    })


@api_view(['GET'])
@permission_classes([IsEyangAdmin])
def admin_visitor_journey_view(request):
    """Returns the complete detailed profile, hostel interests, concrete actions, sessions, and timeline."""
    now = timezone.now()
    live_cutoff = now - timedelta(minutes=15)
    session_key = (request.query_params.get('session_key') or '').strip()
    user_id = request.query_params.get('user_id')

    user_obj = None
    session_obj = None

    if user_id:
        try:
            user_obj = User.objects.filter(pk=int(user_id)).first()
        except (ValueError, TypeError):
            pass

    if session_key:
        session_obj = VisitorSession.objects.select_related('user', 'current_estate').filter(session_key=session_key).first()
        if session_obj and session_obj.user and not user_obj:
            user_obj = session_obj.user

    if not user_obj and not session_obj:
        return Response({'error': 'Visiteur ou utilisateur introuvable.'}, status=404)

    if user_obj:
        sessions_list = list(user_obj.visitor_sessions.select_related('current_estate').order_by('-last_seen'))
        if session_obj and session_obj not in sessions_list:
            sessions_list.insert(0, session_obj)
        primary_session = session_obj or (sessions_list[0] if sessions_list else None)
        events_qs = (
            ActivityEvent.objects
            .filter(Q(user=user_obj) | (Q(session__in=sessions_list) if sessions_list else Q(pk__in=[])))
            .select_related('estate', 'room_category', 'session')
            .prefetch_related('estate__images', 'estate__room_categories')
            .order_by('-created_at')
        )
    else:
        sessions_list = [session_obj] if session_obj else []
        primary_session = session_obj
        events_qs = (
            ActivityEvent.objects
            .filter(session=session_obj)
            .select_related('estate', 'room_category', 'session')
            .prefetch_related('estate__images', 'estate__room_categories')
            .order_by('-created_at')
        )

    actor = _format_actor(user_obj, session=primary_session)

    estate_interest = {}
    searches_made = []
    timeline = []
    page_views_total = 0

    for ev in events_qs[:500]:
        if isinstance(ev.metadata, dict) and ev.metadata.get('heartbeat'):
            continue
        if ev.event_type in ('page_view', 'estate_view', 'map_explore'):
            page_views_total += 1

        if ev.event_type == 'search':
            meta = ev.metadata or {}
            searches_made.append({
                'id': ev.id,
                'query': meta.get('query') or '',
                'filters': meta.get('filters') or [],
                'path': ev.path,
                'created_at': ev.created_at.isoformat(),
            })

        if ev.estate:
            est = ev.estate
            rcs = list(est.room_categories.all())
            min_p = min((rc.price for rc in rcs if rc.price), default=0)
            entry = estate_interest.setdefault(est.id, {
                'estate_id': est.id,
                'estate_name': est.name,
                'location': est.location,
                'distance': est.distance,
                'min_price': min_p,
                'image': _estate_image_url(est, request),
                'views': 0,
                'rooms_inspected': 0,
                'rooms_names': [],
                'booked': False,
                'contacted': False,
                'reviewed': False,
                'first_seen': ev.created_at.isoformat(),
                'last_interaction': ev.created_at.isoformat(),
            })
            # Since events_qs is descending, keep updating first_seen to the earliest
            entry['first_seen'] = ev.created_at.isoformat()
            if ev.event_type == 'estate_view':
                entry['views'] += 1
            elif ev.event_type == 'room_view':
                entry['rooms_inspected'] += 1
                if ev.room_category and ev.room_category.name not in entry['rooms_names']:
                    entry['rooms_names'].append(ev.room_category.name)
            elif ev.event_type.startswith('booking_'):
                entry['booked'] = True
            elif ev.event_type in ('contact_click', 'contact_submit', 'message_start', 'message_send'):
                entry['contacted'] = True
            elif ev.event_type == 'review_created':
                entry['reviewed'] = True

        timeline.append({
            'id': ev.id,
            'event_type': ev.event_type,
            'action_label': ev.action_label,
            'estate_id': ev.estate_id,
            'estate_name': ev.estate.name if ev.estate else None,
            'room_name': ev.room_category.name if ev.room_category else None,
            'path': ev.path,
            'page_label': _human_page_label(ev.path),
            'device_type': ev.device_type or (ev.session.device_type if ev.session else 'desktop'),
            'browser': ev.session.browser if ev.session else '',
            'os': ev.session.os if ev.session else '',
            'ip_address': ev.ip_address,
            'metadata': ev.metadata or {},
            'created_at': ev.created_at.isoformat(),
        })

    interested_estates = sorted(
        estate_interest.values(),
        key=lambda x: (x['booked'], x['contacted'], x['views'], x['rooms_inspected']),
        reverse=True,
    )

    # Concrete DB records when linked to a registered user
    bookings_list = []
    reviews_list = []
    inquiries_list = []
    if user_obj:
        for r in Reservation.objects.filter(user=user_obj).select_related('room_category__estate').order_by('-created_at')[:50]:
            est = r.room_category.estate if r.room_category else None
            bookings_list.append({
                'id': r.id,
                'kind': 'Réservation',
                'estate_id': est.id if est else None,
                'estate_name': est.name if est else 'Logement',
                'room_name': r.room_category.name if r.room_category else 'Chambre',
                'status': r.status,
                'total_price': float(r.total_price or 0),
                'check_in': r.check_in.isoformat() if r.check_in else None,
                'check_out': r.check_out.isoformat() if r.check_out else None,
                'created_at': r.created_at.isoformat(),
            })
        for o in QuickOrder.objects.filter(user=user_obj).select_related('estate', 'room_category').order_by('-created_at')[:50]:
            bookings_list.append({
                'id': o.id,
                'kind': 'Commande rapide',
                'estate_id': o.estate_id,
                'estate_name': o.estate.name,
                'room_name': o.room_category.name if o.room_category else 'Standard',
                'status': o.status,
                'total_price': 0,
                'check_in': None,
                'check_out': None,
                'created_at': o.created_at.isoformat(),
            })
        for rev in Review.objects.filter(user=user_obj).select_related('estate').order_by('-created_at')[:50]:
            reviews_list.append({
                'id': rev.id,
                'estate_id': rev.estate_id,
                'estate_name': rev.estate.name,
                'rating': rev.rating,
                'comment': rev.comment,
                'created_at': rev.created_at.isoformat(),
            })
        for conv in Conversation.objects.filter(Q(client=user_obj) | Q(owner=user_obj)).select_related('estate').order_by('-updated_at')[:50]:
            inquiries_list.append({
                'id': conv.id,
                'kind': 'Discussion messagerie',
                'estate_id': conv.estate_id,
                'estate_name': conv.estate.name,
                'messages_count': conv.messages.count(),
                'created_at': conv.updated_at.isoformat(),
            })
        for cr in ContactRequest.objects.filter(user=user_obj).select_related('estate').order_by('-submitted_at')[:50]:
            inquiries_list.append({
                'id': cr.id,
                'kind': 'Formulaire de contact',
                'estate_id': cr.estate_id,
                'estate_name': cr.estate.name if cr.estate else 'Général',
                'messages_count': 1,
                'created_at': cr.submitted_at.isoformat(),
            })

    sessions_history = []
    for s in sessions_list:
        dur_m = max(1, int((s.last_seen - s.first_seen).total_seconds() // 60))
        sessions_history.append({
            'session_key': s.session_key,
            'short_id': s.session_key[:6].upper(),
            'device_type': s.device_type,
            'os': s.os,
            'browser': s.browser,
            'ip_address': s.ip_address,
            'landing_page': _human_page_label(s.landing_page),
            'current_page': _human_page_label(s.current_page),
            'current_estate_name': s.current_estate.name if s.current_estate else None,
            'page_views_count': s.page_views_count,
            'actions_count': s.actions_count,
            'duration_min': dur_m,
            'first_seen': s.first_seen.isoformat(),
            'last_seen': s.last_seen.isoformat(),
            'is_online': s.last_seen >= live_cutoff,
        })

    is_online_now = any(s['is_online'] for s in sessions_history)
    initials = ''.join(w[0].upper() for w in (actor['name'] or 'V').split()[:2]) or 'V'

    return Response({
        'profile': {
            'actor_name': actor['name'],
            'initials': initials,
            'actor_role': actor['role'],
            'actor_email': actor['email'],
            'user_id': actor['user_id'],
            'phone': getattr(user_obj, 'contact', None) if user_obj else None,
            'address': getattr(user_obj, 'address', None) if user_obj else None,
            'joined_at': user_obj.date_joined.isoformat() if user_obj else None,
            'is_authenticated': actor['is_authenticated'],
            'is_online': is_online_now,
            'session_key': primary_session.session_key if primary_session else session_key,
            'short_id': primary_session.session_key[:6].upper() if primary_session else 'USER',
            'device_type': primary_session.device_type if primary_session else 'desktop',
            'browser': primary_session.browser if primary_session else '',
            'os': primary_session.os if primary_session else '',
            'ip_address': primary_session.ip_address if primary_session else None,
            'landing_page': _human_page_label(primary_session.landing_page) if primary_session else None,
            'first_seen': primary_session.first_seen.isoformat() if primary_session else (user_obj.date_joined.isoformat() if user_obj else None),
            'last_seen': primary_session.last_seen.isoformat() if primary_session else (timeline[0]['created_at'] if timeline else None),
            'total_events': len(timeline),
            'page_views_total': page_views_total,
            'estates_interested_count': len(interested_estates),
            'searches_count': len(searches_made),
            'bookings_count': len(bookings_list),
            'inquiries_count': len(inquiries_list),
            'reviews_count': len(reviews_list),
            'sessions_count': len(sessions_history),
        },
        'interested_estates': interested_estates,
        'searches_made': searches_made,
        'concrete_actions': {
            'bookings': bookings_list,
            'inquiries': inquiries_list,
            'reviews': reviews_list,
        },
        'sessions_history': sessions_history,
        'timeline': timeline,
    })
