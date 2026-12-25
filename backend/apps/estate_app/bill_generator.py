# apps/estate_app/bill_generator.py
"""
Bill (Invoice) PDF generator using xhtml2pdf (pure-Python, no system deps).
Generates the PDF from an HTML template and saves it to the Invoice's pdf_file
field, which routes to Cloudinary when CLOUDINARY_CLOUD_NAME is configured.
"""

import base64
import io
import logging
from pathlib import Path
from django.conf import settings
from django.template.loader import render_to_string
from django.core.files.base import ContentFile

logger = logging.getLogger(__name__)


def _get_logo_data_uri() -> str:
    """Return a base64 data URI for the Eyang Estate logo if present."""
    candidates = [
        Path(settings.BASE_DIR) / 'frontend_build' / 'assets' / 'images' / 'logo.png',
        Path(settings.BASE_DIR).parent / 'MegaPro1.1' / 'Code' / 'eyang-frontend' / 'public' / 'assets' / 'images' / 'logo.png',
    ]
    for path in candidates:
        if path.is_file():
            try:
                encoded = base64.b64encode(path.read_bytes()).decode('ascii')
                return f"data:image/png;base64,{encoded}"
            except Exception:
                pass
    return ""


def _render_pdf_bytes(html_string: str) -> bytes:
    """Convert an HTML string to PDF bytes using xhtml2pdf."""
    try:
        from xhtml2pdf import pisa
    except ImportError:
        raise RuntimeError(
            "xhtml2pdf is not installed. Run: pip install xhtml2pdf"
        )

    result_buf = io.BytesIO()
    pisa_status = pisa.CreatePDF(
        src=io.StringIO(html_string),
        dest=result_buf,
        encoding='utf-8',
    )
    if pisa_status.err:
        raise RuntimeError(f"xhtml2pdf error: {pisa_status.err}")
    return result_buf.getvalue()


def build_reservation_snapshot(room_category) -> dict:
    """
    Build a JSON-serialisable snapshot of the estate + room-category state
    at the time the reservation is created.  Stored in
    Reservation.reservation_details_json so the client always sees the
    details as they were when they booked, even if the owner edits later.
    """
    estate = room_category.estate

    # Characteristics
    chars = {
        'floors':             getattr(estate, 'etages', 1),
        'water_bills':        'free' if not estate.water_bills else 'paid',
        'electricity_bills':  'free' if not estate.electricity_bills else 'paid',
        'fence':              estate.fence,
        'caretaker':          estate.caretaker,
        'security_guard':     estate.security_guard,
        'restaurant':         estate.restaurant_on_site,
        'forage':             estate.borehole_forage,
        'generator':          estate.generator_available,
        'wifi':               estate.wifi,
        'parking':            estate.parking,
        'laundry_service':    estate.cleaning_service,
        'cctv':               getattr(estate, 'cctv', False),
        'allowed_gender':     getattr(estate, 'allowed_gender', 'all'),
        'terrain_de_sport':   getattr(estate, 'Terrain_de_sport', False),
        'max_capacity':       getattr(estate, 'max_capacity', None),
    }

    # Equipment list
    equipment_list = []
    for eq in room_category.equipment_set.select_related('equipment').all():
        equipment_list.append({
            'name':         eq.equipment.part_name,
            'quantity':     eq.quantity,
            'surface_area': float(eq.surface_area_m2) if eq.surface_area_m2 else None,
            'condition':    eq.condition,
        })

    # Supplements
    supplements_list = []
    for sup in estate.supplements_set.filter(is_available=True):
        supplements_list.append({
            'id':          sup.id,
            'name':        sup.name,
            'price':       float(sup.price),
            'description': sup.description,
        })

    return {
        'estate': {
            'id':              estate.id,
            'name':            estate.name,
            'address':         estate.location,
            'owner_email':     estate.owner.email if estate.owner else '',
            'owner_phone':     estate.owner.contact if estate.owner else '',
            'characteristics': chars,
        },
        'room_category': {
            'id':             room_category.id,
            'name':           room_category.name,
            'surface_area':   float(room_category.dimensions or room_category.surface_area or 0),
            'price_per_month': float(room_category.price_per_month or room_category.price),
            'occupancy':      room_category.occupancy,
            'room_size':      room_category.get_room_size_display() if hasattr(room_category, 'get_room_size_display') else room_category.room_size,
            'wifi':           bool(room_category.wifi),
            'tv':             bool(room_category.tv),
            'fridge':         bool(room_category.fridge),
            'description':    room_category.description,
            'equipment':      equipment_list,
        },
        'supplements': supplements_list,
    }


