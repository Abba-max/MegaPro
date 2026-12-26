# apps/estate_app/recommendations.py
"""
Minimalistic recommendation engine & Gemini-powered assistant for Eyang Estate.

1. Learns customer habits from ActivityEvent (viewed estates, room categories,
   favorites, searches, map exploration, bookings).
2. Recommends available alternative estates/rooms when an estate or room is full,
   or based on learned habits + explicit preferences.
3. Powers the conversational assistant using Google Gemini (`google-genai` SDK,
   `gemini-helium` model via Interactions API), with a clean deterministic
   fallback if GEMINI_API_KEY is not configured yet.
"""

import logging
import os
import re
from collections import Counter
from typing import Any, Dict, List, Optional

from django.db.models import Q

from .models import ActivityEvent, Estate, RoomCategory, VisitorSession

logger = logging.getLogger(__name__)

AMENITY_KEYS = [
    ('wifi', 'Wi-Fi'),
    ('generator_available', 'Groupe électrogène'),
    ('borehole_forage', 'Forage'),
    ('cctv', 'Vidéosurveillance'),
    ('restaurant_on_site', 'Restaurant'),
    ('parking', 'Parking'),
    ('fence', 'Clôture'),
    ('caretaker', 'Concierge'),
    ('security_guard', 'Gardien'),
    ('cleaning_service', 'Entretien'),
]


def _build_image_url(estate: Estate, request=None) -> Optional[str]:
    first_img = estate.images.first()
    if not first_img or not first_img.image:
        return None
    try:
        url = first_img.image.url
        if request is not None and not str(url).startswith('http'):
            return request.build_absolute_uri(url)
        return url
    except Exception:
        return None


def _estate_availability(estate: Estate) -> Dict[str, Any]:
    """Compute available room count, minimum price, and available categories."""
    cats = list(estate.room_categories.prefetch_related('physical_rooms').all())
    total_free = 0
    min_price = None
    avail_cats = []

    for rc in cats:
        phys = list(rc.physical_rooms.all())
        if phys:
            free_rc = sum(1 for r in phys if r.status == 'AVAILABLE')
        else:
            free_rc = max(0, int(rc.available_rooms or 0))

        price = float(rc.price_per_month or rc.price or 0)
        if free_rc > 0:
            total_free += free_rc
            if price > 0 and (min_price is None or price < min_price):
                min_price = price
            avail_cats.append({
                'id': rc.id,
                'name': rc.name,
                'price': price,
                'occupancy': rc.occupancy,
                'available_rooms': free_rc,
            })

    if min_price is None and cats:
        prices = [float(c.price_per_month or c.price or 0) for c in cats if (c.price_per_month or c.price)]
        if prices:
            min_price = min(prices)

    return {
        'available_rooms': total_free,
        'min_price': min_price or 0,
        'available_categories': avail_cats,
    }


