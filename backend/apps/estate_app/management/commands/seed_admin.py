from django.core.management.base import BaseCommand
from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from decouple import config


class Command(BaseCommand):
    help = 'Creates the first admin from ADMIN_USERNAME / ADMIN_EMAIL / ADMIN_PASSWORD.'

    def handle(self, *args, **options):
        User = get_user_model()
        username = config('ADMIN_USERNAME', default='admin')
        email = config('ADMIN_EMAIL', default='')
        password = config('ADMIN_PASSWORD', default='')

        # Never reset an existing account: this runs on every container start.
        if User.objects.filter(username=username).exists():
            self.stdout.write(f'Admin "{username}" already exists; left unchanged.')
            return
        if not password:
            self.stdout.write(self.style.WARNING('ADMIN_PASSWORD is not set; no admin created.'))
            return

        user = User(username=username, email=email, is_superuser=True, is_staff=True,
                    is_verified=True, email_verified=True, user_type='admin')
        try:
            validate_password(password, user)
        except ValidationError as e:
            self.stdout.write(self.style.ERROR('ADMIN_PASSWORD rejected: ' + ' '.join(e.messages)))
            return
        user.set_password(password)
        user.save()
        self.stdout.write(self.style.SUCCESS(f'Created admin "{username}".'))
