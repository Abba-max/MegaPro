from rest_framework import viewsets, permissions, status
from rest_framework.decorators import api_view, permission_classes, action, parser_classes
from rest_framework.response import Response
from rest_framework.parsers import MultiPartParser, FormParser, JSONParser
from django.db.models import Q
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.shortcuts import get_object_or_404
import logging
import secrets
from rest_framework_simplejwt.views import TokenObtainPairView
import uuid as _uuid
from django.views.decorators.csrf import csrf_exempt
from django.utils.decorators import method_decorator
from .models import Payment
from .cinetpay import initiate_payment, verify_payment

from .models import (
    Estate, EstateImage, Review, QuickOrder, ContactRequest,
    Conversation, Message, User, RoomCategory, RoomImage, Room,
    Reservation, Invoice, Equipment, RoomEquipment, Supplement,
    Characteristic, EstateCharacteristic,
    BannedWord, SystemLog, AuditLog,
)
from .serializers import (
    EstateSerializer, EstateImageSerializer, ReviewSerializer, QuickOrderSerializer,
    ContactRequestSerializer, RegisterSerializer,
    MyTokenObtainPairSerializer, UserSerializer,
    ConversationSerializer, ConversationDetailSerializer, MessageSerializer,
    RoomCategorySerializer, RoomImageSerializer, RoomSerializer,
    ReservationSerializer, InvoiceSerializer,
    EquipmentSerializer, RoomEquipmentWriteSerializer, RoomEquipmentReadSerializer,
    SupplementSerializer,
    CharacteristicSerializer, EstateCharacteristicSerializer,
)
from .permissions import (
    IsVerifiedOwner, IsEyangAdmin, IsOwnerOrAdmin, ManagesEstateOrReadOnly,
    is_admin, manages_estate,
)
from .serializers import AdminUserUpdateSerializer
from .media import file_url
from .moderation import check_message
from .uploads import validate_images
from .throttles import LoginThrottle, RegisterThrottle, PasswordResetThrottle, PublicFormThrottle, VerifyInvoiceThrottle
from rest_framework.decorators import throttle_classes
from rest_framework.exceptions import ValidationError, PermissionDenied
from rest_framework.permissions import SAFE_METHODS
from django.utils import timezone
from django.db.models import Sum, Avg
from .utils import send_verification_email, send_welcome_email, send_password_reset_email
from django.contrib.auth.tokens import default_token_generator
from django.utils.http import urlsafe_base64_decode
from django.utils.encoding import force_str

try:
    from .tasks import send_verification_email_task, send_welcome_email_task
    CELERY_AVAILABLE = True
except Exception:
    CELERY_AVAILABLE = False

logger = logging.getLogger(__name__)


def _int_param(request, name, default, maximum):
    try:
        value = int(request.query_params.get(name, default))
    except (TypeError, ValueError):
        return default
    return max(1, min(value, maximum))


def _password_errors(password, user=None):
    try:
        validate_password(password, user)
    except DjangoValidationError as e:
        return list(e.messages)
    return []


def _tokens_for(user):
    refresh = MyTokenObtainPairSerializer.get_token(user)
    return {'access': str(refresh.access_token), 'refresh': str(refresh)}


class MyTokenObtainPairView(TokenObtainPairView):
    serializer_class = MyTokenObtainPairSerializer
    throttle_classes = [LoginThrottle]

    def post(self, request, *args, **kwargs):
        response = super().post(request, *args, **kwargs)
        if response.status_code == 200:
            username = request.data.get('username')
            if username:
                user = User.objects.filter(Q(username=username) | Q(email__iexact=username)).first()
                if user:
                    from django.contrib.auth.signals import user_logged_in
                    user_logged_in.send(sender=user.__class__, request=request, user=user)
        return response