def extract_user_habit_profile(user=None, session_key: Optional[str] = None) -> Dict[str, Any]:
    """
    Learn user preferences from ActivityEvent history (views, favorites, searches, bookings).
    """
    q = Q()
    has_identity = False
    if user is not None and getattr(user, 'is_authenticated', False):
        q |= Q(user=user)
        has_identity = True
    if session_key:
        q |= Q(session__session_key=session_key)
        has_identity = True

    profile: Dict[str, Any] = {
        'preferred_locations': [],
        'avg_budget': None,
        'max_budget': None,
        'preferred_amenities': [],
        'preferred_room_types': [],
        'viewed_estate_ids': [],
        'viewed_estate_names': [],
        'recent_searches': [],
        'total_events': 0,
    }
    if not has_identity:
        return profile

    events = list(
        ActivityEvent.objects.filter(q)
        .select_related('estate', 'room_category')
        .order_by('-created_at')[:80]
    )
    profile['total_events'] = len(events)
    if not events:
        return profile

    loc_counts: Counter = Counter()
    amenity_counts: Counter = Counter()
    room_type_counts: Counter = Counter()
    budgets: List[float] = []
    max_budgets: List[float] = []
    viewed_ids: List[int] = []
    viewed_names: List[str] = []
    searches: List[str] = []

    for ev in events:
        meta = ev.metadata if isinstance(ev.metadata, dict) else {}
        weight = 3 if ev.event_type in ('favorite_add', 'booking_created') else (2 if ev.event_type == 'room_view' else 1)

        if ev.estate:
            if ev.estate.id not in viewed_ids:
                viewed_ids.append(ev.estate.id)
                viewed_names.append(ev.estate.name)
            if ev.estate.location:
                loc_counts[ev.estate.location.strip()] += weight
            for key, _ in AMENITY_KEYS:
                if getattr(ev.estate, key, False):
                    amenity_counts[key] += weight

        if ev.room_category:
            rc_price = float(ev.room_category.price_per_month or ev.room_category.price or 0)
            if rc_price > 0:
                budgets.append(rc_price)
            rc_name = (ev.room_category.name or '').lower()
            if 'studio' in rc_name:
                room_type_counts['studio'] += weight
            elif 'double' in rc_name or ev.room_category.occupancy == 'double':
                room_type_counts['double'] += weight
            else:
                room_type_counts['chambre'] += weight

        if ev.event_type in ('search', 'map_explore'):
            query_txt = (meta.get('query') or meta.get('search') or meta.get('location') or '').strip()
            if query_txt and query_txt not in searches:
                searches.append(query_txt)
            if meta.get('location'):
                loc_counts[str(meta['location']).strip()] += 2
            if meta.get('max_price'):
                try:
                    max_budgets.append(float(meta['max_price']))
                except (TypeError, ValueError):
                    pass
            for key, _ in AMENITY_KEYS:
                short = key.replace('_available', '').replace('borehole_', '').replace('_on_site', '').replace('_service', '')
                if meta.get(key) or meta.get(short):
                    amenity_counts[key] += 2

    profile['preferred_locations'] = [loc for loc, _ in loc_counts.most_common(3)]
    profile['preferred_amenities'] = [k for k, _ in amenity_counts.most_common(4)]
    profile['preferred_room_types'] = [rt for rt, _ in room_type_counts.most_common(2)]
    profile['viewed_estate_ids'] = viewed_ids[:10]
    profile['viewed_estate_names'] = viewed_names[:6]
    profile['recent_searches'] = searches[:5]
    if budgets:
        profile['avg_budget'] = round(sum(budgets) / len(budgets))
    if max_budgets:
        profile['max_budget'] = round(sum(max_budgets) / len(max_budgets))
    return profile


