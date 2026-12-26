# project/settings.py
from pathlib import Path
import os
import sys
import dj_database_url
from decouple import config
from datetime import timedelta
from corsheaders.defaults import default_headers
from django.core.exceptions import ImproperlyConfigured

BASE_DIR = Path(__file__).resolve().parent.parent

TESTING = 'test' in sys.argv
# Off unless explicitly enabled; local development sets DEBUG=True in backend/.env.
DEBUG = config('DEBUG', default=False, cast=bool)
GEMINI_API_KEY = config('GEMINI_API_KEY', default='')

_INSECURE_KEY = 'django-insecure-local-development-only-not-for-deployment'
SECRET_KEY = config('SECRET_KEY', default='')
if not SECRET_KEY:
    if not (DEBUG or TESTING):
        raise ImproperlyConfigured('SECRET_KEY must be set when DEBUG is off.')
    SECRET_KEY = _INSECURE_KEY

ALLOWED_HOSTS = config('ALLOWED_HOSTS', default='147.93.47.169,127.0.0.1,eyang-estate.onrender.com,localhost,https://eyangestate.com,http://eyangestate.com,https://www.eyangestate.com,http://www.eyangestate.com').split(',')

# ── Security Settings (Production) ──────────────────────────────────────────
if not DEBUG and 'test' not in sys.argv:
    SECURE_SSL_REDIRECT = config('SECURE_SSL_REDIRECT', default=True, cast=bool)
    SESSION_COOKIE_SECURE = True
    CSRF_COOKIE_SECURE = True
    SECURE_HSTS_SECONDS = 31536000
    SECURE_HSTS_INCLUDE_SUBDOMAINS = True
    SECURE_HSTS_PRELOAD = True
    SECURE_CONTENT_TYPE_NOSNIFF = True
    SECURE_BROWSER_XSS_FILTER = True
    X_FRAME_OPTIONS = 'DENY'
    SECURE_PROXY_SSL_HEADER = ('HTTP_X_FORWARDED_PROTO', 'https')

CSRF_TRUSTED_ORIGINS = config('CSRF_TRUSTED_ORIGINS', default='http://147.93.47.169:3006,http://147.93.47.169,https://eyang-estate.onrender.com,http://127.0.0.1:8000,http://localhost:8000,https://eyangestate.com,http://eyangestate.com').split(',')

INSTALLED_APPS = [
    'daphne',
    'django.contrib.admin',
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.messages',
    'django.contrib.staticfiles',
    'cloudinary_storage',
    'cloudinary',
    'apps.estate_app',
    'rest_framework',
    'rest_framework_simplejwt',
    'rest_framework_simplejwt.token_blacklist',
    'corsheaders',
    'channels',
]

MIDDLEWARE = [
    'corsheaders.middleware.CorsMiddleware',
    'django.middleware.gzip.GZipMiddleware',
    'django.middleware.security.SecurityMiddleware',
    'whitenoise.middleware.WhiteNoiseMiddleware',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]

ROOT_URLCONF        = 'project.urls'
WSGI_APPLICATION    = 'project.wsgi.application'
ASGI_APPLICATION    = 'project.asgi.application'

# ── Channels ───────────────────────────────────────────────────────────────
_REDIS_URL = config('REDIS_URL', default=None)
if _REDIS_URL:
    CHANNEL_LAYERS = {
        'default': {
            'BACKEND': 'channels_redis.core.RedisChannelLayer',
            'CONFIG': {
                'hosts': [_REDIS_URL],
            },
        },
    }
else:
    # Fallback for local development without Redis
    CHANNEL_LAYERS = {
        'default': {
            'BACKEND': 'channels.layers.InMemoryChannelLayer'
        }
    }

TEMPLATES = [{
    'BACKEND': 'django.template.backends.django.DjangoTemplates',
    'DIRS': [
        os.path.join(BASE_DIR, 'templates'),
        os.path.join(BASE_DIR, 'frontend_build')
    ],
    'APP_DIRS': True,
    'OPTIONS': {'context_processors': [
        'django.template.context_processors.debug',
        'django.template.context_processors.request',
        'django.contrib.auth.context_processors.auth',
        'django.contrib.messages.context_processors.messages',
    ]},
}]

database_url = config('DATABASE_URL', default=None)
if database_url and database_url.startswith('sqlite://'):
    DATABASES = {
        'default': {
            'ENGINE': 'django.db.backends.sqlite3',
            'NAME': BASE_DIR / database_url.replace('sqlite:///', '').replace('sqlite://', ''),
        }
    }