@api_view(['POST'])
@permission_classes([permissions.AllowAny])
@parser_classes([MultiPartParser, FormParser, JSONParser])
@throttle_classes([RegisterThrottle])
def register_view(request):
    serializer = RegisterSerializer(data=request.data, context={'request': request})
    if not serializer.is_valid():
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    password = serializer.validated_data.get('password', '')
    if errors := _password_errors(password):
        return Response({'password': errors}, status=status.HTTP_400_BAD_REQUEST)
    try:
        user = serializer.save()
        from .utils import log_audit
        log_audit(user=user, action="INSCRIPTION", request=request, result="SUCCESS", details=f"Inscription de l'utilisateur : {user.username} (Rôle: {user.user_type})")
        from .activity_tracker import record_activity, get_user_display_role
        u_name, u_role = get_user_display_role(user)
        record_activity(
            event_type='auth_signup',
            action_label=f"Nouvelle inscription : {u_name} ({u_role})",
            request=request,
            user=user,
            path='/signup',
        )
    except Exception:
        logger.exception("Registration failed")
        return Response({'detail': "L'inscription a échoué. Veuillez réessayer."}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

    try:
        if CELERY_AVAILABLE:
            send_verification_email_task.delay(user.id)
        else:
            send_verification_email(user)
    except Exception as e:
        print(f"Failed to send verification email: {e}")

    return Response(_tokens_for(user), status=status.HTTP_201_CREATED)


@api_view(['POST'])
@permission_classes([permissions.AllowAny])
def verify_email_view(request):
    uid_b64 = request.data.get('uid')
    token = request.data.get('token')

    if not uid_b64 or not token:
        return Response({'error': 'UID and token are required.'}, status=400)

    try:
        uid = force_str(urlsafe_base64_decode(uid_b64))
        user = User.objects.get(pk=uid)
    except (TypeError, ValueError, OverflowError, User.DoesNotExist):
        return Response({'error': 'Invalid user.'}, status=400)

    if default_token_generator.check_token(user, token):
        user.email_verified = True
        user.save(update_fields=['email_verified'])
        try:
            if CELERY_AVAILABLE:
                send_welcome_email_task.delay(user.id)
            else:
                send_welcome_email(user)
        except Exception as e:
            print(f"Failed to send welcome email: {e}")
        return Response({'message': 'Email verified successfully.'})
    else:
        return Response({'error': 'Invalid or expired token.'}, status=400)


@api_view(['POST'])
@permission_classes([permissions.AllowAny])
@throttle_classes([PasswordResetThrottle])
def password_reset_request_view(request):
    email = (request.data.get('email') or '').strip()
    if not email:
        return Response({'error': 'Email is required.'}, status=400)

    # filter(), not get(): legacy accounts may share an address.
    for user in User.objects.filter(email__iexact=email, is_active=True):
        try:
            send_password_reset_email(user)
        except Exception:
            logger.exception("Password reset email failed for user %s", user.pk)

    # Same answer whether or not the account exists.
    return Response({'message': 'Si un compte existe avec cet e-mail, un lien de réinitialisation a été envoyé.'})


@api_view(['POST'])
@permission_classes([permissions.AllowAny])
@throttle_classes([PasswordResetThrottle])
def password_reset_confirm_view(request):
    uidb64 = request.data.get('uid')
    token = request.data.get('token')
    new_password = request.data.get('new_password')

    if not uidb64 or not token or not new_password:
        return Response({'error': 'Données manquantes.'}, status=400)

    try:
        uid = urlsafe_base64_decode(uidb64).decode()
        user = User.objects.get(pk=uid)
    except (TypeError, ValueError, OverflowError, User.DoesNotExist):
        user = None

    if user is None or not default_token_generator.check_token(user, token):
        return Response({'error': 'Le lien de réinitialisation est invalide ou a expiré.'}, status=400)
    if errors := _password_errors(new_password, user):
        return Response({'error': ' '.join(errors)}, status=400)

    user.set_password(new_password)
    user.save()
    return Response({'message': 'Votre mot de passe a été réinitialisé avec succès.'})


@api_view(['GET', 'PUT', 'PATCH'])
@permission_classes([permissions.IsAuthenticated])
@parser_classes([MultiPartParser, FormParser, JSONParser])
def me_view(request):
    user = request.user
    if request.method in ['PUT', 'PATCH']:
        partial = (request.method == 'PATCH')
        serializer = UserSerializer(user, data=request.data, partial=partial, context={'request': request})
        if serializer.is_valid():
            serializer.save()
        else:
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    data = UserSerializer(user, context={'request': request}).data
    if user.is_staff or user.is_superuser:
        data['role'] = 'Admin'
    elif user.user_type == 'owner':
        data['role'] = 'Owner'
    else:
        role_map = {'1': 'Student', '2': 'Parent', '3': 'Local resident', '4': 'Visitor'}
        data['role'] = role_map.get(user.visitor_category, 'Student')
    data['phone'] = user.contact or ''
    data['address'] = user.address or ''
    full_name = f"{user.first_name} {user.last_name}".strip() or user.username
    data['name'] = full_name
    data['initials'] = ''.join(w[0].upper() for w in full_name.split()[:2]) or '??'
    return Response(data)


@api_view(['POST'])
@permission_classes([permissions.IsAuthenticated])
def change_password_view(request):
    user = request.user
    old_password = request.data.get('old_password', '')
    new_password = request.data.get('new_password', '')
    if not old_password or not new_password:
        return Response({'detail': 'Les deux champs sont requis.'}, status=status.HTTP_400_BAD_REQUEST)
    if not user.check_password(old_password):
        return Response({'detail': 'Mot de passe actuel incorrect.'}, status=status.HTTP_400_BAD_REQUEST)
    if errors := _password_errors(new_password, user):
        return Response({'detail': ' '.join(errors)}, status=status.HTTP_400_BAD_REQUEST)
    user.set_password(new_password)
    user.save()
    # Changing the password revokes existing tokens, so hand this session new ones.
    return Response({'detail': 'Mot de passe modifié avec succès.', **_tokens_for(user)})



class EstateViewSet(viewsets.ModelViewSet):
    queryset = Estate.objects.all().prefetch_related('images')
    serializer_class = EstateSerializer
    permission_classes = [IsOwnerOrAdmin]
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def get_queryset(self):
        qs = Estate.objects.all().select_related('owner').prefetch_related(
            'images',
            'characteristics_set',
            'room_categories',
            'room_categories__images',
            'room_categories__equipment_set__equipment',
            'room_categories__physical_rooms',
            'characteristics_set__characteristic',
            'supplements_set',
            'quick_orders',
            'reviews',
        )
        user = self.request.user
        if not is_admin(user):
            visible = Q(is_verified=True, status='published')
            if user.is_authenticated:
                visible |= Q(owner=user)
            qs = qs.filter(visible)
        if self.request.method in permissions.SAFE_METHODS:
            p = self.request.query_params
            if loc := p.get('location'): qs = qs.filter(location__icontains=loc)
            if st  := p.get('status'):   qs = qs.filter(status=st)
            
            # ── Boolean / Char features ──────────────────────────────────────────
            if gen := p.get('generator'):
                val = (gen.lower() == 'true' or gen == '1')
                has = Q(generator='1') | Q(generator_available=True)
                qs = qs.filter(has if val else ~has)
            if fog := p.get('forage'):
                val = (fog.lower() == 'true' or fog == '1')
                has = Q(forage='1') | Q(borehole_forage=True)
                qs = qs.filter(has if val else ~has)
            if rst := p.get('restaurant'):
                val = (rst.lower() == 'true' or rst == '1')
                has = Q(restaurant='1') | Q(restaurant_on_site=True)
                qs = qs.filter(has if val else ~has)
            
            if wifi := p.get('wifi'):      qs = qs.filter(wifi=(wifi.lower() == 'true' or wifi == '1'))
            if tv   := p.get('tv'):        qs = qs.filter(tv=(tv.lower() == 'true' or tv == '1'))
            if frid := p.get('fridge'):    qs = qs.filter(fridge=(frid.lower() == 'true' or frid == '1'))
            if ply  := p.get('playground'): qs = qs.filter(playground=(ply.lower() == 'true' or ply == '1'))
            if park := p.get('parking'):    qs = qs.filter(parking=(park.lower() == 'true' or park == '1'))
            if cctv := p.get('cctv'):       qs = qs.filter(cctv=(cctv.lower() == 'true' or cctv == '1'))
            if cln  := p.get('cleaning'):   qs = qs.filter(cleaning_service=(cln.lower() == 'true' or cln == '1'))
            if sport := p.get('sport'):     qs = qs.filter(Terrain_de_sport=(sport.lower() == 'true' or sport == '1'))
            
            # ── Numeric filters ──────────────────────────────────────────────────
            if mxd := p.get('max_dist'):   qs = qs.filter(distance__lte=mxd)
            if minp := p.get('min_price'): qs = qs.filter(price__gte=minp)
            if maxp := p.get('max_price'): qs = qs.filter(price__lte=maxp)
            
            # ── Nested filters ───────────────────────────────────────────────────
            if rsz := p.get('room_size'):
                qs = qs.filter(room_categories__room_size=rsz).distinct()
                
            if p.get('available') == 'true':
                qs = qs.filter(room_categories__available_rooms__gte=1).distinct()

            if p.get('mine') == '1' and self.request.user.is_authenticated:
                qs = qs.filter(owner=self.request.user)
        return qs

    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        ctx['request'] = self.request
        return ctx

    def _bump_estates_cache(self):
        from django.core.cache import cache
        try:
            cache.incr('estates_cache_version')
        except Exception:
            cache.set('estates_cache_version', int(cache.get('estates_cache_version', 1)) + 1)

    def perform_create(self, serializer):
        super().perform_create(serializer)
        self._bump_estates_cache()

    def perform_update(self, serializer):
        super().perform_update(serializer)
        self._bump_estates_cache()

    def perform_destroy(self, instance):
        super().perform_destroy(instance)
        self._bump_estates_cache()

    @staticmethod
    def _sort_estate_payload(data):
        def _order_key(item):
            cc = item.get('custom_characteristics') or {}
            raw = cc.get('display_order')
            try:
                pos = int(raw) if raw is not None else 999999
            except (TypeError, ValueError):
                pos = 999999
            return (pos, item.get('id', 0))

        if isinstance(data, list):
            return sorted(data, key=_order_key)
        if isinstance(data, dict) and isinstance(data.get('results'), list):
            data['results'] = sorted(data['results'], key=_order_key)
        return data

    def list(self, request, *args, **kwargs):
        from django.core.cache import cache
        user = request.user
        is_public_list = (
            not is_admin(user)
            and request.query_params.get('mine') != '1'
        )
        if is_public_list:
            ver = cache.get('estates_cache_version', 1)
            uid = user.id if user.is_authenticated else 'anon'
            qs_key = request.META.get('QUERY_STRING', '')
            cache_key = f"estates:list:v{ver}:{uid}:{qs_key}"
            cached = cache.get(cache_key)
            if cached is not None:
                return Response(cached)
            resp = super().list(request, *args, **kwargs)
            if resp.status_code == 200:
                resp.data = self._sort_estate_payload(resp.data)
                cache.set(cache_key, resp.data, 60)
            return resp
        resp = super().list(request, *args, **kwargs)
        if resp.status_code == 200:
            resp.data = self._sort_estate_payload(resp.data)
        return resp

    def retrieve(self, request, *args, **kwargs):
        instance = self.get_object()
        try:
            from .activity_tracker import record_activity
            record_activity(
                event_type='estate_view',
                action_label=f"A consulté la cité « {instance.name} » ({instance.location})",
                request=request,
                estate=instance,
                path=f"/housing/{instance.id}",
                dedupe_seconds=25,
            )
        except Exception:
            pass
        serializer = self.get_serializer(instance)
        return Response(serializer.data)

    def _requested_owner(self):
        owner_id = self.request.data.get('owner_id')
        if not owner_id:
            return None
        try:
            return User.objects.get(pk=owner_id)
        except (User.DoesNotExist, ValueError, TypeError):
            raise ValidationError({'owner_id': 'Propriétaire introuvable.'})

    def perform_create(self, serializer):
        user = self.request.user
        if is_admin(user):
            serializer.save(owner=self._requested_owner() or user, is_verified=True)
        elif user.user_type == 'owner':
            # Listed publicly once an admin approves it.
            serializer.save(owner=user, is_verified=False)
        else:
            raise PermissionDenied("Seuls les bailleurs peuvent publier une résidence.")
        from .utils import log_audit
        log_audit(user=user, action="CRÉATION_RÉSIDENCE", request=self.request, result="SUCCESS", details=f"Résidence créée : {serializer.instance.name} (ID: {serializer.instance.id})")

    # Changing what a listing claims to be sends it back to review.
    REVIEWED_FIELDS = ('name', 'location', 'lat', 'lng', 'description')

    def perform_update(self, serializer):
        user = self.request.user
        kwargs = {}
        if is_admin(user):
            if owner := self._requested_owner():
                kwargs['owner'] = owner
        else:
            current = serializer.instance
            data = serializer.validated_data
            if any(f in data and data[f] != getattr(current, f) for f in self.REVIEWED_FIELDS):
                kwargs['is_verified'] = False

        serializer.save(**kwargs)
        from .utils import log_audit
        log_audit(user=user, action="MODIFICATION_RÉSIDENCE", request=self.request, result="SUCCESS", details=f"Résidence modifiée : {serializer.instance.name} (ID: {serializer.instance.id})")

    @action(detail=True, methods=['post'], url_path='images',
            permission_classes=[permissions.IsAuthenticated],
            parser_classes=[MultiPartParser, FormParser])
    def upload_images(self, request, pk=None):
        estate = self.get_object()
        if not manages_estate(request.user, estate):
            return Response({'error': 'Non autorise.'}, status=403)
        files = request.FILES.getlist('images')
        if not files:
            return Response({'error': 'Aucune image fournie.'}, status=400)
        validate_images(files)

        import base64
        files_data = []
        for f in files:
            content = f.read()
            encoded = base64.b64encode(content).decode('utf-8')
            files_data.append({
                'name': f.name,
                'content': encoded
            })
        
        from .utils import _run_task
        from .tasks import upload_estate_images_task
        _run_task(upload_estate_images_task, estate.id, files_data)
        return Response({'message': 'Images en cours de traitement en arrière-plan.'}, status=202)

    @action(detail=True, methods=['delete'], url_path=r'images/(?P<image_id>\d+)',
            permission_classes=[permissions.IsAuthenticated])
    def delete_image(self, request, pk=None, image_id=None):
        estate = self.get_object()
        if not manages_estate(request.user, estate):
            return Response({'error': 'Non autorise.'}, status=403)
        try:
            img = EstateImage.objects.get(pk=image_id, estate=estate)
        except EstateImage.DoesNotExist:
            return Response({'error': 'Image introuvable.'}, status=404)
        img.image.delete(save=False)
        img.delete()
        return Response(status=204)

    @action(detail=True, methods=['post'], url_path='verify',
            permission_classes=[permissions.IsAdminUser])
    def verify(self, request, pk=None):
        estate = self.get_object()
        act = request.data.get('action', '').strip()
        if act == 'approve':
            estate.is_verified = True
            estate.save(update_fields=['is_verified'])
            return Response(EstateSerializer(estate, context={'request': request}).data)
        elif act == 'reject':
            estate.is_verified = False
            estate.save(update_fields=['is_verified'])
            return Response(EstateSerializer(estate, context={'request': request}).data)
        return Response({'error': 'Action invalide. Utilisez "approve" ou "reject".'}, status=400)

    @action(detail=True, methods=['post'], url_path='transfer-ownership',
            permission_classes=[permissions.IsAdminUser])
    def transfer_ownership(self, request, pk=None):
        estate = self.get_object()
        new_owner_id = request.data.get('new_owner_id')
        if not new_owner_id:
            return Response({'error': 'new_owner_id est requis.'}, status=400)
        try:
            new_owner = User.objects.get(pk=new_owner_id)
            estate.owner = new_owner
            estate.save(update_fields=['owner'])
            return Response(EstateSerializer(estate, context={'request': request}).data)
        except User.DoesNotExist:
            return Response({'error': 'Nouveau proprietaire introuvable.'}, status=404)

    @action(detail=True, methods=['get', 'post'], url_path='supplements',
            permission_classes=[permissions.IsAuthenticatedOrReadOnly])
    def supplements(self, request, pk=None):
        """GET: list supplements for estate. POST: add a supplement (owner/admin)."""
        estate = self.get_object()
        if request.method == 'GET':
            sups = estate.supplements_set.filter(is_available=True)
            return Response(SupplementSerializer(sups, many=True, context={'request': request}).data)
        # POST
        if not manages_estate(request.user, estate):
            return Response({'error': 'Non autorisé.'}, status=403)
        serializer = SupplementSerializer(
            data={**{k: request.data.get(k) for k in request.data}, 'estate': estate.id},
            context={'request': request}
        )
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data, status=201)

    @action(detail=True, methods=['get', 'post', 'delete'], 
            url_path=r'characteristics(?:/(?P<char_id>\d+))?',
            permission_classes=[permissions.IsAuthenticatedOrReadOnly])
    def characteristics(self, request, pk=None, char_id=None):
        """
        GET: list characteristics for estate. 
        POST: link a characteristic (body: {characteristic: id}).
        DELETE: unlink a characteristic (path: /characteristics/{char_id}/).
        """
        estate = self.get_object()
        
        if request.method == 'GET':
            chars = estate.characteristics_set.select_related('characteristic').all()
            return Response(EstateCharacteristicSerializer(chars, many=True).data)
            
        # POST / DELETE — only owner or admin
        if not manages_estate(request.user, estate):
            return Response({'error': 'Non autorisé.'}, status=403)
            
        if request.method == 'DELETE':
            if not char_id:
                return Response({'error': 'char_id requis dans l\'URL pour la suppression.'}, status=400)
            ec = estate.characteristics_set.filter(characteristic_id=char_id).first()
            if not ec:
                return Response({'error': 'Association introuvable.'}, status=404)
            ec.delete()
            return Response(status=204)

        # POST
        char_id_body = str(request.data.get('characteristic') or '')
        if not char_id_body.isdigit() or not Characteristic.objects.filter(pk=char_id_body).exists():
            return Response({'error': 'characteristic ID requis.'}, status=400)

        if estate.characteristics_set.filter(characteristic_id=char_id_body).exists():
            return Response({'error': 'Cette caractéristique est déjà associée.'}, status=400)

        ec = EstateCharacteristic.objects.create(estate=estate, characteristic_id=char_id_body)
        return Response(EstateCharacteristicSerializer(ec).data, status=201)