def generate_invoice_pdf(invoice, send_email: bool = True) -> bool:
    """
    Render the unified invoice/receipt/contract HTML template and save the
    resulting PDF to invoice.pdf_file. Returns True on success, False on failure.
    """
    try:
        from datetime import date
        reservation = invoice.reservation
        snapshot = reservation.reservation_details_json or {}
        custom = snapshot.get('custom_invoice') or {}
        estate_snap = snapshot.get('estate', {}) or {}
        room_snap = snapshot.get('room_category', {}) or {}
        chars = estate_snap.get('characteristics', {}) or {}

        # Dates & months
        start = reservation.check_in
        end = reservation.check_out
        default_months = 1
        if start and end:
            default_months = max(1, (end.year - start.year) * 12 + (end.month - start.month))

        months = int(custom.get('months') or default_months or 1)
        default_rent = float(
            room_snap.get('price_per_month', 0)
            or getattr(reservation.room_category, 'price_per_month', 0)
            or getattr(reservation.room_category, 'price', 0)
            or 0
        )
        monthly_rent = float(custom.get('monthly_rent') if custom.get('monthly_rent') is not None else default_rent)
        rent_subtotal = monthly_rent * max(1, months)
        deposit = float(custom.get('deposit') if custom.get('deposit') is not None else default_rent)

        selected_supps = snapshot.get('selected_supplements') or []
        default_extra = sum(float(s.get('price') or 0) for s in selected_supps if isinstance(s, dict)) * max(1, months)
        extra_fees = float(custom.get('extra_fees') if custom.get('extra_fees') is not None else default_extra)
        discount = float(custom.get('discount') or 0)

        computed_total = max(0.0, rent_subtotal + deposit + extra_fees - discount)
        total_amount = float(custom.get('total') if custom.get('total') is not None else (invoice.total_amount or computed_total))
        if custom.get('total') is not None and float(invoice.total_amount or 0) != total_amount:
            invoice.total_amount = total_amount

        wf_status = (snapshot.get('workflow_status') or reservation.status or 'ACCEPTED').upper()
        default_status_label = 'PAYÉE — QUITTANCE CONFIRMÉE' if wf_status == 'PAID' else 'ACCEPTÉE — PREUVE DE RÉSERVATION'

        room_num = getattr(getattr(reservation, 'room', None), 'room_number', None)
        default_room_label = f"{room_snap.get('name') or reservation.room_category.name}{' · ' + str(room_num) if room_num else ''}"

        default_contract = [
            '1. Le présent document vaut preuve officielle de réservation pour le logement désigné ci-dessus.',
            '2. Le locataire s’engage à régler le montant total selon les modalités convenues et à respecter le règlement intérieur de la cité.',
            '3. La caution est conservée à titre de garantie locative et restituée en fin de séjour sous réserve de l’état des lieux.',
        ]
        contract_raw = custom.get('contract_terms')
        if contract_raw:
            contract_lines = [line.strip() for line in str(contract_raw).splitlines() if line.strip()]
        else:
            contract_lines = default_contract

        # Equipment / characteristics / services summaries
        equipments_summary = custom.get('equipments_summary') or [
            eq.get('name') for eq in (room_snap.get('equipment') or []) if isinstance(eq, dict) and eq.get('name')
        ]
        characteristics_summary = custom.get('characteristics_summary') or []
        if not characteristics_summary and chars:
            char_labels = [
                ('fence', 'Clôture'), ('caretaker', 'Concierge'), ('security_guard', 'Sécurité'),
                ('wifi', 'Wi-Fi'), ('generator', 'Groupe électrogène'), ('forage', 'Forage'),
                ('parking', 'Parking'), ('restaurant', 'Restaurant'), ('cctv', 'Vidéosurveillance'),
                ('laundry_service', 'Laverie'), ('terrain_de_sport', 'Terrain de sport'),
            ]
            characteristics_summary = [lbl for key, lbl in char_labels if chars.get(key)]

        included_services = custom.get('included_services') or [
            s.get('name') for s in (snapshot.get('supplements') or []) if isinstance(s, dict) and float(s.get('price') or 0) == 0
        ]

        room_description = custom.get('room_description')
        if not room_description:
            parts = []
            if room_snap.get('surface_area'):
                parts.append(f"{room_snap.get('surface_area')} m²")
            if room_snap.get('wifi'):
                parts.append('WiFi')
            if room_snap.get('tv'):
                parts.append('TV')
            if room_snap.get('fridge'):
                parts.append('Frigo')
            if room_snap.get('description'):
                parts.append(str(room_snap.get('description')))
            room_description = ' · '.join(parts)

        client_full_name = custom.get('client_name') or (
            f"{reservation.user.first_name} {reservation.user.last_name}".strip()
            or reservation.user.username
            or reservation.user.email
        )

        context = {
            'invoice': invoice,
            'reservation': reservation,
            'invoice_number': custom.get('invoice_number') or f"FAC-{date.today().year}-{str(reservation.id).zfill(4)}",
            'proof_code': f"RES-{reservation.id}-{date.today().year}",
            'show_logo': custom.get('show_logo', True),
            'logo_data_uri': _get_logo_data_uri(),
            'issuer_name': custom.get('issuer_name') or 'Eyang Estate',
            'issuer_subtitle': custom.get('issuer_subtitle') or 'Facture, Contrat & Preuve de Réservation',
            'status_label': custom.get('status_label') or default_status_label,
            'handler_name': custom.get('handler_name') or snapshot.get('handler_name') or '',
            'client_name': client_full_name,
            'client_email': custom.get('client_email') or reservation.user.email or '',
            'client_phone': custom.get('client_phone') or getattr(reservation.user, 'contact', '') or '',
            'estate_name': custom.get('estate_name') or estate_snap.get('name') or reservation.room_category.estate.name,
            'estate_location': custom.get('estate_location') or estate_snap.get('address') or reservation.room_category.estate.location,
            'room_label': custom.get('room_label') or default_room_label,
            'check_in_str': custom.get('check_in') or (start.strftime('%d/%m/%Y') if start else '–'),
            'check_out_str': custom.get('check_out') or (end.strftime('%d/%m/%Y') if end else '–'),
            'months': months,
            'monthly_rent': monthly_rent,
            'rent_subtotal': rent_subtotal,
            'deposit': deposit,
            'extra_fees': extra_fees,
            'discount': discount,
            'total_amount': total_amount,
            'payment_terms': custom.get('payment_terms') or 'Paiement par Mobile Money ou en espèces auprès de la caisse.',
            'note': custom.get('note') if custom.get('note') is not None else (reservation.note or ''),
            'room_description': room_description or '',
            'equipments_summary': ' · '.join(equipments_summary) if equipments_summary else '',
            'characteristics_summary': ' · '.join(characteristics_summary) if characteristics_summary else '',
            'included_services': ' · '.join(included_services) if included_services else '',
            'contract_lines': contract_lines,
        }

        html_string = render_to_string('bills/bill_template.html', context)
        pdf_bytes = _render_pdf_bytes(html_string)

        filename = f"bills/invoice_{invoice.invoice_id}.pdf"
        invoice.pdf_file.save(filename, ContentFile(pdf_bytes), save=True)
        logger.info("Bill PDF generated: %s", filename)

        if send_email:
            from .utils import send_bill_email
            send_bill_email(reservation, invoice)

        return True

    except Exception as exc:
        logger.error("Bill generation failed for invoice %s: %s", getattr(invoice, 'invoice_id', '?'), exc, exc_info=True)
        return False