else:
    DATABASES = {
        'default': {
            'ENGINE':   'django.db.backends.postgresql',
            'NAME':     config('DB_NAME', default='eyang'),
            'USER':     config('DB_USER', default='prisma'),
            'PASSWORD': config('DB_PASSWORD', default='prisma'),
            'HOST':     config('DB_HOST', default='db'),
            'PORT':     config('DB_PORT', default='5432'),
        }
    }
    if database_url and '://' in database_url and not database_url.startswith('://'):
        database_url = database_url.replace('postgres://', 'postgresql://', 1)
        try:
            db_config = dj_database_url.parse(database_url)
            if db_config.get('ENGINE'):
                if config('REQUIRE_DB_SSL', default=False, cast=bool):
                    db_config.setdefault('OPTIONS', {})['sslmode'] = 'require'
                DATABASES['default'] = db_config
        except Exception:
            pass  # Fall back to the individual DB_* settings above

AUTH_PASSWORD_VALIDATORS = [
    {'NAME': 'django.contrib.auth.password_validation.UserAttributeSimilarityValidator'},
    {'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator'},
    {'NAME': 'django.contrib.auth.password_validation.CommonPasswordValidator'},
    {'NAME': 'django.contrib.auth.password_validation.NumericPasswordValidator'},
]
LOGIN_URL       = '/login/'
AUTH_USER_MODEL = 'estate_app.User'

AUTHENTICATION_BACKENDS = [
    'apps.estate_app.backends.EmailOrUsernameModelBackend',
    'django.contrib.auth.backends.ModelBackend',
]


LANGUAGE_CODE = 'fr-fr'
TIME_ZONE     = 'Africa/Douala'
USE_I18N      = True
USE_TZ        = True

# ── Static & Media ─────────────────────────────────────────────────────────
STATIC_URL  = '/static/'
MEDIA_URL   = '/media/'

# Static files collected by collectstatic (whitenoise serves these in prod)
STATICFILES_DIRS = [os.path.join(BASE_DIR, 'frontend_build')]
STATIC_ROOT = os.path.join(BASE_DIR, 'static_cdn', 'static_root')

# Serve files from the frontend_build directory directly at the root URL (/, /styles.css, etc.)
WHITENOISE_ROOT = os.path.join(BASE_DIR, 'frontend_build')

MEDIA_ROOT = os.path.join(BASE_DIR, 'media')

# ── Cloudinary ─────────────────────────────────────────────────────────────
CLOUDINARY_STORAGE = {
    'CLOUD_NAME': config('CLOUDINARY_CLOUD_NAME', default=''),
    'API_KEY': config('CLOUDINARY_API_KEY', default=''),
    'API_SECRET': config('CLOUDINARY_API_SECRET', default=''),
}

# Opt-in: turning this on changes where media is read from, so copy existing
# files to Cloudinary first.
USE_CLOUDINARY = config('USE_CLOUDINARY', default=False, cast=bool)
STORAGES = {
    'default': {
        'BACKEND': 'cloudinary_storage.storage.MediaCloudinaryStorage' if USE_CLOUDINARY
                   else 'django.core.files.storage.FileSystemStorage',
    },
    'staticfiles': {
        'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage' if TESTING
                   else 'whitenoise.storage.CompressedStaticFilesStorage',
    },
}

# Lifetime of signed links to ID cards, receipts and invoices (seconds).
PRIVATE_MEDIA_URL_TTL = config('PRIVATE_MEDIA_URL_TTL', default=3600, cast=int)

DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'

# ── Email (Production) ─────────────────────────────────────────────────────
EMAIL_BACKEND       = config('EMAIL_BACKEND', default='django.core.mail.backends.smtp.EmailBackend')
EMAIL_HOST          = config('EMAIL_HOST', default='smtp.gmail.com')
EMAIL_PORT          = config('EMAIL_PORT', default=587, cast=int)
EMAIL_USE_TLS       = config('EMAIL_USE_TLS', default=True, cast=bool)
EMAIL_HOST_USER     = config('EMAIL_HOST_USER', default='eyangestate@gmail.com')
EMAIL_HOST_PASSWORD = config('EMAIL_HOST_PASSWORD', default='')
DEFAULT_FROM_EMAIL  = config('DEFAULT_FROM_EMAIL', default='Eyang Estate <eyangestate@gmail.com>')

# ── Africa's Talking ───────────────────────────────────────────────────────
AT_USERNAME  = config('AT_USERNAME',  default='sandbox')
AT_API_KEY   = config('AT_API_KEY',   default='')
AT_SENDER_ID = config('AT_SENDER_ID', default=None)