class RoomViewSet(viewsets.ModelViewSet):
    queryset = Room.objects.select_related('category__estate').all()
    serializer_class = RoomSerializer
    permission_classes = [permissions.IsAuthenticatedOrReadOnly]

    def get_queryset(self):
        qs = Room.objects.select_related('category__estate').all()
        cat_id = self.request.query_params.get('category')
        if cat_id:
            qs = qs.filter(category_id=cat_id)
        return qs

    def perform_update(self, serializer):
        room = self.get_object()
        if not manages_estate(self.request.user, room.category.estate):
            from rest_framework.exceptions import PermissionDenied
            raise PermissionDenied("Vous ne gérez pas cette résidence.")
        serializer.save()

    def perform_destroy(self, instance):
        if not manages_estate(self.request.user, instance.category.estate):
            from rest_framework.exceptions import PermissionDenied
            raise PermissionDenied("Vous ne gérez pas cette résidence.")
        instance.delete()

    @action(detail=True, methods=['patch', 'post'], url_path='set-status',
            permission_classes=[permissions.IsAuthenticated])
    def set_status(self, request, pk=None):
        room = self.get_object()
        estate = room.category.estate
        if not manages_estate(request.user, estate):
            return Response({'error': 'Non autorisé.'}, status=403)

        new_status = (request.data.get('status') or '').upper()
        valid_statuses = {'AVAILABLE', 'PENDING', 'OCCUPIED', 'MAINTENANCE'}
        if new_status not in valid_statuses:
            return Response({'error': f'Statut invalide. Choix: {", ".join(valid_statuses)}'}, status=400)

        with transaction.atomic():
            room.status = new_status
            room.save(update_fields=['status'])

            cat = RoomCategory.objects.select_for_update().get(pk=room.category_id)
            avail_count = cat.physical_rooms.filter(status='AVAILABLE').count()
            occ_count = cat.physical_rooms.filter(status='OCCUPIED').count()
            cat.available_rooms = avail_count
            cat.available_quantity = avail_count
            cat.quantity_available = avail_count
            cat.occupied_count = occ_count
            cat.save(update_fields=['available_rooms', 'available_quantity', 'quantity_available', 'occupied_count'])

        return Response({
            'id': room.id,
            'room_number': room.room_number,
            'status': room.status,
            'category_available_rooms': cat.available_rooms,
        })


class RoomCategoryViewSet(viewsets.ModelViewSet):
    queryset = RoomCategory.objects.all().prefetch_related('images', 'equipment_set__equipment', 'physical_rooms')
    serializer_class = RoomCategorySerializer
    permission_classes = [ManagesEstateOrReadOnly]

    def get_queryset(self):
        qs = RoomCategory.objects.all().prefetch_related('images', 'equipment_set__equipment', 'physical_rooms')
        eid = self.request.query_params.get('estate')
        if eid:
            qs = qs.filter(estate_id=eid)
        return qs

    def perform_create(self, serializer):
        """Auto-set available_rooms = total_rooms on creation."""
        total_val = self.request.data.get('total_rooms')
        try:
            total = int(total_val) if total_val is not None and str(total_val).strip() != '' else 1
        except (ValueError, TypeError):
            total = 1
        serializer.save(available_rooms=total)
        from .utils import log_audit
        log_audit(
            user=self.request.user,
            action="CRÉATION_CHAMBRE",
            request=self.request,
            result="SUCCESS",
            details=f"Création de la catégorie de chambre {serializer.instance.name} à {serializer.instance.estate.name} (Prix: {serializer.instance.price} FCFA)"
        )

    def perform_update(self, serializer):
        old_instance = self.get_object()
        old_price = old_instance.price
        serializer.save()
        new_instance = serializer.instance
        if old_price != new_instance.price:
            from .utils import log_audit
            log_audit(
                user=self.request.user,
                action="MODIFICATION_PRIX",
                request=self.request,
                result="SUCCESS",
                details=f"Changement de prix pour la catégorie {new_instance.name} à {new_instance.estate.name} : {old_price} -> {new_instance.price} FCFA"
            )

    @action(detail=True, methods=['post'], url_path='images',
            parser_classes=[MultiPartParser, FormParser])
    def upload_images(self, request, pk=None):
        room_cat = self.get_object()
        files = request.FILES.getlist('images')
        if not files:
            return Response({'error': 'Aucune image fournie.'}, status=400)
        validate_images(files)

        import base64
        files_data = []
        for f in files:
            content = f.read()
            encoded = base64.b64encode(content).decode('utf-8')
            files_data.append({
                'name': f.name,
                'content': encoded
            })
            
        from .utils import _run_task
        from .tasks import upload_room_images_task
        _run_task(upload_room_images_task, room_cat.id, files_data)
        return Response({'message': 'Images en cours de traitement en arrière-plan.'}, status=202)

    @action(detail=True, methods=['delete'], url_path=r'images/(?P<image_id>\d+)',
            permission_classes=[permissions.IsAuthenticated])
    def delete_image(self, request, pk=None, image_id=None):
        room_cat = self.get_object()
        if not manages_estate(request.user, room_cat.estate):
            return Response({'error': 'Non autorisé.'}, status=403)
        try:
            img = RoomImage.objects.get(pk=image_id, room_category=room_cat)
        except RoomImage.DoesNotExist:
            return Response({'error': 'Image introuvable.'}, status=404)
        img.image.delete(save=False)
        img.delete()
        return Response(status=204)


    @action(detail=True, methods=['get', 'post'], url_path='equipment')
    def equipment(self, request, pk=None):
        """GET: list equipment. POST: add equipment item (owner/admin)."""
        room_cat = self.get_object()
        if request.method == 'GET':
            items = room_cat.equipment_set.select_related('equipment').all()
            return Response(RoomEquipmentReadSerializer(items, many=True).data)
        # POST — only owner or admin
        if not manages_estate(request.user, room_cat.estate):
            return Response({'error': 'Non autorisé.'}, status=403)
        serializer = RoomEquipmentWriteSerializer(
            data={**{k: request.data.get(k) for k in request.data}, 'room_category': room_cat.id},
            context={'request': request}
        )
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(
            RoomEquipmentReadSerializer(serializer.instance).data, status=201
        )


class IsAuthorOrAdmin(permissions.BasePermission):
    def has_object_permission(self, request, view, obj):
        if request.method in SAFE_METHODS or view.action == 'like':
            return True
        return is_admin(request.user) or obj.user_id == request.user.id


class ReviewViewSet(viewsets.ModelViewSet):
    queryset = Review.objects.all()
    serializer_class = ReviewSerializer

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [permissions.AllowAny()]
        if self.action == 'create':
            return [permissions.IsAuthenticated()]
        return [permissions.IsAuthenticated(), IsAuthorOrAdmin()]

    def get_throttles(self):
        return [PublicFormThrottle()] if self.action == 'create' else []

    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        ctx['request'] = self.request
        return ctx

    def get_queryset(self):
        qs = Review.objects.all().select_related('estate', 'user').prefetch_related('likes', 'estate__images')
        p = self.request.query_params
        if eid := p.get('estate'): qs = qs.filter(estate_id=eid)
        if p.get('mine') == '1' and self.request.user.is_authenticated:
            qs = qs.filter(estate__owner=self.request.user)
        if p.get('client') == '1' and self.request.user.is_authenticated:
            qs = qs.filter(user=self.request.user)
        return qs

    @action(detail=True, methods=['post'], url_path='like',
            permission_classes=[permissions.IsAuthenticated])
    def like(self, request, pk=None):
        review = self.get_object()
        user = request.user
        if review.likes.filter(pk=user.pk).exists():
            review.likes.remove(user)
            liked = False
        else:
            review.likes.add(user)
            liked = True
        return Response({'liked': liked, 'likes_count': review.likes.count()})


def get_recommendations(estate, room_category=None):
    """
    Finds available estates in the same location as 'estate'.
    """
    qs = Estate.objects.filter(
        location=estate.location,
        status='published',
        is_verified=True
    ).exclude(id=estate.id).prefetch_related('images', 'room_categories')

    recommendations = []
    for suggested in qs:
        # Check if it has any free room
        total_qty = suggested.room_categories.aggregate(Sum('quantity_available'))['quantity_available__sum'] or 0
        total_occ = suggested.room_categories.aggregate(Sum('occupied_count'))['occupied_count__sum'] or 0
        if total_qty > total_occ:
            recommendations.append(suggested)
        if len(recommendations) >= 3:
            break
    return recommendations


def _scoped_to_participant(qs, user):
    """Rows the user submitted, or that concern an estate they own. Admins see all."""
    if is_admin(user):
        return qs
    return qs.filter(Q(user=user) | Q(estate__owner=user))


def _change_occupancy(room_category_id, delta):
    """Take (delta=1) or release (delta=-1) a room under a row lock. False when full."""
    rc = RoomCategory.objects.select_for_update().get(pk=room_category_id)
    if delta > 0 and rc.available_rooms < delta:
        return False
    rc.occupied_count = max(0, rc.occupied_count + delta)
    rc.available_rooms = max(0, min(rc.total_rooms, rc.available_rooms - delta))
    rc.save()
    return True


class QuickOrderViewSet(viewsets.ModelViewSet):
    queryset = QuickOrder.objects.all()
    serializer_class = QuickOrderSerializer
    http_method_names = ['get', 'post', 'patch', 'delete', 'head', 'options']

    def get_permissions(self):
        if self.action == 'create':
            return [permissions.AllowAny()]
        if self.action == 'verify_payment':
            return [IsEyangAdmin()]
        if self.action == 'partial_update':
            return [IsEyangAdmin()]
        return [permissions.IsAuthenticated()]

    def get_throttles(self):
        return [PublicFormThrottle()] if self.action == 'create' else []

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        room_category = serializer.validated_data.get('room_category')
        estate        = serializer.validated_data.get('estate')

        with transaction.atomic():
            if room_category and not _change_occupancy(room_category.id, 1):
                recs = get_recommendations(estate, room_category)
                recs_data = EstateSerializer(recs, many=True, context={'request': request}).data
                return Response(
                    {
                        "error": "FULL",
                        "detail": "Plus de chambres disponibles dans cette catégorie.",
                        "recommendations": recs_data
                    },
                    status=status.HTTP_400_BAD_REQUEST
                )

            # Online payment is disabled, so orders are accepted directly and
            # are never marked as paid.
            extra = {'status': 'accepted'}
            if request.user.is_authenticated:
                extra['user'] = request.user
            instance = serializer.save(**extra)

        # SMS + Email notifications — non-blocking, never raises
        try:
            from .utils import _run_task
            from .tasks import send_quickorder_sms_task, send_quickorder_created_email_task
            _run_task(send_quickorder_sms_task, instance.id)
            _run_task(send_quickorder_created_email_task, instance.id)
        except Exception as _notif_exc:
            import logging as _log
            _log.getLogger(__name__).warning("Notification dispatch failed: %s", _notif_exc)

        return Response(serializer.data, status=status.HTTP_201_CREATED)

    def get_queryset(self):
        qs = QuickOrder.objects.all().select_related('estate', 'room_category', 'user').prefetch_related('estate__images', 'estate__room_categories').order_by('-created_at')
        user = self.request.user
        if not user.is_authenticated:
            return qs.none()
        qs = _scoped_to_participant(qs, user)
        p = self.request.query_params
        if p.get('mine') == '1':
            qs = qs.filter(estate__owner=user)
        if p.get('client') == '1':
            qs = qs.filter(user=user)
        return qs

    def perform_destroy(self, instance):
        with transaction.atomic():
            if instance.status == 'accepted' and instance.room_category_id:
                _change_occupancy(instance.room_category_id, -1)
            instance.delete()

    @action(detail=True, methods=['patch'], url_path='accept')
    def accept(self, request, pk=None):
        order = self.get_object()
        if not manages_estate(request.user, order.estate):
            return Response({'error': 'error.not_authorized'}, status=403)

        with transaction.atomic():
            order = QuickOrder.objects.select_for_update().get(pk=order.pk)
            if order.status != 'accepted':
                if order.room_category_id and not _change_occupancy(order.room_category_id, 1):
                    return Response({'error': 'error.no_availability'}, status=400)
                order.status = 'accepted'
                order.save(update_fields=['status'])

        try:
            from .utils import _run_task
            from .tasks import send_quickorder_accepted_email_task
            _run_task(send_quickorder_accepted_email_task, order.id)
        except Exception as _notif_exc:
            import logging as _log
            _log.getLogger(__name__).warning("Email dispatch failed: %s", _notif_exc)

        return Response(QuickOrderSerializer(order, context={'request': request}).data)

    @action(detail=True, methods=['patch'], url_path='reject')
    def reject(self, request, pk=None):
        order = self.get_object()
        if not manages_estate(request.user, order.estate):
            return Response({'error': 'error.not_authorized'}, status=403)

        with transaction.atomic():
            order = QuickOrder.objects.select_for_update().get(pk=order.pk)
            if order.status == 'accepted' and order.room_category_id:
                _change_occupancy(order.room_category_id, -1)
            order.status = 'rejected'
            order.save(update_fields=['status'])

        try:
            from .utils import _run_task
            from .tasks import send_quickorder_rejected_email_task
            _run_task(send_quickorder_rejected_email_task, order.id)
        except Exception as _notif_exc:
            import logging as _log
            _log.getLogger(__name__).warning("Email dispatch failed: %s", _notif_exc)

        return Response(QuickOrderSerializer(order, context={'request': request}).data)

    @action(detail=True, methods=['post'], url_path='upload-receipt',
            parser_classes=[MultiPartParser, FormParser])
    def upload_receipt(self, request, pk=None):
        order = self.get_object()
        if order.user != request.user:
            return Response({'error': 'Non autorisé.'}, status=403)
        
        file = request.FILES.get('receipt')
        if not file:
            return Response({'error': 'Aucun fichier fourni.'}, status=400)
        validate_images([file])

        order.receipt = file
        order.status  = 'paid' # Moves to 'paid' but awaiting admin validation
        order.save(update_fields=['receipt', 'status'])
        
        return Response(QuickOrderSerializer(order, context={'request': request}).data)

    @action(detail=True, methods=['post'], url_path='verify-payment')
    def verify_payment(self, request, pk=None):
        order = self.get_object()
        action_type = request.data.get('action') # 'approve' or 'reject'
        
        if action_type == 'approve':
            order.is_payment_verified = True
            order.status = 'pending' # Now awaiting owner approval
            order.save(update_fields=['is_payment_verified', 'status'])
            
            # Notify Student
            from .notifications_utils import notify_user
            try:
                notify_user(
                    user=order.user,
                    n_type='info',
                    title_key='notification.payment_verified_title',
                    body_key='notification.payment_verified_body',
                    body_params={'estate': order.estate.name},
                    link='/dashboard',
                )
            except: pass
            
            # Notify Owner
            try:
                notify_user(
                    user=order.estate.owner,
                    n_type='new_booking',
                    title_key='notification.new_booking_title',
                    body_key='notification.new_booking_body',
                    body_params={'estate': order.estate.name, 'client': order.name},
                    link='/dashboard',
                )
            except: pass
            
            return Response({'message': 'Paiement vérifié avec succès.'})
            
        elif action_type == 'reject':
            order.is_payment_verified = False
            order.status = 'payment_failed'
            order.save(update_fields=['is_payment_verified', 'status'])
            return Response({'message': 'Paiement rejeté.'})
            
        return Response({'error': 'Action invalide.'}, status=400)


