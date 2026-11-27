from django.core.management.base import BaseCommand
from django.contrib.auth import get_user_model
from decouple import config

class Command(BaseCommand):
    help = 'Seeds or updates the default admin user'

    def handle(self, *args, **options):
        User = get_user_model()
        
        # Get credentials from environment variables with fallbacks
        username = config('ADMIN_USERNAME', default='admin')
        email    = config('ADMIN_EMAIL',    default='admin@gmail.com')
        password = config('ADMIN_PASSWORD', default='admin')

        self.stdout.write(self.style.NOTICE(f'Using credentials: {username} / {email}'))

        user, created = User.objects.get_or_create(username=username)
        user.email = email
        user.set_password(password)
        user.is_superuser = True
        user.is_staff = True
        user.is_active = True
        user.is_verified = True
        user.user_type = 'admin'
        user.save()

        if created:
            self.stdout.write(self.style.SUCCESS(f'Successfully created admin user: {username} ({email})'))
        else:
            self.stdout.write(self.style.SUCCESS(f'Successfully updated admin user: {username} ({email})'))