def parse_preferences_from_text(text: str) -> Dict[str, Any]:
    """Extract explicit budget, distance (min/m/km), room type, location, and amenity hints."""
    low = (text or '').lower()
    prefs: Dict[str, Any] = {
        'amenities': [],
        'max_budget': None,
        'max_distance_m': None,
        'room_type': None,
        'location': None,
    }

    # Budget detection (e.g. 60,000, 60 000, 60000, 60k)
    m_k = re.search(r'(\d{2,3})\s*k\b', low)
    m_num = re.search(r'(\d{2,3}[\s.,]?\d{3})', low)
    if m_num:
        raw = re.sub(r'[\s.,]', '', m_num.group(1))
        try:
            val = float(raw)
            if 5000 <= val <= 500000:
                prefs['max_budget'] = val
        except ValueError:
            pass
    elif m_k:
        try:
            val = float(m_k.group(1)) * 1000
            if 5000 <= val <= 500000:
                prefs['max_budget'] = val
        except ValueError:
            pass

    # Distance detection: minutes from school/campus/university (~80m/min walking) or meters/km
    m_min = re.search(r'(\d+(?:[.,]\d+)?)\s*(?:min|mins|minutes?)\b', low)
    m_m = re.search(r'(\d{2,4})\s*(?:m|metres|meters|mètres)\b', low)
    m_km = re.search(r'(\d+(?:[.,]\d+)?)\s*km\b', low)
    if m_min:
        try:
            mins = float(m_min.group(1).replace(',', '.'))
            prefs['max_distance_m'] = max(80, int(mins * 85))
        except ValueError:
            pass
    elif m_m:
        try:
            prefs['max_distance_m'] = int(m_m.group(1))
        except ValueError:
            pass
    elif m_km:
        try:
            prefs['max_distance_m'] = int(float(m_km.group(1).replace(',', '.')) * 1000)
        except ValueError:
            pass

    if 'studio' in low:
        prefs['room_type'] = 'studio'
    elif 'double' in low or 'coloc' in low or 'shared' in low or 'deux' in low:
        prefs['room_type'] = 'double'
    elif 'individuelle' in low or 'single' in low or 'seul' in low or 'chambre' in low or 'room' in low:
        prefs['room_type'] = 'chambre'

    amenity_keywords = {
        'wifi': ['wifi', 'wi-fi', 'internet'],
        'generator_available': ['groupe', 'électrogène', 'electrogene', 'generator', 'courant', 'lumière', 'power'],
        'borehole_forage': ['forage', 'borehole', 'eau', 'water'],
        'cctv': ['caméra', 'camera', 'cctv', 'vidéo', 'video', 'surveillance'],
        'security_guard': ['sécurité', 'securite', 'security', 'gardien', 'guard', 'vigile'],
        'restaurant_on_site': ['restaurant', 'manger', 'repas', 'food'],
        'parking': ['parking', 'voiture', 'moto', 'car'],
        'fence': ['clôture', 'cloture', 'barrière', 'barriere', 'fence'],
        'cleaning_service': ['laverie', 'ménage', 'menage', 'cleaning', 'laundry'],
    }
    for key, kws in amenity_keywords.items():
        if any(kw in low for kw in kws):
            prefs['amenities'].append(key)

    if 'eyang' in low:
        prefs['location'] = 'Eyang'
    return prefs