class ContactRequestViewSet(viewsets.ModelViewSet):
    queryset = ContactRequest.objects.all()
    serializer_class = ContactRequestSerializer

    def get_permissions(self):
        if self.action == 'create':
            return [permissions.AllowAny()]
        if self.action in ('update', 'partial_update'):
            return [IsEyangAdmin()]
        return [permissions.IsAuthenticated()]

    def get_throttles(self):
        return [PublicFormThrottle()] if self.action == 'create' else []

    def get_queryset(self):
        qs = ContactRequest.objects.all().select_related('estate').order_by('-submitted_at')
        user = self.request.user
        if not user.is_authenticated:
            return qs.none()
        qs = _scoped_to_participant(qs, user)
        if self.request.query_params.get('client') == '1':
            qs = qs.filter(user=user)
        return qs

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        self.perform_create(serializer)
        return Response({"message": "Message envoye avec succes.", "data": serializer.data},
                        status=status.HTTP_201_CREATED)


class ConversationViewSet(viewsets.ModelViewSet):
    serializer_class = ConversationSerializer
    permission_classes = [permissions.IsAuthenticated]
    http_method_names = ['get', 'post', 'delete', 'head', 'options']

    def get_serializer_class(self):
        if self.action == 'retrieve':
            return ConversationDetailSerializer
        return ConversationSerializer

    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        ctx['request'] = self.request
        return ctx

    def get_queryset(self):
        user = self.request.user
        return Conversation.objects.filter(
            Q(client=user) | Q(owner=user)
        ).select_related('client', 'owner', 'estate').prefetch_related(
            'messages', 'estate__images'
        ).order_by('-updated_at')

    def create(self, request, *args, **kwargs):
        estate_id = request.data.get('estate_id')
        owner_id = request.data.get('owner_id')
        if not estate_id or not owner_id:
            return Response({'error': 'estate_id and owner_id are required.'}, status=400)
        try:
            estate = Estate.objects.select_related('owner').get(pk=estate_id)
        except (Estate.DoesNotExist, ValueError, TypeError):
            return Response({'error': 'Estate or owner not found.'}, status=404)
        owner = estate.owner
        if str(owner.pk) != str(owner_id):
            return Response({'error': 'Estate or owner not found.'}, status=404)
        if owner == request.user:
            return Response({'error': 'Vous êtes le propriétaire de cette résidence.'}, status=400)
        conv, created = Conversation.objects.get_or_create(client=request.user, owner=owner, estate=estate)
        serializer = self.get_serializer(conv)
        return Response(serializer.data,
                        status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)

    @action(detail=True, methods=['post'], url_path='messages')
    def send_message(self, request, pk=None):
        conv = self.get_object()
        text = request.data.get('text', '').strip()
        if not text:
            return Response({'error': 'Message text is required.'}, status=400)

        if problem := check_message(text):
            return Response({'error': problem[0], 'message': problem[1]}, status=400)

        msg = Message.objects.create(conversation=conv, sender=request.user, text=text)
        conv.save()
        conv.messages.filter(read=False).exclude(sender=request.user).update(read=True)
        return Response(MessageSerializer(msg, context={'request': request}).data, status=201)

    @action(detail=True, methods=['post'], url_path='read')
    def mark_read(self, request, pk=None):
        conv = self.get_object()
        conv.messages.filter(read=False).exclude(sender=request.user).update(read=True)
        return Response({'status': 'ok'})


@api_view(['GET'])
@permission_classes([permissions.AllowAny])
def stats_view(request):
    from django.core.cache import cache
    ver = cache.get('estates_cache_version', 1)
    cache_key = f"stats:public:v{ver}"
    cached = cache.get(cache_key)
    if cached is not None:
        return Response(cached)

    published_estates = Estate.objects.filter(status='published').count()
    total_estates = Estate.objects.exclude(status='archived').count()
    estates_count = published_estates if published_estates > 0 else total_estates

    users_count = User.objects.filter(is_active=True).count()
    if users_count == 0:
        users_count = User.objects.count()

    orders_count = QuickOrder.objects.count() + Reservation.objects.count()
    reviews_count = Review.objects.count()

    data = {
        'estates': estates_count,
        'users': users_count,
        'students': User.objects.filter(user_type='visitor', visitor_category='1').count(),
        'reviews': reviews_count,
        'campuses': Estate.objects.filter(status='published').values('location').distinct().count(),
        'orders': orders_count,
    }
    cache.set(cache_key, data, 60)
    return Response(data)


@api_view(['GET'])
@permission_classes([permissions.IsAuthenticated])
def owner_stats_view(request):
    estates = Estate.objects.filter(owner=request.user)
    # Count both legacy and new bookings
    orders = QuickOrder.objects.filter(estate__owner=request.user)
    reservations = Reservation.objects.filter(room_category__estate__owner=request.user)
    
    room_stats = RoomCategory.objects.filter(estate__owner=request.user).aggregate(
        total_qty=Sum('quantity_available'), avg_price=Avg('price'))
    total_cap = room_stats['total_qty'] or 0
    
    # Simple occupancy heuristic: total confirmed/pending bookings vs total rooms
    occupied = min(total_cap, orders.count() + reservations.count())
    occ_pct = round((occupied / total_cap) * 100) if total_cap > 0 else 0
    
    ratings = [float(e.rating) for e in estates if e.rating and float(e.rating) > 0]
    avg_rating = round(sum(ratings) / len(ratings), 1) if ratings else 0
    
    return Response({
        'total_estates': estates.count(),
        'occupancy_pct': occ_pct,
        'pending_orders': orders.filter(status='pending').count() + reservations.filter(status='PENDING').count(),
        'avg_rating': avg_rating,
    })


@api_view(['GET'])
@permission_classes([permissions.IsAuthenticated])
def client_stats_view(request):
    user = request.user
    # Count both legacy QuickOrders and new Reservations
    total_orders = QuickOrder.objects.filter(user=user).count()
    total_res    = Reservation.objects.filter(user=user).count()
    
    return Response({
        'total_reservations': total_orders + total_res,
        'total_reviews': Review.objects.filter(user=user).count(),
        'total_messages': Message.objects.filter(sender=user).count(),
        'total_contacts': ContactRequest.objects.filter(user=user).count(),
    })


@api_view(['GET'])
@permission_classes([permissions.IsAuthenticated])
def online_users_view(request):
    try:
        from .consumers import ONLINE_USERS
        return Response({'online_user_ids': list(ONLINE_USERS)})
    except Exception:
        return Response({'online_user_ids': []})


@api_view(['GET'])
@permission_classes([IsEyangAdmin])
def admin_stats_view(request):
    from django.db.models import Count
    from django.db.models.functions import TruncMonth
    from datetime import timedelta

    total_users = User.objects.filter(is_active=True).count()
    total_estates = Estate.objects.count()
    
    # Combined counts
    total_orders = QuickOrder.objects.count() + Reservation.objects.count()
    total_reviews = Review.objects.count()
    pending_verifications = Estate.objects.filter(status='published', is_verified=False).count()

    recent_orders = QuickOrder.objects.select_related('estate').order_by('-created_at')[:5]
    recent_reservations = Reservation.objects.select_related('room_category__estate').order_by('-created_at')[:5]
    recent_reviews = Review.objects.select_related('estate').order_by('-created_at')[:5]

    activities = []
    for o in recent_orders:
        activities.append({'type': 'order', 'title': f"Reservation : {o.estate.name}",
                           'subtitle': o.name, 'created_at': o.created_at.isoformat()})
    for r in recent_reservations:
        activities.append({'type': 'order', 'title': f"Reservation : {r.room_category.estate.name}",
                           'subtitle': r.user.get_full_name() or r.user.username, 'created_at': r.created_at.isoformat()})
    for rev in recent_reviews:
        activities.append({'type': 'review', 'title': f"Avis sur : {rev.estate.name}",
                           'subtitle': rev.name, 'created_at': rev.created_at.isoformat()})
    
    activities.sort(key=lambda x: x['created_at'], reverse=True)

    six_months_ago = timezone.now() - timedelta(days=180)
    
    # Monthly combined
    monthly_orders = (QuickOrder.objects.filter(created_at__gte=six_months_ago)
                .annotate(month=TruncMonth('created_at'))
                .values('month').annotate(count=Count('id')))
    monthly_res = (Reservation.objects.filter(created_at__gte=six_months_ago)
                .annotate(month=TruncMonth('created_at'))
                .values('month').annotate(count=Count('id')))
    
    # Merge monthly stats
    stats_map = {}
    for m in monthly_orders:
        stats_map[m['month']] = m['count']
    for m in monthly_res:
        stats_map[m['month']] = stats_map.get(m['month'], 0) + m['count']
        
    sorted_months = sorted(stats_map.keys())
    monthly_data = [{'month': m.strftime('%b'), 'value': stats_map[m]} for m in sorted_months]

    pending_payments = QuickOrder.objects.filter(status='paid', is_payment_verified=False).count()

    res_pending = Reservation.objects.filter(status='PENDING').count() + QuickOrder.objects.filter(status__in=['pending', 'paid']).count()
    res_accepted = Reservation.objects.filter(status='ACCEPTED').count() + QuickOrder.objects.filter(status='accepted').count()
    res_rejected = Reservation.objects.filter(status__in=['REJECTED', 'CANCELLED']).count() + QuickOrder.objects.filter(status__in=['rejected', 'cancelled']).count()

    rev_counts = {str(s): 0 for s in range(1, 6)}
    rev_sum = 0
    for rev in Review.objects.only('rating'):
        r_int = max(1, min(5, int(round(rev.rating or 0))))
        rev_counts[str(r_int)] = rev_counts.get(str(r_int), 0) + 1
        rev_sum += r_int
    avg_rating = round(rev_sum / total_reviews, 1) if total_reviews > 0 else 0.0

    return Response({
        'total_users': total_users, 'total_estates': total_estates,
        'total_orders': total_orders, 'total_reviews': total_reviews,
        'pending_verifications': pending_verifications,
        'pending_payments': pending_payments,
        'recent_activities': activities[:8],
        'monthly_orders': monthly_data,
        'reservation_breakdown': {
            'pending': res_pending,
            'accepted': res_accepted,
            'rejected': res_rejected,
        },
        'review_breakdown': rev_counts,
        'average_rating': avg_rating,
    })


