"""
WhatsApp notifications for reservations.

Two mechanisms:
* Click-to-chat link: opens WhatsApp with a pre-filled message. Needs no
  credentials, but the person has to press Send.
* WhatsApp Business Cloud API: sends automatically once WHATSAPP_ACCESS_TOKEN
  and WHATSAPP_PHONE_NUMBER_ID are set. A business-initiated message is only
  delivered through a template approved in Meta Business Manager, so set the
  WHATSAPP_TEMPLATE_* names in production.
"""
import logging
from urllib.parse import quote

import requests
from django.conf import settings

from .sms_utils import _format_phone_cm

logger = logging.getLogger(__name__)


def normalize(phone):
    """Digits only, with country code, as WhatsApp expects."""
    digits = ''.join(c for c in _format_phone_cm(phone) if c.isdigit())
    return digits if len(digits) >= 11 else ''


def click_to_chat_url(phone, text):
    return f'https://api.whatsapp.com/send?phone={normalize(phone)}&text={quote(text)}'


def is_configured():
    return bool(settings.WHATSAPP_ACCESS_TOKEN and settings.WHATSAPP_PHONE_NUMBER_ID)


def reservation_fields(reservation):
    user = reservation.user
    category = reservation.room_category
    return {
        'number': str(reservation.pk),
        'first_name': user.first_name or user.username,
        'full_name': user.get_full_name() or user.username,
        'phone': user.contact or 'non renseigné',
        'estate': category.estate.name,
        'room': category.name,
        'check_in': reservation.check_in.strftime('%d/%m/%Y'),
        'check_out': reservation.check_out.strftime('%d/%m/%Y'),
    }


def customer_message(f):
    return (f"Hello {f['first_name']} 😀 Eyang Estate a bien reçu votre réservation n°{f['number']} : "
            f"{f['estate']} ({f['room']}), du {f['check_in']} au {f['check_out']}. "
            "Nous vous recontactons très vite.")


def service_message(f):
    return (f"Nouvelle réservation n°{f['number']} : {f['full_name']} (tél. {f['phone']}), "
            f"{f['estate']} ({f['room']}), du {f['check_in']} au {f['check_out']}.")


def inquiry_message(f):
    """Written from the customer's side, for the click-to-chat link."""
    return (f"Hello Eyang Estate 😀 Je viens de réserver (n°{f['number']}) : {f['estate']} "
            f"({f['room']}), du {f['check_in']} au {f['check_out']}.")


def send_whatsapp(phone, text, template='', params=()):
    """Send one message through the Cloud API. Returns True on success."""
    to = normalize(phone)
    if not to or not is_configured():
        return False
    payload = {'messaging_product': 'whatsapp', 'to': to}
    if template:
        payload['type'] = 'template'
        payload['template'] = {
            'name': template,
            'language': {'code': settings.WHATSAPP_TEMPLATE_LANG},
            'components': [{'type': 'body',
                            'parameters': [{'type': 'text', 'text': str(p)} for p in params]}],
        }
    else:
        payload['type'] = 'text'
        payload['text'] = {'body': text}
    url = (f'https://graph.facebook.com/{settings.WHATSAPP_API_VERSION}/'
           f'{settings.WHATSAPP_PHONE_NUMBER_ID}/messages')
    try:
        response = requests.post(url, json=payload, timeout=10, headers={
            'Authorization': f'Bearer {settings.WHATSAPP_ACCESS_TOKEN}'})
        if response.ok:
            return True
        logger.warning('WhatsApp API refused a message (%s): %s', response.status_code, response.text[:300])
    except requests.RequestException as exc:
        logger.warning('WhatsApp API unreachable: %s', exc)
    return False


def notify_customer(reservation):
    f = reservation_fields(reservation)
    return send_whatsapp(
        reservation.user.contact, customer_message(f), settings.WHATSAPP_TEMPLATE_CUSTOMER,
        [f[k] for k in ('first_name', 'number', 'estate', 'room', 'check_in', 'check_out')])


def notify_customer_service(reservation):
    f = reservation_fields(reservation)
    return send_whatsapp(
        settings.WHATSAPP_CUSTOMER_SERVICE_NUMBER, service_message(f), settings.WHATSAPP_TEMPLATE_SERVICE,
        [f[k] for k in ('number', 'full_name', 'phone', 'estate', 'room', 'check_in', 'check_out')])