def score_and_recommend_estates(
    target_estate: Optional[Estate] = None,
    target_room_category: Optional[RoomCategory] = None,
    exclude_estate_id: Optional[int] = None,
    habit_profile: Optional[Dict[str, Any]] = None,
    explicit_prefs: Optional[Dict[str, Any]] = None,
    limit: int = 3,
    request=None,
) -> List[Dict[str, Any]]:
    """
    Recommend available published estates ranked by similarity to the target
    estate/room (when full) AND the customer's learned habits & preferences.
    """
    qs = (
        Estate.objects
        .filter(status='published', is_verified=True)
        .prefetch_related('images', 'room_categories__physical_rooms')
    )
    if exclude_estate_id:
        qs = qs.exclude(id=exclude_estate_id)
    elif target_estate:
        qs = qs.exclude(id=target_estate.id)

    habit = habit_profile or {}
    prefs = explicit_prefs or {}

    target_price = None
    if target_room_category:
        target_price = float(target_room_category.price_per_month or target_room_category.price or 0) or None
    elif prefs.get('max_budget'):
        target_price = float(prefs['max_budget'])
    elif habit.get('max_budget') or habit.get('avg_budget'):
        target_price = float(habit.get('max_budget') or habit.get('avg_budget'))

    wanted_amenities = set(prefs.get('amenities') or []) | set(habit.get('preferred_amenities') or [])
    if target_estate:
        for key, _ in AMENITY_KEYS:
            if getattr(target_estate, key, False):
                wanted_amenities.add(key)

    wanted_room_type = prefs.get('room_type') or (habit.get('preferred_room_types') or [None])[0]
    preferred_locs = [l.lower() for l in (habit.get('preferred_locations') or [])]
    if target_estate and target_estate.location:
        preferred_locs.insert(0, target_estate.location.lower())
    if prefs.get('location'):
        preferred_locs.insert(0, prefs['location'].lower())

    scored = []
    for est in qs:
        avail = _estate_availability(est)
        if avail['available_rooms'] <= 0:
            continue

        score = 0.0
        reasons: List[str] = []

        # 1. Location match
        est_loc = (est.location or '').lower()
        if target_estate and target_estate.location and est_loc == target_estate.location.lower():
            score += 30
            reasons.append(f"Même secteur ({est.location})")
        elif any(loc in est_loc or est_loc in loc for loc in preferred_locs if loc):
            score += 20
            reasons.append(f"Secteur apprécié ({est.location})")

        # 2. Price / budget match
        best_cat = avail['available_categories'][0] if avail['available_categories'] else None
        if prefs.get('max_budget') and avail['available_categories']:
            within_budget = [c for c in avail['available_categories'] if 0 < (c['price'] or 0) <= prefs['max_budget']]
            if within_budget:
                best_cat = max(within_budget, key=lambda c: c['price'])
                score += 40
                reasons.append(f"≤ {int(prefs['max_budget']):,} FCFA ({int(best_cat['price']):,} FCFA)".replace(',', ' '))
            else:
                best_cat = min(avail['available_categories'], key=lambda c: abs((c['price'] or 0) - prefs['max_budget']))
                score -= 15
        elif target_price and avail['available_categories']:
            best_cat = min(
                avail['available_categories'],
                key=lambda c: abs((c['price'] or 0) - target_price)
            )
            cat_price = best_cat['price'] or avail['min_price']
            if cat_price > 0:
                diff_ratio = abs(cat_price - target_price) / max(target_price, 1)
                if diff_ratio <= 0.25:
                    score += 20
                    reasons.append("Tarif similaire")

        # 2b. Explicit max distance match (walking minutes / meters from campus)
        max_dist = prefs.get('max_distance_m')
        est_dist = int(est.distance or 9999)
        if max_dist:
            if est_dist <= max_dist:
                walk_min = max(1, round(est_dist / 80))
                score += 35
                reasons.append(f"~{walk_min} min du campus ({est_dist}m)")
            else:
                score -= 10

        # 3. Room type match
        if wanted_room_type and avail['available_categories']:
            for c in avail['available_categories']:
                nm = (c['name'] or '').lower()
                if (wanted_room_type == 'studio' and 'studio' in nm) or \
                   (wanted_room_type == 'double' and ('double' in nm or c.get('occupancy') == 'double')) or \
                   (wanted_room_type == 'chambre' and 'studio' not in nm and 'double' not in nm):
                    best_cat = c
                    score += 18
                    reasons.append(c['name'])
                    break

        # 4. Amenities match (boost explicit requested amenities strongly)
        explicit_am = set(prefs.get('amenities') or [])
        matched_am = []
        for key, label in AMENITY_KEYS:
            if getattr(est, key, False):
                if key in explicit_am:
                    score += 25
                    matched_am.insert(0, label)
                elif key in wanted_amenities:
                    score += 5
                    matched_am.append(label)
            elif key in explicit_am:
                score -= 12
        if matched_am:
            reasons.append(' · '.join(matched_am[:2]))

        # 5. Rating & proximity boost
        try:
            rating_val = float(est.rating or 0)
        except (TypeError, ValueError):
            rating_val = 0.0
        score += rating_val * 4
        if (est.distance or 9999) <= 500:
            score += 6

        if not reasons:
            reasons.append(f"{avail['available_rooms']} chambre(s) libre(s)")

        amenity_badges = [lbl for key, lbl in AMENITY_KEYS if getattr(est, key, False)][:4]

        scored.append((score, {
            'id': est.id,
            'name': est.name,
            'location': est.location,
            'distance': est.distance,
            'rating': est.rating,
            'image': _build_image_url(est, request=request),
            'min_price': avail['min_price'],
            'available_rooms': avail['available_rooms'],
            'matching_room_category': best_cat,
            'amenities': amenity_badges,
            'reason': ' · '.join(reasons[:2]),
        }))

    scored.sort(key=lambda item: item[0], reverse=True)
    return [item[1] for item in scored[:limit]]