@api_view(['GET', 'DELETE'])
@permission_classes([IsEyangAdmin])
def admin_bookings_view(request):
    if request.method == 'DELETE':
        bid = request.query_params.get('id')
        try:
            with transaction.atomic():
                order = QuickOrder.objects.get(pk=bid)
                if order.status == 'accepted' and order.room_category_id:
                    _change_occupancy(order.room_category_id, -1)
                order.delete()
            return Response({'deleted': True})
        except QuickOrder.DoesNotExist:
            return Response({'error': 'Reservation introuvable.'}, status=404)
    orders = QuickOrder.objects.select_related('estate', 'user').order_by('-created_at')
    result = []
    for o in orders:
        result.append({
            'id': o.id, 'estate': o.estate_id, 'estate_name': o.estate.name,
            'name': o.name, 'phone': o.phone, 'note': o.note,
            'status': o.status, 'created_at': o.created_at.isoformat(),
            'user_email': o.user.email if o.user else None,
            'is_payment_verified': o.is_payment_verified,
            'receipt': file_url(o.receipt, request)
        })
    return Response(result)


# ── Platform Site Settings (JSON-persisted, app-wide) ────────────────────────
DEFAULT_SITE_SETTINGS = {
    'siteName': 'Eyang Estate',
    'siteEmail': 'eyangestate@gmail.com',
    'sitePhone': '+237 692 570 294',
    'siteAddress': 'Yaoundé, Cameroun',
    'description': 'Plateforme de logements pour étudiants près du campus.',
    'language': 'fr',
    'defaultTheme': 'light',
    'emailOnOrder': True,
    'emailOnReview': True,
    'emailOnContact': True,
    'maintenanceMode': False,
    'maintenanceMessage': 'La plateforme est momentanément en maintenance. Merci de réessayer dans quelques instants.',
}


def _settings_file_path():
    from pathlib import Path
    from django.conf import settings as django_settings
    base = Path(getattr(django_settings, 'MEDIA_ROOT', '.') or '.')
    base.mkdir(parents=True, exist_ok=True)
    return base / 'site_settings.json'


def _read_site_settings():
    import json
    data = dict(DEFAULT_SITE_SETTINGS)
    try:
        p = _settings_file_path()
        if p.exists():
            loaded = json.loads(p.read_text(encoding='utf-8'))
            if isinstance(loaded, dict):
                data.update({k: loaded[k] for k in DEFAULT_SITE_SETTINGS if k in loaded})
    except Exception:
        pass
    return data


@api_view(['GET'])
@permission_classes([permissions.AllowAny])
def site_settings_view(request):
    return Response(_read_site_settings())


@api_view(['GET', 'PATCH'])
@permission_classes([IsEyangAdmin])
def admin_site_settings_view(request):
    import json
    current = _read_site_settings()
    if request.method == 'PATCH' and isinstance(request.data, dict):
        for k in DEFAULT_SITE_SETTINGS:
            if k in request.data:
                current[k] = request.data[k]
        if current.get('language') not in ('fr', 'en'):
            current['language'] = 'fr'
        if current.get('defaultTheme') not in ('light', 'dark'):
            current['defaultTheme'] = 'light'
        try:
            _settings_file_path().write_text(
                json.dumps(current, ensure_ascii=False, indent=2),
                encoding='utf-8',
            )
        except Exception as exc:
            return Response({'error': str(exc)}, status=500)
    return Response(current)



@api_view(['GET', 'DELETE'])
@permission_classes([IsEyangAdmin])
def admin_reviews_view(request):
    if request.method == 'DELETE':
        rid = request.query_params.get('id')
        try:
            Review.objects.get(pk=rid).delete()
            return Response({'deleted': True})
        except Review.DoesNotExist:
            return Response({'error': 'Avis introuvable.'}, status=404)
    reviews = Review.objects.select_related('estate', 'user').order_by('-created_at')
    result = []
    for r in reviews:
        result.append({'id': r.id, 'estate': r.estate_id, 'estate_name': r.estate.name,
                       'name': r.name, 'rating': r.rating, 'comment': r.comment,
                       'created_at': r.created_at.isoformat(),
                       'user_email': r.user.email if r.user else None})
    return Response(result)


# ── Platform Site Settings (JSON-persisted, app-wide) ────────────────────────
DEFAULT_SITE_SETTINGS = {
    'siteName': 'Eyang Estate',
    'siteEmail': 'eyangestate@gmail.com',
    'sitePhone': '+237 692 570 294',
    'siteAddress': 'Yaoundé, Cameroun',
    'description': 'Plateforme de logements pour étudiants près du campus.',
    'language': 'fr',
    'defaultTheme': 'light',
    'emailOnOrder': True,
    'emailOnReview': True,
    'emailOnContact': True,
    'maintenanceMode': False,
    'maintenanceMessage': 'La plateforme est momentanément en maintenance. Merci de réessayer dans quelques instants.',
}


def _settings_file_path():
    from pathlib import Path
    from django.conf import settings as django_settings
    base = Path(getattr(django_settings, 'MEDIA_ROOT', '.') or '.')
    base.mkdir(parents=True, exist_ok=True)
    return base / 'site_settings.json'


def _read_site_settings():
    import json
    data = dict(DEFAULT_SITE_SETTINGS)
    try:
        p = _settings_file_path()
        if p.exists():
            loaded = json.loads(p.read_text(encoding='utf-8'))
            if isinstance(loaded, dict):
                data.update({k: loaded[k] for k in DEFAULT_SITE_SETTINGS if k in loaded})
    except Exception:
        pass
    return data


@api_view(['GET'])
@permission_classes([permissions.AllowAny])
def site_settings_view(request):
    return Response(_read_site_settings())


@api_view(['GET', 'PATCH'])
@permission_classes([IsEyangAdmin])
def admin_site_settings_view(request):
    import json
    current = _read_site_settings()
    if request.method == 'PATCH' and isinstance(request.data, dict):
        for k in DEFAULT_SITE_SETTINGS:
            if k in request.data:
                current[k] = request.data[k]
        if current.get('language') not in ('fr', 'en'):
            current['language'] = 'fr'
        if current.get('defaultTheme') not in ('light', 'dark'):
            current['defaultTheme'] = 'light'
        try:
            _settings_file_path().write_text(
                json.dumps(current, ensure_ascii=False, indent=2),
                encoding='utf-8',
            )
        except Exception as exc:
            return Response({'error': str(exc)}, status=500)
    return Response(current)



@api_view(['GET', 'DELETE'])
@permission_classes([IsEyangAdmin])
def admin_contacts_view(request):
    if request.method == 'DELETE':
        cid = request.query_params.get('id')
        try:
            ContactRequest.objects.get(pk=cid).delete()
            return Response({'deleted': True})
        except ContactRequest.DoesNotExist:
            return Response({'error': 'Contact introuvable.'}, status=404)
    contacts = ContactRequest.objects.select_related('estate').order_by('-submitted_at')
    result = []
    for c in contacts:
        result.append({'id': c.id, 'estate': c.estate_id,
                       'estate_name': c.estate.name if c.estate else None,
                       'name': c.name, 'email': c.email, 'phone': c.phone,
                       'message': c.message, 'submitted_at': c.submitted_at.isoformat()})
    return Response(result)


# ── Platform Site Settings (JSON-persisted, app-wide) ────────────────────────
DEFAULT_SITE_SETTINGS = {
    'siteName': 'Eyang Estate',
    'siteEmail': 'eyangestate@gmail.com',
    'sitePhone': '+237 692 570 294',
    'siteAddress': 'Yaoundé, Cameroun',
    'description': 'Plateforme de logements pour étudiants près du campus.',
    'language': 'fr',
    'defaultTheme': 'light',
    'emailOnOrder': True,
    'emailOnReview': True,
    'emailOnContact': True,
    'maintenanceMode': False,
    'maintenanceMessage': 'La plateforme est momentanément en maintenance. Merci de réessayer dans quelques instants.',
}


def _settings_file_path():
    from pathlib import Path
    from django.conf import settings as django_settings
    base = Path(getattr(django_settings, 'MEDIA_ROOT', '.') or '.')
    base.mkdir(parents=True, exist_ok=True)
    return base / 'site_settings.json'


def _read_site_settings():
    import json
    data = dict(DEFAULT_SITE_SETTINGS)
    try:
        p = _settings_file_path()
        if p.exists():
            loaded = json.loads(p.read_text(encoding='utf-8'))
            if isinstance(loaded, dict):
                data.update({k: loaded[k] for k in DEFAULT_SITE_SETTINGS if k in loaded})
    except Exception:
        pass
    return data


@api_view(['GET'])
@permission_classes([permissions.AllowAny])
def site_settings_view(request):
    return Response(_read_site_settings())


@api_view(['GET', 'PATCH'])
@permission_classes([IsEyangAdmin])
def admin_site_settings_view(request):
    import json
    current = _read_site_settings()
    if request.method == 'PATCH' and isinstance(request.data, dict):
        for k in DEFAULT_SITE_SETTINGS:
            if k in request.data:
                current[k] = request.data[k]
        if current.get('language') not in ('fr', 'en'):
            current['language'] = 'fr'
        if current.get('defaultTheme') not in ('light', 'dark'):
            current['defaultTheme'] = 'light'
        try:
            _settings_file_path().write_text(
                json.dumps(current, ensure_ascii=False, indent=2),
                encoding='utf-8',
            )
        except Exception as exc:
            return Response({'error': str(exc)}, status=500)
    return Response(current)



@api_view(['GET'])
@permission_classes([IsEyangAdmin])
def admin_users_view(request):
    users = User.objects.all().order_by('-date_joined')
    if request.query_params.get('pending_only') == '1':
        users = users.filter(user_type='owner', is_verified=False).exclude(id_card='')
    color_map = {'Student': '#3B82F6', 'Parent': '#8B5CF6', 'Owner': '#10B981', 'Admin': '#EF4444', 'Resident': '#64748B', 'Visitor': '#64748B'}
    result = []
    for u in users:
        if u.is_staff or u.is_superuser or u.user_type == 'admin':
            role = 'Admin'
        elif u.user_type == 'owner':
            role = 'Owner'
        else:
            role_map = {'1': 'Student', '2': 'Parent', '3': 'Resident', '4': 'Visitor'}
            role = role_map.get(u.visitor_category, 'Student')
        name = f"{u.first_name} {u.last_name}".strip() or u.username
        initials = ''.join(w[0].upper() for w in name.split()[:2]) or '??'
        result.append({'id': u.id, 'name': name, 'email': u.email or u.username,
                       'username': u.username,
                       'type': role, 'active': u.is_active, 'initials': initials,
                       'color': color_map.get(role, '#64748B'),
                       'joined': u.date_joined.isoformat(),
                       'is_verified': u.is_verified,
                       'id_card': file_url(u.id_card, request),
                       'phone': u.contact})
    return Response(result)


