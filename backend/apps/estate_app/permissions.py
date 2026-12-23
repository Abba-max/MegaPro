from rest_framework import permissions


def is_admin(user) -> bool:
    return bool(
        user and user.is_authenticated
        and (user.is_staff or user.is_superuser or user.user_type == 'admin')
    )


def is_verified_owner(user) -> bool:
    if is_admin(user):
        return True
    return bool(user and user.is_authenticated and user.user_type == 'owner' and user.is_verified)


def manages_estate(user, estate) -> bool:
    return bool(estate) and (is_admin(user) or estate.owner_id == user.id)


class IsVerifiedOwner(permissions.BasePermission):
    """Admins and identity-verified owners only."""
    def has_permission(self, request, view):
        return is_verified_owner(request.user)


class IsEyangAdmin(permissions.BasePermission):
    def has_permission(self, request, view):
        return is_admin(request.user)


class IsOwnerOrAdmin(permissions.BasePermission):
    """Safe methods for anyone; writes for the object's owner or an admin."""
    def has_permission(self, request, view):
        if request.method in permissions.SAFE_METHODS:
            return True
        return bool(request.user and request.user.is_authenticated)

    def has_object_permission(self, request, view, obj):
        if request.method in permissions.SAFE_METHODS:
            return True
        return is_admin(request.user) or obj.owner == request.user


class ManagesEstateOrReadOnly(permissions.BasePermission):
    """
    For objects that hang off an estate (rooms, supplements, equipment).
    Anyone may read; only that estate's owner or an admin may write.
    """
    def has_permission(self, request, view):
        if request.method in permissions.SAFE_METHODS:
            return True
        return bool(request.user and request.user.is_authenticated)

    def has_object_permission(self, request, view, obj):
        if request.method in permissions.SAFE_METHODS:
            return True
        return manages_estate(request.user, estate_of(obj))


def estate_of(obj):
    if hasattr(obj, 'estate'):
        return obj.estate
    if hasattr(obj, 'room_category'):
        return obj.room_category.estate
    return obj