def _build_catalog_context(limit: int = 18) -> str:
    """Compact summary of available published estates for Gemini grounding."""
    estates = (
        Estate.objects
        .filter(status='published', is_verified=True)
        .prefetch_related('room_categories__physical_rooms')
        .order_by('-id')[:limit]
    )
    lines = []
    for est in estates:
        avail = _estate_availability(est)
        ams = [lbl for key, lbl in AMENITY_KEYS if getattr(est, key, False)]
        cats_txt = ', '.join(
            f"{c['name']} ({int(c['price'])} FCFA/mois, {c['available_rooms']} libre(s))"
            for c in avail['available_categories'][:4]
        ) or 'Complet actuellement'
        lines.append(
            f"- ID {est.id}: {est.name} | Quartier: {est.location} | Distance campus: {est.distance}m | "
            f"Note: {est.rating}/5 | Chambres libres: {avail['available_rooms']} | "
            f"Équipements: {', '.join(ams[:5]) or 'Standard'} | Catégories: {cats_txt}"
        )
    return '\n'.join(lines) if lines else 'Aucune cité publiée pour le moment.'


def _fallback_assistant_reply(
    message: str,
    habit: Dict[str, Any],
    recs: List[Dict[str, Any]],
) -> str:
    """Deterministic, concise helper when GEMINI_API_KEY is not configured."""
    low = (message or '').lower()

    if any(k in low for k in ['comment réserver', 'how to reserve', 'how can i reserve', 'réserver', 'reserve']):
        return (
            "Pour réserver sur Eyang Estate :\n"
            "1. Ouvrez la fiche d'une cité et choisissez votre chambre disponible sur le plan par bâtiment/étage.\n"
            "2. Sélectionnez vos dates d'arrivée/départ et vos suppléments éventuels, puis validez.\n"
            "3. Une fois acceptée par l'administration/bailleur, votre facture et preuve de réservation PDF est disponible."
        )

    if any(k in low for k in ['comment utiliser', 'how do i use', 'aide', 'help', 'fonctionne']):
        return (
            "Sur Eyang Estate, vous pouvez explorer les cités depuis la page d'accueil ou la carte interactive, "
            "filtrer par budget et équipements (Wi-Fi, forage, groupe...), consulter les chambres libres étage par étage "
            "et suivre vos réservations depuis votre tableau de bord."
        )

    if recs:
        intro = "Voici les meilleures cités disponibles adaptées à votre profil"
        if habit.get('viewed_estate_names'):
            intro += f" (d'après vos consultations récentes comme {', '.join(habit['viewed_estate_names'][:2])})"
        intro += " :"
        lines = [
            f"• {r['name']} ({r['location']}) — dès {int(r['min_price']):,} FCFA/mois · {r['available_rooms']} chambre(s) libre(s)".replace(',', ' ')
            for r in recs
        ]
        return intro + "\n" + "\n".join(lines)

    return "Aucune chambre disponible ne correspond exactement à ces critères pour le moment. Essayez d'élargir votre budget ou de consulter nos autres cités."