# ── Platform Site Settings (JSON-persisted, app-wide) ────────────────────────
DEFAULT_SITE_SETTINGS = {
    'siteName': 'Eyang Estate',
    'siteEmail': 'eyangestate@gmail.com',
    'sitePhone': '+237 692 570 294',
    'siteAddress': 'Yaoundé, Cameroun',
    'description': 'Plateforme de logements pour étudiants près du campus.',
    'language': 'fr',
    'defaultTheme': 'light',
    'emailOnOrder': True,
    'emailOnReview': True,
    'emailOnContact': True,
    'maintenanceMode': False,
    'maintenanceMessage': 'La plateforme est momentanément en maintenance. Merci de réessayer dans quelques instants.',
}


def _settings_file_path():
    from pathlib import Path
    from django.conf import settings as django_settings
    base = Path(getattr(django_settings, 'MEDIA_ROOT', '.') or '.')
    base.mkdir(parents=True, exist_ok=True)
    return base / 'site_settings.json'


def _read_site_settings():
    import json
    data = dict(DEFAULT_SITE_SETTINGS)
    try:
        p = _settings_file_path()
        if p.exists():
            loaded = json.loads(p.read_text(encoding='utf-8'))
            if isinstance(loaded, dict):
                data.update({k: loaded[k] for k in DEFAULT_SITE_SETTINGS if k in loaded})
    except Exception:
        pass
    return data


@api_view(['GET'])
@permission_classes([permissions.AllowAny])
def site_settings_view(request):
    return Response(_read_site_settings())


@api_view(['GET', 'PATCH'])
@permission_classes([IsEyangAdmin])
def admin_site_settings_view(request):
    import json
    current = _read_site_settings()
    if request.method == 'PATCH' and isinstance(request.data, dict):
        for k in DEFAULT_SITE_SETTINGS:
            if k in request.data:
                current[k] = request.data[k]
        if current.get('language') not in ('fr', 'en'):
            current['language'] = 'fr'
        if current.get('defaultTheme') not in ('light', 'dark'):
            current['defaultTheme'] = 'light'
        try:
            _settings_file_path().write_text(
                json.dumps(current, ensure_ascii=False, indent=2),
                encoding='utf-8',
            )
        except Exception as exc:
            return Response({'error': str(exc)}, status=500)
    return Response(current)



@api_view(['POST'])
@permission_classes([IsEyangAdmin])
def admin_quick_create_owner_view(request):
    """
    Fast 1-step Bailleur creation for Admins onboarding hostels on the field.
    Accepts { full_name, phone, email (optional), password (optional) }.
    """
    import re
    full_name = (request.data.get('full_name') or '').strip()
    phone = (request.data.get('phone') or '').strip()
    email = (request.data.get('email') or '').strip().lower()
    supplied_pwd = (request.data.get('password') or '').strip()
    raw_pwd = supplied_pwd or secrets.token_urlsafe(9)
    if supplied_pwd and (errors := _password_errors(supplied_pwd)):
        return Response({'error': ' '.join(errors)}, status=400)

    if not full_name:
        return Response({'error': 'Le nom du bailleur est requis.'}, status=400)

    parts = full_name.split(None, 1)
    first_name = parts[0]
    last_name = parts[1] if len(parts) > 1 else ''

    slug_base = re.sub(r'[^a-z0-9]+', '.', full_name.lower()).strip('.') or 'bailleur'
    if not email:
        clean_phone = re.sub(r'\D+', '', phone)[-6:] or str(_uuid.uuid4().hex[:5])
        email = f"{slug_base}.{clean_phone}@eyangestate.com"

    if User.objects.filter(email__iexact=email).exists():
        existing = User.objects.filter(email__iexact=email).first()
        return Response({
            'id': existing.id,
            'name': f"{existing.first_name} {existing.last_name}".strip() or existing.username,
            'email': existing.email,
            'phone': existing.contact or '',
            'type': 'Owner',
            'existing': True,
        }, status=200)

    username = slug_base[:24]
    suffix = 1
    while User.objects.filter(username=username).exists():
        suffix += 1
        username = f"{slug_base[:20]}{suffix}"

    owner_user = User.objects.create_user(
        username=username,
        email=email,
        password=raw_pwd,
        first_name=first_name,
        last_name=last_name,
        user_type='owner',
        contact=phone[:13] if phone else '',
        is_verified=True,
        is_active=True,
    )
    return Response({
        'id': owner_user.id,
        'name': f"{owner_user.first_name} {owner_user.last_name}".strip() or owner_user.username,
        'email': owner_user.email,
        'username': owner_user.username,
        'phone': owner_user.contact or '',
        'type': 'Owner',
        'active': True,
        'is_verified': True,
        # Shown once so the admin can hand it over; only a hash is stored.
        'temporary_password': None if supplied_pwd else raw_pwd,
    }, status=201)


@api_view(['POST'])
@permission_classes([IsEyangAdmin])
def admin_verify_owner_view(request, user_id):
    try:
        user = User.objects.get(pk=user_id, user_type='owner')
    except User.DoesNotExist:
        return Response({'error': 'Compte bailleur introuvable.'}, status=404)
    act = request.data.get('action')
    if act == 'approve':
        user.is_verified = True
        user.save(update_fields=['is_verified'])
        return Response({'id': user.id, 'is_verified': True})
    elif act == 'reject':
        user.is_verified = False
        if user.id_card:
            user.id_card.delete(save=False)
        user.save(update_fields=['is_verified', 'id_card'])
        return Response({'id': user.id, 'is_verified': False, 'rejected': True})
    return Response({'error': 'Action invalide.'}, status=400)


@api_view(['PATCH'])
@permission_classes([IsEyangAdmin])
def admin_toggle_user_view(request, user_id):
    try:
        user = User.objects.get(pk=user_id)
    except User.DoesNotExist:
        return Response({'error': 'Utilisateur introuvable.'}, status=404)
    user.is_active = not user.is_active
    user.save()
    return Response({'id': user.id, 'active': user.is_active})


@api_view(['PATCH'])
@permission_classes([IsEyangAdmin])
def admin_update_user_view(request, user_id):
    try:
        user = User.objects.get(pk=user_id)
    except User.DoesNotExist:
        return Response({'error': 'Utilisateur introuvable.'}, status=404)
    role = request.data.get('role')
    if user == request.user and role and role != 'Admin':
        return Response({'error': 'Vous ne pouvez pas retirer vos propres droits.'}, status=400)
    if user == request.user and request.data.get('is_active') is False:
        return Response({'error': 'Vous ne pouvez pas désactiver votre propre compte.'}, status=400)
    allowed_keys = ('first_name', 'last_name', 'username', 'email', 'contact', 'address', 'password', 'role', 'is_active', 'is_verified')
    data = {k: request.data.get(k) for k in allowed_keys if k in request.data}
    serializer = AdminUserUpdateSerializer(user, data=data, partial=True)
    serializer.is_valid(raise_exception=True)
    serializer.save()
    from .utils import log_audit
    log_audit(user=request.user, action="MODIFICATION_UTILISATEUR", request=request, details=f"Compte {user.pk} modifié ({', '.join(data)})")
    return Response({
        'id': user.id,
        'name': f"{user.first_name} {user.last_name}".strip() or user.username,
        'username': user.username,
        'email': user.email,
        'contact': user.contact,
        'address': user.address,
        'is_active': user.is_active,
        'is_verified': user.is_verified,
    })



@api_view(['DELETE'])
@permission_classes([IsEyangAdmin])
def admin_delete_user_view(request, user_id):
    try:
        user = User.objects.get(pk=user_id)
    except User.DoesNotExist:
        return Response({'error': 'Utilisateur introuvable.'}, status=404)
    if user == request.user:
        return Response({'error': 'Vous ne pouvez pas supprimer votre propre compte.'}, status=400)
    user.delete()
    return Response({'deleted': True, 'id': user_id})


from .models import Notification
from .serializers import NotificationSerializer


class NotificationViewSet(viewsets.ReadOnlyModelViewSet):
    """Notifications are created by the server only; users read them and mark them read."""
    serializer_class = NotificationSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        return Notification.objects.filter(user=self.request.user).order_by('-created_at')

    @action(detail=False, methods=['post'], url_path='mark-all-read')
    def mark_all_read(self, request):
        Notification.objects.filter(user=request.user, read=False).update(read=True)
        return Response({'status': 'ok'})

    @action(detail=True, methods=['post'], url_path='read')
    def mark_read(self, request, pk=None):
        notif = self.get_object()
        notif.read = True
        notif.save(update_fields=['read'])
        return Response({'status': 'ok'})


# ── New Architecture ViewSets ─────────────────────────────────────────────────────
from .services import accept_reservation, reject_reservation, cancel_reservation


