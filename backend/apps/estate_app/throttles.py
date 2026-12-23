"""Per-endpoint rate limits. Rates live in REST_FRAMEWORK['DEFAULT_THROTTLE_RATES']."""
from rest_framework.throttling import SimpleRateThrottle

from .permissions import is_admin


class _ScopedIPThrottle(SimpleRateThrottle):
    def get_cache_key(self, request, view):
        if request.method != 'POST':
            return None
        return self.cache_format % {'scope': self.scope, 'ident': self.get_ident(request)}


class LoginThrottle(_ScopedIPThrottle):
    scope = 'login'


class RegisterThrottle(_ScopedIPThrottle):
    scope = 'register'

    def get_cache_key(self, request, view):
        # Admins create accounts from the back office, several in a row.
        if is_admin(request.user):
            return None
        return super().get_cache_key(request, view)


class PasswordResetThrottle(_ScopedIPThrottle):
    scope = 'password_reset'


class PublicFormThrottle(_ScopedIPThrottle):
    scope = 'public_form'


class ActivityThrottle(_ScopedIPThrottle):
    scope = 'activity'


class VerifyInvoiceThrottle(SimpleRateThrottle):
    scope = 'verify_invoice'

    def get_cache_key(self, request, view):
        return self.cache_format % {'scope': self.scope, 'ident': self.get_ident(request)}
