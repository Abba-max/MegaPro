"""
Media URLs and serving.

ID cards, payment receipts and invoices are private: with local storage they are
only served through a short-lived signed URL.
"""
from django.conf import settings
from django.core import signing
from django.http import Http404
from django.views.static import serve

PRIVATE_PREFIXES = ('id_cards/', 'receipts/', 'invoices/', 'bills/')
_SALT = 'private-media'


def file_url(field_file, request=None):
    """Absolute URL for a stored file, signed when the file is private."""
    if not field_file:
        return None
    url = field_file.url
    if url.startswith('http'):
        return url
    name = field_file.name.replace('\\', '/')
    if name.startswith(PRIVATE_PREFIXES):
        url = f'{url}?sig={signing.TimestampSigner(salt=_SALT).sign(name)}'
    return request.build_absolute_uri(url) if request else url


def serve_media(request, path):
    if '..' in path.split('/'):
        raise Http404
    user = getattr(request, 'user', None)  # Django admin session
    if path.startswith(PRIVATE_PREFIXES) and not (user and user.is_active and user.is_staff):
        try:
            signed = signing.TimestampSigner(salt=_SALT).unsign(
                request.GET.get('sig', ''), max_age=settings.PRIVATE_MEDIA_URL_TTL)
        except signing.BadSignature:
            raise Http404
        if signed != path:
            raise Http404
    response = serve(request, path, document_root=settings.MEDIA_ROOT)
    response['X-Content-Type-Options'] = 'nosniff'
    return response