class ReservationViewSet(viewsets.ModelViewSet):
    serializer_class   = ReservationSerializer
    permission_classes = [permissions.IsAuthenticated]
    # State changes go through accept / reject / cancel, which keep room counts right.
    http_method_names  = ['get', 'post', 'head', 'options']

    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        ctx['request'] = self.request
        return ctx

    def get_queryset(self):
        user = self.request.user
        qs = (
            Reservation.objects
            .select_related('room_category__estate__owner', 'room', 'user')
            .prefetch_related(
                'room_category__images',
                'room_category__equipment_set__equipment',
                'room_category__estate__images',
                'room_category__estate__supplements_set',
                'selected_supplements',
                'invoice',
            )
        )
        if not is_admin(user):
            qs = qs.filter(Q(user=user) | Q(room_category__estate__owner=user))
        return qs.order_by('-created_at')

    def _get_unscoped_reservation(self, pk):
        """
        Fetch a reservation by PK without applying the user-scoped get_queryset filter.
        Used by @action endpoints that do their own authorization checks.
        """
        from django.shortcuts import get_object_or_404
        return get_object_or_404(
            Reservation.objects.select_related(
                'room_category__estate__owner', 'user'
            ).prefetch_related('invoice'),
            pk=pk
        )

    @action(detail=True, methods=['post'], url_path='accept',
            permission_classes=[permissions.IsAuthenticated])
    def accept(self, request, pk=None):
        reservation = self._get_unscoped_reservation(pk)
        if not manages_estate(request.user, reservation.room_category.estate):
            return Response({'error': 'Non autorisé.'}, status=403)

        try:
            updated = accept_reservation(reservation.id)
            updated.refresh_from_db()
            return Response(
                ReservationSerializer(updated, context={'request': request}).data
            )
        except Exception as exc:
            return Response({'error': str(exc)}, status=400)

    @action(detail=True, methods=['post'], url_path='reject',
            permission_classes=[permissions.IsAuthenticated])
    def reject(self, request, pk=None):
        reservation = self._get_unscoped_reservation(pk)
        if not manages_estate(request.user, reservation.room_category.estate):
            return Response({'error': 'Non autorisé.'}, status=403)
        try:
            updated = reject_reservation(reservation.id)
            return Response(
                ReservationSerializer(updated, context={'request': request}).data
            )
        except Exception as exc:
            return Response({'error': str(exc)}, status=400)

    @action(detail=True, methods=['post', 'patch'], url_path='workflow',
            permission_classes=[permissions.IsAuthenticated])
    def workflow(self, request, pk=None):
        reservation = self._get_unscoped_reservation(pk)
        if not manages_estate(request.user, reservation.room_category.estate):
            return Response({'error': 'Non autorisé.'}, status=403)

        wf_status = (request.data.get('workflow_status') or '').upper()
        handler_name = (request.data.get('handler_name') or '').strip()
        custom_invoice = request.data.get('custom_invoice')

        valid_wf = {'PENDING', 'IN_TREATMENT', 'AWAIT', 'ACCEPTED', 'PAID', 'REJECTED'}
        if wf_status and wf_status not in valid_wf:
            return Response({'error': f'Statut invalide. Choix: {", ".join(valid_wf)}'}, status=400)

        try:
            if wf_status == 'ACCEPTED' and reservation.status == 'PENDING':
                reservation = accept_reservation(reservation.id)
                reservation.refresh_from_db()
            elif wf_status == 'REJECTED' and reservation.status in ('PENDING', 'ACCEPTED'):
                reservation = reject_reservation(reservation.id)
                reservation.refresh_from_db()
            elif wf_status in ('PENDING', 'IN_TREATMENT', 'AWAIT') and reservation.status != 'PENDING':
                reservation.status = 'PENDING'
                if reservation.room and reservation.room.status in ('PENDING', 'OCCUPIED'):
                    reservation.room.status = 'AVAILABLE'
                    reservation.room.save(update_fields=['status'])
        except Exception as exc:
            return Response({'error': str(exc)}, status=400)

        details = dict(reservation.reservation_details_json or {})
        update_fields = ['status', 'reservation_details_json', 'updated_at']

        if wf_status:
            details['workflow_status'] = wf_status
        if 'handler_name' in request.data:
            if handler_name:
                details['handler_name'] = handler_name
                details['handled_at'] = timezone.now().isoformat()
            else:
                details.pop('handler_name', None)
                details.pop('handled_at', None)
        elif wf_status == 'PENDING':
            details.pop('handler_name', None)
            details.pop('handled_at', None)
        if 'admin_note' in request.data:
            details['admin_note'] = (request.data.get('admin_note') or '').strip()
        if 'visit_required' in request.data:
            details['visit_required'] = bool(request.data.get('visit_required'))
        if isinstance(request.data.get('visits'), list):
            details['visits'] = request.data.get('visits')
        if isinstance(request.data.get('tracking_notes'), list):
            details['tracking_notes'] = request.data.get('tracking_notes')
        if isinstance(custom_invoice, dict):
            details['custom_invoice'] = custom_invoice

        # Optional full configuration fields (room, dates, price, note, supplements)
        if 'room_id' in request.data:
            rid = request.data.get('room_id')
            old_room = reservation.room
            if rid in (None, '', 0, '0'):
                if old_room and old_room.status in ('PENDING', 'OCCUPIED'):
                    old_room.status = 'AVAILABLE'
                    old_room.save(update_fields=['status'])
                reservation.room = None
                update_fields.append('room')
            else:
                from .models import Room
                try:
                    new_room = Room.objects.get(pk=int(rid), category=reservation.room_category)
                    if old_room and old_room.id != new_room.id and old_room.status in ('PENDING', 'OCCUPIED'):
                        old_room.status = 'AVAILABLE'
                        old_room.save(update_fields=['status'])
                    reservation.room = new_room
                    if reservation.status == 'ACCEPTED' or wf_status in ('ACCEPTED', 'PAID'):
                        new_room.status = 'OCCUPIED' if wf_status == 'PAID' else 'PENDING'
                        new_room.save(update_fields=['status'])
                    update_fields.append('room')
                except (Room.DoesNotExist, ValueError, TypeError):
                    return Response({'error': 'Chambre sélectionnée invalide pour cette catégorie.'}, status=400)

        from django.utils.dateparse import parse_date
        if ci_raw := request.data.get('check_in'):
            ci = parse_date(str(ci_raw))
            if ci:
                reservation.check_in = ci
                reservation.start_date = ci
                update_fields.extend(['check_in', 'start_date'])
        if co_raw := request.data.get('check_out'):
            co = parse_date(str(co_raw))
            if co:
                reservation.check_out = co
                reservation.end_date = co
                update_fields.extend(['check_out', 'end_date'])
        if 'total_price' in request.data and request.data.get('total_price') not in (None, ''):
            from decimal import Decimal, InvalidOperation
            try:
                reservation.total_price = Decimal(str(request.data.get('total_price')))
                update_fields.append('total_price')
            except InvalidOperation:
                return Response({'error': 'Montant total invalide.'}, status=400)
        if 'note' in request.data:
            reservation.note = (request.data.get('note') or '').strip()
            update_fields.append('note')
        if isinstance(request.data.get('selected_supplements'), list):
            supp_ids = [int(x) for x in request.data.get('selected_supplements') if str(x).isdigit()]
            reservation.selected_supplements.set(Supplement.objects.filter(id__in=supp_ids))

        reservation.reservation_details_json = details
        reservation.save(update_fields=list(dict.fromkeys(update_fields)))

        if wf_status and wf_status != 'PAID':
            try:
                from .models import Invoice
                inv_existing = Invoice.objects.filter(reservation=reservation).first()
                if inv_existing and inv_existing.status == 'PAID':
                    inv_existing.status = 'UNPAID'
                    inv_existing.save(update_fields=['status'])
            except Exception:
                pass

        if isinstance(custom_invoice, dict) or wf_status in ('ACCEPTED', 'PAID'):
            try:
                from .models import Invoice
                from .bill_generator import generate_invoice_pdf
                total_amt = custom_invoice.get('total') if isinstance(custom_invoice, dict) else None
                inv, _ = Invoice.objects.get_or_create(
                    reservation=reservation,
                    defaults={'total_amount': total_amt if total_amt is not None else (reservation.total_price or 0), 'status': 'PAID' if wf_status == 'PAID' else 'UNPAID'}
                )
                if total_amt is not None:
                    inv.total_amount = total_amt
                if wf_status == 'PAID':
                    inv.status = 'PAID'
                inv.save()
                generate_invoice_pdf(inv, send_email=False)
            except Exception:
                pass

        return Response(ReservationSerializer(reservation, context={'request': request}).data)

    @action(detail=True, methods=['post'], url_path='cancel',
            permission_classes=[permissions.IsAuthenticated])
    def cancel(self, request, pk=None):
        reservation = self._get_unscoped_reservation(pk)
        try:
            updated = cancel_reservation(reservation.id, request.user)
            return Response(
                ReservationSerializer(updated, context={'request': request}).data
            )
        except Exception as exc:
            return Response({'error': str(exc)}, status=400)

    @action(detail=True, methods=['get'], url_path='bill',
            permission_classes=[permissions.IsAuthenticated])
    def download_bill(self, request, pk=None):
        reservation = self._get_unscoped_reservation(pk)
        user = request.user
        if reservation.user != user and reservation.room_category.estate.owner != user and not user.is_staff and user.user_type != 'admin':
            return Response({'error': 'Non autorisé.'}, status=403)
        try:
            inv = reservation.invoice
            if inv and inv.pdf_file:
                url = file_url(inv.pdf_file, request)
                return Response({'bill_url': url, 'invoice_id': inv.invoice_id})
        except Exception:
            pass
        return Response({'bill_url': None, 'message': 'Facture non encore générée.'}, status=202)



class InvoiceViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class   = InvoiceSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        ctx['request'] = self.request
        return ctx

    def get_queryset(self):
        user = self.request.user
        qs = Invoice.objects.all().select_related('reservation__room_category__estate', 'reservation__user')
        if not is_admin(user):
            qs = qs.filter(Q(reservation__user=user) | Q(reservation__room_category__estate__owner=user))
        if number := self.request.query_params.get('invoice_id'):
            qs = qs.filter(invoice_id=number)
        return qs

    @action(detail=False, methods=['get'], url_path='verify',
            permission_classes=[permissions.AllowAny],
            throttle_classes=[VerifyInvoiceThrottle])
    def verify(self, request):
        """Public authenticity check for the QR code printed on an invoice."""
        number = (request.query_params.get('invoice_id') or '').strip()
        invoice = Invoice.objects.select_related(
            'reservation__room_category__estate', 'reservation__user'
        ).filter(invoice_id=number).first()
        if not invoice:
            return Response({'valid': False}, status=404)
        tenant = invoice.reservation.user
        initials = ' '.join(f'{p[0].upper()}.' for p in tenant.get_full_name().split())
        return Response({
            'valid': True,
            'invoice_id': invoice.invoice_id,
            'estate_name': invoice.reservation.room_category.estate.name,
            'client_name': initials or '—',
            'total_amount': invoice.total_amount,
            'status': invoice.status,
            'created_at': invoice.created_at.isoformat(),
        })


class EquipmentViewSet(viewsets.ModelViewSet):
    queryset           = Equipment.objects.all().order_by('part_name')
    serializer_class   = EquipmentSerializer

    def get_permissions(self):
        # A shared catalogue: owners may add to it, only admins may change it.
        if self.action in ('list', 'retrieve'):
            return [permissions.AllowAny()]
        if self.action == 'create':
            return [IsVerifiedOwner()]
        return [IsEyangAdmin()]

    def create(self, request, *args, **kwargs):
        name = request.data.get('part_name')
        if name:
            existing = Equipment.objects.filter(part_name__iexact=name).first()
            if existing:
                serializer = self.get_serializer(existing)
                return Response(serializer.data, status=status.HTTP_200_OK)
        return super().create(request, *args, **kwargs)

    def perform_create(self, serializer):
        serializer.save()


class SupplementViewSet(viewsets.ModelViewSet):
    queryset           = Supplement.objects.all().select_related('estate')
    serializer_class   = SupplementSerializer
    permission_classes = [ManagesEstateOrReadOnly]

    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        ctx['request'] = self.request
        return ctx

    def get_queryset(self):
        qs = Supplement.objects.all().select_related('estate')
        eid = self.request.query_params.get('estate')
        if eid:
            qs = qs.filter(estate_id=eid)
        return qs

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user)


class RoomEquipmentViewSet(viewsets.ModelViewSet):
    queryset           = RoomEquipment.objects.all().select_related('room_category', 'equipment')
    serializer_class   = RoomEquipmentWriteSerializer
    permission_classes = [ManagesEstateOrReadOnly]


class CharacteristicViewSet(viewsets.ModelViewSet):
    queryset           = Characteristic.objects.all().order_by('name')
    serializer_class   = CharacteristicSerializer

    def get_permissions(self):
        if self.action in ('list', 'retrieve'):
            return [permissions.AllowAny()]
        if self.action == 'create':
            return [IsVerifiedOwner()]
        return [IsEyangAdmin()]

    def create(self, request, *args, **kwargs):
        name = request.data.get('name')
        if name:
            existing = Characteristic.objects.filter(name__iexact=name).first()
            if existing:
                serializer = self.get_serializer(existing)
                return Response(serializer.data, status=status.HTTP_200_OK)
        return super().create(request, *args, **kwargs)


# Payment APIs

