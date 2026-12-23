# project/urls.py
from django.contrib import admin
from django.urls import path, include
from django.conf import settings
from django.conf.urls.static import static
from apps.estate_app.media import serve_media
from rest_framework_simplejwt.views import TokenRefreshView
from apps.estate_app.api_views import MyTokenObtainPairView
from django.views.generic import TemplateView
from django.urls import re_path

urlpatterns = [
    path('admin/', admin.site.urls),

    # ── App routes (API + auth/register, auth/me) ───────────────
    path('', include('apps.estate_app.urls')),

    # ── JWT ─────────────────────────────────────────────────────
    # MyTokenObtainPairView injecte role/name/initials dans le token
    path('api/token/',         MyTokenObtainPairView.as_view(), name='token_obtain_pair'),
    path('api/token/refresh/', TokenRefreshView.as_view(),      name='token_refresh'),
    re_path(r'^(?!api|admin|static|media).*$', TemplateView.as_view(template_name='index.html')),
]

# Local storage: served by Django in every environment, with private files signed.
if not settings.USE_CLOUDINARY:
    urlpatterns.insert(0, re_path(r'^media/(?P<path>.+)$', serve_media))

if settings.DEBUG:
    urlpatterns += static(settings.STATIC_URL, document_root=settings.STATIC_ROOT)