def ask_gemini_assistant(
    message: str,
    user=None,
    session_key: Optional[str] = None,
    previous_interaction_id: Optional[str] = None,
    history: Optional[List[Dict[str, str]]] = None,
    request=None,
) -> Dict[str, Any]:
    """
    Answer user questions and recommend estates using Gemini (`gemini-helium`)
    grounded in live catalog + learned ActivityEvent habits.
    """
    habit = extract_user_habit_profile(user=user, session_key=session_key)
    explicit_prefs = parse_preferences_from_text(message)
    recs = score_and_recommend_estates(
        habit_profile=habit,
        explicit_prefs=explicit_prefs,
        limit=3,
        request=request,
    )

    from django.conf import settings
    api_key = (
        getattr(settings, 'GEMINI_API_KEY', '')
        or os.environ.get('GEMINI_API_KEY')
        or os.environ.get('GOOGLE_API_KEY')
    )
    reply_text = None
    new_interaction_id = None

    if api_key:
        try:
            from google import genai
            client = genai.Client(api_key=api_key)

            catalog_ctx = _build_catalog_context()
            habit_ctx = (
                f"Habitudes apprises de l'utilisateur : "
                f"Secteurs={habit['preferred_locations'] or ['Non défini']}, "
                f"Budget moyen={habit['avg_budget'] or 'Non défini'} FCFA, "
                f"Équipements appréciés={habit['preferred_amenities'] or ['Non défini']}, "
                f"Types={habit['preferred_room_types'] or ['Non défini']}, "
                f"Cités déjà consultées={habit['viewed_estate_names'] or ['Aucune']}, "
                f"Recherches récentes={habit['recent_searches'] or ['Aucune']}."
            )
            recs_ctx = '\n'.join(
                f"- {r['name']} (ID {r['id']}, {r['location']}, dès {int(r['min_price'])} FCFA/mois, {r['available_rooms']} libres, raison: {r['reason']})"
                for r in recs
            ) or 'Aucune.'

            system_instruction = (
                "Tu es l'assistant minimaliste d'Eyang Estate (plateforme de logements étudiants à Eyang / Yaoundé). "
                "Réponds de façon claire, concise, naturelle et sans blabla inutile, dans la langue de l'utilisateur (français par défaut). "
                "Aide-le à comprendre comment utiliser la plateforme, comment réserver une chambre (choisir un bâtiment/étage/chambre libre, choisir ses dates, envoyer la demande, puis recevoir sa facture PDF une fois acceptée), "
                "et recommande-lui uniquement des cités réelles issues du catalogue ci-dessous en tenant compte de ses préférences et de son activité.\n\n"
                f"{habit_ctx}\n\n"
                f"Meilleures recommandations calculées pour ce message :\n{recs_ctx}\n\n"
                f"Catalogue en direct des cités publiées :\n{catalog_ctx}"
            )

            kwargs: Dict[str, Any] = {
                'model': 'gemini-helium',
                'system_instruction': system_instruction,
                'input': message,
            }
            if previous_interaction_id:
                kwargs['previous_interaction_id'] = previous_interaction_id

            interaction = client.interactions.create(**kwargs)
            if getattr(interaction, 'output_text', None):
                reply_text = interaction.output_text.strip()
                new_interaction_id = getattr(interaction, 'id', None)
        except Exception as exc:
            logger.warning("Gemini assistant fallback triggered: %s", exc)

    if not reply_text:
        reply_text = _fallback_assistant_reply(message, habit, recs)

    # Record chatbot interaction in ActivityEvent so the system learns from user queries
    try:
        sess_obj = None
        if session_key:
            sess_obj = VisitorSession.objects.filter(session_key=session_key).first()
        ActivityEvent.objects.create(
            user=user if (user is not None and getattr(user, 'is_authenticated', False)) else None,
            session=sess_obj,
            event_type='search',
            action_label=f"Assistant: {message[:120]}",
            path='/chatbot',
            metadata={
                'source': 'chatbot',
                'query': message[:250],
                'max_price': explicit_prefs.get('max_budget'),
                'location': explicit_prefs.get('location'),
                'room_type': explicit_prefs.get('room_type'),
                'amenities': explicit_prefs.get('amenities'),
            },
        )
    except Exception:
        pass

    return {
        'reply': reply_text,
        'recommendations': recs,
        'interaction_id': new_interaction_id,
        'learned_preferences': {
            'locations': habit.get('preferred_locations', []),
            'avg_budget': habit.get('avg_budget'),
            'amenities': habit.get('preferred_amenities', []),
            'room_types': habit.get('preferred_room_types', []),
        },
    }
