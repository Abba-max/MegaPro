from datetime import timedelta
from django.db.models import Count, Q, Sum, Avg
from django.db.models.functions import TruncDate
from django.utils import timezone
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
    '/': 'Accueil — Découverte des cités',
    '/map-search': 'Carte interactive des cités',
    '/contact': 'Page Contact & Assistance',
    '/login': 'Page de Connexion',
    '/signup': 'Page d’Inscription',
    '/dashboard': 'Tableau de bord utilisateur',
    '/profile': 'Profil personnel',
    '/messages': 'Messagerie avec les bailleurs',
    '/privacy': 'Politique de confidentialité',
    '/terms': 'Conditions d’utilisation',
}


def _human_page_label(path: str) -> str:
    if not path:
        return 'Accueil'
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
def track_activity_view(request):
    """
    Public lightweight ingestion endpoint for visitor & user activity tracking.
    """
    data = request.data or {}
    event_type = (data.get('event_type') or 'page_view').strip()
    path = (data.get('path') or '').strip()
    referrer = (data.get('referrer') or '').strip()
    session_key = (data.get('session_key') or '').strip()
    metadata = data.get('metadata') if isinstance(data.get('metadata'), dict) else {}

    # Do not pollute visitor metrics with internal admin panel navigation
    if path.startswith('/app-admin') and event_type == 'page_view':
        return Response({'ok': True, 'ignored': 'admin_nav'}, status=status.HTTP_200_OK)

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
            action_label = f"A inspecté la chambre « {room_cat.name} » à {estate.name if estate else ''}".strip()
        elif event_type == 'search':
            q_txt = metadata.get('query') or ''
            filters_list = metadata.get('filters') or []
            summary = ', '.join(filters_list) if filters_list else 'tous critères'
            action_label = f"Recherche : « {q_txt} » ({summary})" if q_txt else f"Filtrage logements : {summary}"
        elif event_type == 'map_explore':
            action_label = "Exploration des cités sur la carte interactive"
        elif event_type == 'favorite_add' and estate:
            action_label = f"A ajouté « {estate.name} » à ses coups de cœur"
        elif event_type == 'contact_click' and estate:
            action_label = f"A cliqué pour réserver / contacter « {estate.name} »"
        elif event_type == 'message_start' and estate:
            action_label = f"A ouvert la discussion avec le bailleur de « {estate.name} »"
        else:
            action_label = f"Visite : {_human_page_label(path)}"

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


