"""Content rules for chat messages, shared by the REST and WebSocket paths."""
import re

from .models import BannedWord

_EMAIL = re.compile(r'[a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z0-9-.]+')
_PHONE = re.compile(r'(\+?\d[\s\-\.]*){8,}')
MAX_LENGTH = 4000


def check_message(text):
    """Return (code, message) when the text is not allowed, else None."""
    if len(text) > MAX_LENGTH:
        return 'TOO_LONG', '⛔ Message trop long.'
    if _EMAIL.search(text):
        return 'BANNED_CONTENT', "⛔ L'envoi d'adresses email est strictement interdit pour des raisons de sécurité."
    if _PHONE.search(text):
        return 'BANNED_CONTENT', "⛔ L'envoi de numéros de téléphone est strictement interdit pour des raisons de sécurité."
    lowered = text.lower()
    if any(w.lower() in lowered for w in BannedWord.objects.values_list('word', flat=True)):
        return 'BANNED_WORD', ("⛔ Votre message a été bloqué car il contient un terme interdit. "
                               "Le message n'a pas été envoyé. C'est interdit ici.")
    return None