@api_view(['POST'])
@permission_classes([permissions.AllowAny])
def cinetpay_notify_view(request):
    transaction_id = (
        request.data.get('cpm_trans_id')
        or request.data.get('transaction_id')
        or request.POST.get('cpm_trans_id')
    )
    if not transaction_id:
        return Response({'error': 'transaction_id manquant.'}, status=400)
    try:
        payment = Payment.objects.get(transaction_id=transaction_id)
    except Payment.DoesNotExist:
        return Response({'error': 'Paiement introuvable.'}, status=404)
    if payment.status == 'success':
        return Response({'status': 'already_processed'}, status=200)
    try:
        verify_data = verify_payment(transaction_id)
    except Exception as e:
        return Response({'error': 'Erreur de vérification.'}, status=502)
    payment.raw_notify = verify_data
    cinetpay_status = verify_data.get('data', {}).get('status', '')
    payment.cinetpay_id    = verify_data.get('data', {}).get('operator_id', '')
    payment.payment_method = verify_data.get('data', {}).get('payment_method', '')
    if cinetpay_status == 'ACCEPTED':
        payment.status = 'success'
        payment.save()
        order = payment.order
        if order and order.status == 'pending_payment':
            order.status = 'pending'
            order.save(update_fields=['status'])
            from .notifications_utils import notify_user
            try:
                notify_user(
                    user=order.estate.owner,
                    n_type='new_booking',
                    title_key='notification.new_booking_title',
                    body_key='notification.new_booking_body',
                    body_params={'estate': order.estate.name, 'client': order.name},
                    link='/dashboard',
                )
            except: pass
    else:
        payment.status = 'failed'
        payment.save()
        order = payment.order
        if order and order.status == 'pending_payment':
            order.status = 'payment_failed'
            order.save(update_fields=['status'])
    return Response({'status': 'ok'}, status=200)


@api_view(['GET'])
@permission_classes([permissions.IsAuthenticated])
def payment_status_view(request, transaction_id):
    try:
        payment = Payment.objects.get(transaction_id=transaction_id, user=request.user)
    except Payment.DoesNotExist:
        return Response({'error': 'Paiement introuvable.'}, status=404)
    return Response({
        'transaction_id': payment.transaction_id,
        'status':         payment.status,
        'amount':         payment.amount,
        'order_id':       payment.order_id,
        'order_status':   payment.order.status if payment.order else None,
        'payment_method': payment.payment_method,
        'created_at':     payment.created_at.isoformat(),
    })


# ══════════════════════════════════════════════════════════════════════════════
# ADMIN — MONITORING, LOGS, MOTS BANNIS
# ══════════════════════════════════════════════════════════════════════════════

@api_view(['GET'])
@permission_classes([IsEyangAdmin])
def admin_monitoring_view(request):
    """
    État en temps réel du système :
    - Base de données (nombre d'erreurs récentes)
    - Utilisateurs en ligne
    - Erreurs des dernières 24h
    - WebSocket (via présence)
    """
    from django.db import connection
    from datetime import timedelta

    now = timezone.now()
    last_24h = now - timedelta(hours=24)
    last_1h  = now - timedelta(hours=1)

    # DB health check
    db_ok = True
    try:
        with connection.cursor() as cursor:
            cursor.execute('SELECT 1')
    except Exception:
        db_ok = False

    # System logs stats
    errors_24h = SystemLog.objects.filter(created_at__gte=last_24h, level='ERROR').count()
    errors_1h  = SystemLog.objects.filter(created_at__gte=last_1h,  level='ERROR').count()
    warnings_24h = SystemLog.objects.filter(created_at__gte=last_24h, level='WARNING').count()

    # Online users (WebSocket + active VisitorSessions in last 15 min)
    try:
        from .consumers import ONLINE_USERS
        ws_online = len(ONLINE_USERS)
    except Exception:
        ws_online = 0

    try:
        from .models import VisitorSession
        session_online = VisitorSession.objects.filter(last_seen__gte=now - timedelta(minutes=15)).count()
    except Exception:
        session_online = 0

    online_count = max(ws_online, session_online)

    # Recent system logs
    recent_logs = SystemLog.objects.order_by('-created_at')[:20]
    logs_data = [
        {
            'id': l.id,
            'level': l.level,
            'category': l.category,
            'message': l.message[:200],
            'created_at': l.created_at.isoformat(),
        }
        for l in recent_logs
    ]

    # Recent audit logs (always populated on platform actions)
    recent_audit = AuditLog.objects.select_related('user').order_by('-created_at')[:12]
    audit_data = [
        {
            'id': a.id,
            'action': a.action,
            'result': a.result,
            'details': a.details,
            'user_name': (a.user.get_full_name() or a.user.username) if a.user else 'Système',
            'created_at': a.created_at.isoformat(),
        }
        for a in recent_audit
    ]

    return Response({
        'db': {'status': 'ok' if db_ok else 'error'},
        'online_users': online_count,
        'errors': {'last_24h': errors_24h, 'last_1h': errors_1h},
        'warnings_24h': warnings_24h,
        'recent_logs': logs_data,
        'recent_audit_logs': audit_data,
    })


@api_view(['GET'])
@permission_classes([IsEyangAdmin])
def admin_system_logs_view(request):
    """Liste paginée des logs système (erreurs, warnings, infos)."""
    level    = request.query_params.get('level', '')       # ERROR, WARNING, INFO…
    category = request.query_params.get('category', '')    # server, websocket, email…
    limit    = _int_param(request, 'limit', 50, 500)

    qs = SystemLog.objects.order_by('-created_at')
    if level:
        qs = qs.filter(level=level.upper())
    if category:
        qs = qs.filter(category__icontains=category)
    qs = qs[:limit]

    data = [
        {
            'id': l.id, 'level': l.level, 'category': l.category,
            'message': l.message, 'traceback': l.traceback,
            'created_at': l.created_at.isoformat(),
        }
        for l in qs
    ]
    return Response(data)


@api_view(['GET'])
@permission_classes([IsEyangAdmin])
def admin_audit_logs_view(request):
    """Liste paginée des logs d'audit (connexions, actions utilisateurs)."""
    action_filter = request.query_params.get('action', '')
    result_filter = request.query_params.get('result', '')  # SUCCESS ou FAILURE
    limit         = _int_param(request, 'limit', 50, 500)

    qs = AuditLog.objects.select_related('user').order_by('-created_at')
    if action_filter:
        qs = qs.filter(action__icontains=action_filter)
    if result_filter:
        qs = qs.filter(result=result_filter.upper())
    qs = qs[:limit]

    data = [
        {
            'id': l.id,
            'user': l.user.username if l.user else 'anonyme',
            'user_email': l.user.email if l.user else None,
            'action': l.action, 'result': l.result,
            'ip_address': l.ip_address, 'details': l.details,
            'created_at': l.created_at.isoformat(),
        }
        for l in qs
    ]
    return Response(data)


@api_view(['GET', 'POST', 'DELETE'])
@permission_classes([IsEyangAdmin])
def admin_banned_words_view(request):
    """CRUD pour les mots bannis."""
    if request.method == 'GET':
        words = BannedWord.objects.order_by('word')
        return Response([
            {'id': w.id, 'word': w.word, 'created_at': w.created_at.isoformat()}
            for w in words
        ])

    if request.method == 'POST':
        word = (request.data.get('word') or '').strip().lower()
        if not word:
            return Response({'error': 'Le mot est requis.'}, status=400)
        obj, created = BannedWord.objects.get_or_create(word=word)
        return Response(
            {'id': obj.id, 'word': obj.word, 'created': created},
            status=201 if created else 200,
        )

    if request.method == 'DELETE':
        wid = request.query_params.get('id')
        try:
            BannedWord.objects.get(pk=wid).delete()
            return Response({'deleted': True})
        except BannedWord.DoesNotExist:
            return Response({'error': 'Mot introuvable.'}, status=404)


@api_view(['GET'])
@permission_classes([permissions.AllowAny])
def recommendations_view(request):
    """
    Recommend available estates/rooms based on a target estate (when full)
    and/or the customer's learned ActivityEvent habit profile.
    """
    from .recommendations import (
        extract_user_habit_profile,
        parse_preferences_from_text,
        score_and_recommend_estates,
    )

    estate_id = request.query_params.get('estate_id')
    room_cat_id = request.query_params.get('room_category_id')
    query_text = (request.query_params.get('q') or '').strip()
    session_key = request.query_params.get('session_key') or request.headers.get('X-Session-Key')
    try:
        limit = max(1, min(6, int(request.query_params.get('limit', 3))))
    except (TypeError, ValueError):
        limit = 3

    target_estate = Estate.objects.filter(pk=estate_id).first() if estate_id else None
    target_rc = RoomCategory.objects.filter(pk=room_cat_id).first() if room_cat_id else None
    habit = extract_user_habit_profile(user=request.user, session_key=session_key)
    explicit_prefs = parse_preferences_from_text(query_text) if query_text else None

    recs = score_and_recommend_estates(
        target_estate=target_estate,
        target_room_category=target_rc,
        exclude_estate_id=target_estate.id if target_estate else None,
        habit_profile=habit,
        explicit_prefs=explicit_prefs,
        limit=limit,
        request=request,
    )
    return Response({
        'recommendations': recs,
        'learned_preferences': {
            'locations': habit.get('preferred_locations', []),
            'avg_budget': habit.get('avg_budget'),
            'amenities': habit.get('preferred_amenities', []),
            'room_types': habit.get('preferred_room_types', []),
        },
    })


@api_view(['POST'])
@permission_classes([permissions.AllowAny])
def chatbot_view(request):
    """
    Gemini-powered assistant that learns from customer activity, answers
    platform/reservation questions, and recommends matching estates/rooms.
    """
    from .recommendations import ask_gemini_assistant

    message = (request.data.get('message') or '').strip()
    if not message:
        return Response({'error': 'Le message est requis.'}, status=400)

    session_key = request.data.get('session_key') or request.headers.get('X-Session-Key')
    previous_interaction_id = request.data.get('previous_interaction_id') or None
    history = request.data.get('history') or None

    result = ask_gemini_assistant(
        message=message,
        user=request.user,
        session_key=session_key,
        previous_interaction_id=previous_interaction_id,
        history=history,
        request=request,
    )
    return Response(result)


# ── Platform Site Settings (JSON-persisted, app-wide) ────────────────────────
DEFAULT_SITE_SETTINGS = {
    'siteName': 'Eyang Estate',
    'siteEmail': 'eyangestate@gmail.com',
    'sitePhone': '+237 692 570 294',
    'siteAddress': 'Yaoundé, Cameroun',
    'description': 'Plateforme de logements pour étudiants près du campus.',
    'language': 'fr',
    'defaultTheme': 'light',
    'emailOnOrder': True,
    'emailOnReview': True,
    'emailOnContact': True,
    'maintenanceMode': False,
    'maintenanceMessage': 'La plateforme est momentanément en maintenance. Merci de réessayer dans quelques instants.',
}


def _settings_file_path():
    from pathlib import Path
    from django.conf import settings as django_settings
    base = Path(getattr(django_settings, 'MEDIA_ROOT', '.') or '.')
    base.mkdir(parents=True, exist_ok=True)
    return base / 'site_settings.json'


def _read_site_settings():
    import json
    data = dict(DEFAULT_SITE_SETTINGS)
    try:
        p = _settings_file_path()
        if p.exists():
            loaded = json.loads(p.read_text(encoding='utf-8'))
            if isinstance(loaded, dict):
                data.update({k: loaded[k] for k in DEFAULT_SITE_SETTINGS if k in loaded})
    except Exception:
        pass
    return data


@api_view(['GET'])
@permission_classes([permissions.AllowAny])
def site_settings_view(request):
    return Response(_read_site_settings())


@api_view(['GET', 'PATCH'])
@permission_classes([IsEyangAdmin])
def admin_site_settings_view(request):
    import json
    current = _read_site_settings()
    if request.method == 'PATCH' and isinstance(request.data, dict):
        for k in DEFAULT_SITE_SETTINGS:
            if k in request.data:
                current[k] = request.data[k]
        if current.get('language') not in ('fr', 'en'):
            current['language'] = 'fr'
        if current.get('defaultTheme') not in ('light', 'dark'):
            current['defaultTheme'] = 'light'
        try:
            _settings_file_path().write_text(
                json.dumps(current, ensure_ascii=False, indent=2),
                encoding='utf-8',
            )
        except Exception as exc:
            return Response({'error': str(exc)}, status=500)
    return Response(current)