@api_view(['GET'])
@permission_classes([IsEyangAdmin])
def admin_analytics_view(request):
    """
    Comprehensive Admin Overview & Detailed Activity / Visitor / Hostel Intelligence.
    """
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
        .order_by('-last_seen')[:25]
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
        live_now.append({
            'session_key': s.session_key,
            'short_id': s.session_key[:6].upper(),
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
            'page_views_count': s.page_views_count,
            'actions_count': s.actions_count,
            'seconds_ago': secs_ago,
            'last_seen': s.last_seen.isoformat(),
        })

    # ── 2. Global & Period KPIs ──────────────────────────────────────────────
    sessions_period = VisitorSession.objects.all()
    events_period = ActivityEvent.objects.all()
    if since:
        sessions_period = sessions_period.filter(last_seen__gte=since)
        events_period = events_period.filter(created_at__gte=since)

    unique_visitors = sessions_period.count()
    today_visitors = VisitorSession.objects.filter(last_seen__gte=today_start).count()
    total_page_views = events_period.filter(event_type__in=['page_view', 'estate_view', 'map_explore']).count()
    total_estate_views = events_period.filter(event_type='estate_view').count()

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

    # ── 3. Hostel Intelligence ("Quelles cités intéressent" & "Meilleurs choix") ──
    all_estates = (
        Estate.objects
        .select_related('owner')
        .prefetch_related('images', 'room_categories', 'reviews', 'quick_orders', 'conversations', 'contact_requests')
    )

    # Aggregate views & interactions per estate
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

    # Reservation counts per estate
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

        inquiries_cnt = len(e.conversations.all()) + len(e.contact_requests.all()) + est_ev.get('contact_clicks', 0)

        revs = [r for r in e.reviews.all() if r.parent_id is None]
        revs_cnt = len(revs)
        avg_rating = round(sum(r.rating for r in revs) / revs_cnt, 1) if revs_cnt > 0 else (float(e.rating or 0))

        rcs = list(e.room_categories.all())
        min_price = min((rc.price for rc in rcs if rc.price), default=0)
        total_rooms = sum((rc.total_rooms or 0) for rc in rcs)
        avail_rooms = sum(max(0, rc.available_rooms or 0) for rc in rcs)

        perks = []
        if e.forage == '1' or e.borehole_forage:
            perks.append('Forage')
        if e.generator == '1' or e.generator_available:
            perks.append('Groupe élec.')
        if e.wifi:
            perks.append('WiFi')
        if e.security_guard or e.cctv or e.fence:
            perks.append('Sécurisé')
        if e.restaurant == '1' or e.restaurant_on_site:
            perks.append('Restaurant')
        if e.water_bills:
            perks.append('Eau incluse')

        # Interest score (views + unique visitors + inquiries + bookings + favorites)
        interest_score = (
            views_cnt * 2
            + uniq_vis * 4
            + room_v * 3
            + favs * 6
            + inquiries_cnt * 10
            + bookings_cnt * 18
        )

        # Conversion rate: (inquiries + bookings) / max(1, views)
        engaged_actions = bookings_cnt + len(e.conversations.all()) + len(e.contact_requests.all())
        denom = max(views_cnt, engaged_actions, 1)
        conversion_rate = min(100, round((engaged_actions / denom) * 100, 1)) if (views_cnt > 0 or engaged_actions > 0) else 0.0

        # Best Choice quality & student value score (0 - 100)
        rating_pts = (avg_rating / 5.0) * 35.0 if avg_rating > 0 else 12.0
        booking_pts = min(25.0, bookings_cnt * 8.0 + accepted_cnt * 5.0)
        perks_pts = min(20.0, len(perks) * 4.0)
        trust_pts = (10.0 if e.is_verified else 3.0) + min(10.0, views_cnt * 1.5 + revs_cnt * 3.0)
        best_choice_score = min(99, round(rating_pts + booking_pts + perks_pts + trust_pts))

        reasons = []
        if bookings_cnt > 0:
            reasons.append(f"{bookings_cnt} réservation(s)")
        if avg_rating >= 4.0:
            reasons.append(f"Note {avg_rating}/5")
        if len(perks) >= 2:
            reasons.append(' + '.join(perks[:3]))
        if e.distance and e.distance <= 500:
            reasons.append(f"À {e.distance}m du campus")
        if not reasons:
            reasons.append("Logement vérifié" if e.is_verified else f"Proche {e.location}")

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
            'rating': avg_rating,
            'reviews_count': revs_cnt,
            'views_count': views_cnt,
            'unique_visitors': uniq_vis,
            'room_views': room_v,
            'favorites_count': favs,
            'inquiries_count': inquiries_cnt,
            'bookings_count': bookings_cnt,
            'accepted_bookings': accepted_cnt,
            'total_rooms': total_rooms,
            'available_rooms': avail_rooms,
            'perks': perks,
            'interest_score': interest_score,
            'conversion_rate': conversion_rate,
            'best_choice_score': best_choice_score,
            'reason': ' · '.join(reasons),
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
        'Excellent choix',
    ]
    for idx, item in enumerate(best_choices):
        item['rank'] = idx + 1
        item['badge'] = badge_labels[idx] if idx < len(badge_labels) else f"Top #{idx + 1}"

    # ── 4. Search & Filter Insights ("Ce qui intéresse les visiteurs") ───────
    search_events = events_period.filter(event_type='search').order_by('-created_at')[:150]
    filter_tally = {}
    recent_queries = []
    for sev in search_events:
        meta = sev.metadata or {}
        for flt in (meta.get('filters') or []):
            filter_tally[flt] = filter_tally.get(flt, 0) + 1
        q_str = (meta.get('query') or '').strip()
        if q_str and len(recent_queries) < 12 and q_str not in recent_queries:
            recent_queries.append(q_str)

    top_filters = [
        {'name': k, 'count': v}
        for k, v in sorted(filter_tally.items(), key=lambda item: item[1], reverse=True)[:8]
    ]

    # ── 5. Visitor Breakdown & Daily Traffic (14 days) ───────────────────────
    dev_counts = {'mobile': 0, 'desktop': 0, 'tablet': 0}
    for row in sessions_period.values('device_type').annotate(cnt=Count('id')):
        dt = row['device_type'] or 'desktop'
        dev_counts[dt] = dev_counts.get(dt, 0) + row['cnt']

    actor_counts = {'anonymous': 0, 'student': 0, 'owner': 0, 'admin': 0}
    for s in sessions_period.select_related('user'):
        if not s.user:
            actor_counts['anonymous'] += 1
        elif s.user.is_staff or s.user.user_type == 'admin':
            actor_counts['admin'] += 1
        elif s.user.user_type == 'owner':
            actor_counts['owner'] += 1
        else:
            actor_counts['student'] += 1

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

    # ── 6. Recent Visitor / User Sessions ("Les visiteurs") ──────────────────
    recent_sessions_qs = (
        sessions_period
        .select_related('user', 'current_estate')
        .prefetch_related('events__estate')
        .order_by('-last_seen')[:50]
    )
    recent_sessions = []
    for s in recent_sessions_qs:
        actor = _format_actor(s.user, session=s)
        viewed_names = []
        for ev in s.events.all():
            if ev.estate and ev.estate.name not in viewed_names:
                viewed_names.append(ev.estate.name)
            if len(viewed_names) >= 4:
                break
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
            'current_page': s.current_page,
            'current_page_label': _human_page_label(s.current_page),
            'current_estate_name': s.current_estate.name if s.current_estate else None,
            'estates_viewed': viewed_names,
            'page_views_count': s.page_views_count,
            'actions_count': s.actions_count,
            'first_seen': s.first_seen.isoformat(),
            'last_seen': s.last_seen.isoformat(),
            'is_online': s.last_seen >= live_cutoff,
        })

    # ── 7. Detailed Activity Stream ("Qui a fait quoi") ──────────────────────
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
    for ev in feed_qs[:100]:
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
            'device_type': ev.device_type or (ev.session.device_type if ev.session else 'desktop'),
            'browser': ev.session.browser if ev.session else '',
            'ip_address': ev.ip_address,
            'metadata': ev.metadata or {},
            'created_at': ev.created_at.isoformat(),
        })

    return Response({
        'kpis': {
            'active_now': {
                'total': live_auth_count + live_anon_count,
                'authenticated': live_auth_count,
                'anonymous': live_anon_count,
            },
            'unique_visitors': unique_visitors,
            'today_visitors': today_visitors,
            'total_page_views': total_page_views,
            'total_estate_views': total_estate_views,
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
        'live_now': live_now,
        'top_interesting_estates': top_interesting[:12],
        'best_choice_estates': best_choices[:12],
        'all_estates_list': [{'id': e['id'], 'name': e['name']} for e in estates_intel],
        'search_insights': {
            'top_filters': top_filters,
            'recent_queries': recent_queries,
        },
        'visitor_breakdown': {
            'by_device': dev_counts,
            'by_actor': actor_counts,
            'daily_traffic': daily_traffic,
        },
        'recent_sessions': recent_sessions,
        'activity_feed': activity_feed,
    })


@api_view(['GET'])
@permission_classes([IsEyangAdmin])
def admin_visitor_journey_view(request):
    """
    Returns the complete chronological journey of a visitor (by session_key)
    or a registered user (by user_id), including every hostel they showed interest in.
    """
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
        events_qs = (
            ActivityEvent.objects
            .filter(Q(user=user_obj) | (Q(session=session_obj) if session_obj else Q(pk__in=[])))
            .select_related('estate', 'room_category', 'session')
            .order_by('-created_at')
        )
        sessions_list = list(user_obj.visitor_sessions.order_by('-last_seen'))
        primary_session = session_obj or (sessions_list[0] if sessions_list else None)
    else:
        events_qs = (
            ActivityEvent.objects
            .filter(session=session_obj)
            .select_related('estate', 'room_category', 'session')
            .order_by('-created_at')
        )
        primary_session = session_obj

    actor = _format_actor(user_obj, session=primary_session)

    # Summarize hostels that interested this person
    estate_interest = {}
    timeline = []
    for ev in events_qs[:150]:
        if ev.estate:
            entry = estate_interest.setdefault(ev.estate_id, {
                'estate_id': ev.estate_id,
                'estate_name': ev.estate.name,
                'location': ev.estate.location,
                'views': 0,
                'booked': False,
                'contacted': False,
                'reviewed': False,
                'last_interaction': ev.created_at.isoformat(),
            })
            if ev.event_type in ('estate_view', 'room_view'):
                entry['views'] += 1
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
            'device_type': ev.device_type,
            'ip_address': ev.ip_address,
            'metadata': ev.metadata or {},
            'created_at': ev.created_at.isoformat(),
        })

    interested_estates = sorted(
        estate_interest.values(),
        key=lambda x: (x['booked'], x['contacted'], x['views']),
        reverse=True,
    )

    return Response({
        'profile': {
            'actor_name': actor['name'],
            'actor_role': actor['role'],
            'actor_email': actor['email'],
            'user_id': actor['user_id'],
            'phone': getattr(user_obj, 'contact', None) if user_obj else None,
            'joined_at': user_obj.date_joined.isoformat() if user_obj else None,
            'is_authenticated': actor['is_authenticated'],
            'session_key': primary_session.session_key if primary_session else session_key,
            'short_id': primary_session.session_key[:6].upper() if primary_session else 'USER',
            'device_type': primary_session.device_type if primary_session else 'desktop',
            'browser': primary_session.browser if primary_session else '',
            'os': primary_session.os if primary_session else '',
            'ip_address': primary_session.ip_address if primary_session else None,
            'first_seen': primary_session.first_seen.isoformat() if primary_session else (user_obj.date_joined.isoformat() if user_obj else None),
            'last_seen': primary_session.last_seen.isoformat() if primary_session else None,
            'total_events': len(timeline),
        },
        'interested_estates': interested_estates,
        'timeline': timeline,
    })
