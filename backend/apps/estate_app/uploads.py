"""Validation for user-supplied image uploads."""
from django import forms
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework.exceptions import ValidationError

MAX_IMAGE_BYTES = 10 * 1024 * 1024
MAX_FILES_PER_REQUEST = 20
ALLOWED_EXTENSIONS = ('.jpg', '.jpeg', '.png', '.webp', '.gif')


def validate_images(files):
    if len(files) > MAX_FILES_PER_REQUEST:
        raise ValidationError({'error': f'Maximum {MAX_FILES_PER_REQUEST} images par envoi.'})
    field = forms.ImageField()
    for f in files:
        if f.size > MAX_IMAGE_BYTES:
            raise ValidationError({'error': f'{f.name} : image trop volumineuse (max 10 Mo).'})
        if not f.name.lower().endswith(ALLOWED_EXTENSIONS):
            raise ValidationError({'error': f'{f.name} : format non autorisé.'})
        try:
            field.clean(f)
        except DjangoValidationError:
            raise ValidationError({'error': f"{f.name} : ce fichier n'est pas une image valide."})
        f.seek(0)