# ── WhatsApp ───────────────────────────────────────────────────────────────
WHATSAPP_CUSTOMER_SERVICE_NUMBER = config('WHATSAPP_CUSTOMER_SERVICE_NUMBER', default='237652552561')
WHATSAPP_ACCESS_TOKEN      = config('WHATSAPP_ACCESS_TOKEN', default='')
WHATSAPP_PHONE_NUMBER_ID   = config('WHATSAPP_PHONE_NUMBER_ID', default='')
WHATSAPP_API_VERSION       = config('WHATSAPP_API_VERSION', default='v21.0')
WHATSAPP_TEMPLATE_CUSTOMER = config('WHATSAPP_TEMPLATE_CUSTOMER', default='')
WHATSAPP_TEMPLATE_SERVICE  = config('WHATSAPP_TEMPLATE_SERVICE', default='')
WHATSAPP_TEMPLATE_LANG     = config('WHATSAPP_TEMPLATE_LANG', default='fr')

# ── DRF ────────────────────────────────────────────────────────────────────
REST_FRAMEWORK = {
    'DEFAULT_PERMISSION_CLASSES': [
        'rest_framework.permissions.IsAuthenticatedOrReadOnly',
    ],
    'DEFAULT_AUTHENTICATION_CLASSES': (
        'rest_framework_simplejwt.authentication.JWTAuthentication',
    ),
    'EXCEPTION_HANDLER': 'apps.estate_app.exceptions.custom_exception_handler',
    # Trusted reverse proxies in front of the app, used to find the client IP.
    'NUM_PROXIES': config('NUM_PROXIES', default=1, cast=int),
    'DEFAULT_THROTTLE_RATES': {
        scope: ('10000/min' if TESTING else rate) for scope, rate in {
            'login': '10/min',
            'register': '10/hour',
            'password_reset': '5/hour',
            'public_form': '20/hour',
            'activity': '120/min',
            'verify_invoice': '30/min',
        }.items()
    },
}

# ── SimpleJWT ──────────────────────────────────────────────────────────────
SIMPLE_JWT = {
    'ACCESS_TOKEN_LIFETIME':    timedelta(minutes=60),
    'REFRESH_TOKEN_LIFETIME':   timedelta(days=7),
    'ROTATE_REFRESH_TOKENS':    True,
    'BLACKLIST_AFTER_ROTATION': True,
    # A password change invalidates tokens issued before it.
    'CHECK_REVOKE_TOKEN':       True,
    'AUTH_HEADER_TYPES':        ('Bearer',),
    'TOKEN_OBTAIN_SERIALIZER':  'apps.estate_app.serializers.MyTokenObtainPairSerializer',
}

# ── CORS ───────────────────────────────────────────────────────────────────
CORS_ALLOWED_ORIGINS = [
    "http://localhost:4200",
    "http://127.0.0.1:4200",
    "https://eyangestate.com",
    "http://eyangestate.com",
    "https://eyang-estate.onrender.com",
    "http://147.93.47.169:3006",
    "http://147.93.47.169",
]
CORS_ALLOW_CREDENTIALS = True
CORS_ALLOW_HEADERS = (*default_headers, 'x-visitor-id')
if DEBUG:
    CORS_ALLOW_ALL_ORIGINS = True
    CORS_ORIGIN_ALLOW_ALL = True
FRONTEND_URL           = config('FRONTEND_URL', default='https://eyangestate.com')

# ── Celery ─────────────────────────────────────────────────────────────────
CELERY_BROKER_URL = config('REDIS_URL', default=config('CELERY_BROKER_URL', default='redis://eyangestate.com/0'))
CELERY_RESULT_BACKEND = CELERY_BROKER_URL
CELERY_TASK_ALWAYS_EAGER = config('CELERY_TASK_ALWAYS_EAGER', cast=bool, default=DEBUG or 'test' in sys.argv)

# ── CinetPay ───────────────────────────────────────────────────────────────
CINETPAY_API_KEY  = config('CINETPAY_API_KEY',  default='')
CINETPAY_SITE_ID  = config('CINETPAY_SITE_ID',  default='')
CINETPAY_NOTIFY_URL = config(
    'CINETPAY_NOTIFY_URL',
    default='http://147.93.47.169:3006/api/payments/notify/'
)
BACKEND_URL = config('BACKEND_URL', default='http://147.93.47.169:3006')

# ── Logging ───────────────────────────────────────────────────────────────
LOGGING = {
    'version': 1,
    'disable_existing_loggers': False,
    'formatters': {
        'verbose': {
            'format': '{levelname} {asctime} {module} {process:d} {thread:d} {message}',
            'style': '{',
        },
    },
    'handlers': {
        'console': {
            'class': 'logging.StreamHandler',
            'formatter': 'verbose',
        },
    },
    'root': {
        'handlers': ['console'],
        'level': 'INFO',
    },
}
