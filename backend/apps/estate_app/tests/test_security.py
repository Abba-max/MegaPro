"""Regression tests for access control and the behaviour fixed after the audit."""
import datetime
from unittest.mock import patch

from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from rest_framework.test import APITestCase

from apps.estate_app.models import (
    ContactRequest, Conversation, Estate, Message, QuickOrder, Reservation,
    Review, RoomCategory, User,
)
from apps.estate_app.throttles import PublicFormThrottle
from apps.estate_app.utils import _run_task


class Base(APITestCase):
    def setUp(self):
        cache.clear()
        self.admin = self.user('admin', user_type='admin', is_staff=True)
        self.owner = self.user('owner', user_type='owner', is_verified=True, contact='699000000')
        self.student = self.user('student')
        self.stranger = self.user('stranger')
        self.estate = Estate.objects.create(name='Cite A', owner=self.owner, is_verified=True)
        self.room = RoomCategory.objects.create(
            estate=self.estate, name='Studio', total_rooms=10, available_rooms=10, price=25000)

    def user(self, name, **extra):
        return User.objects.create_user(
            username=name, email=f'{name}@example.test', password='Sup3r-secret-pw', **extra)

    def login(self, user):
        self.client.force_authenticate(user)

    def order(self, **extra):
        return QuickOrder.objects.create(
            estate=self.estate, name='A', phone='600000000', user=self.student, **extra)


class PrivilegeTests(Base):
    def test_user_cannot_promote_themself(self):
        self.login(self.student)
        r = self.client.patch('/api/auth/me/', {'role': 'Admin', 'user_type': 'admin', 'is_verified': True})
        self.assertEqual(r.status_code, 200)
        self.student.refresh_from_db()
        self.assertFalse(self.student.is_superuser or self.student.is_staff or self.student.is_verified)

    def test_user_cannot_take_another_email(self):
        self.login(self.student)
        r = self.client.patch('/api/auth/me/', {'email': 'OWNER@example.test'})
        self.assertEqual(r.status_code, 400)

    def test_email_verification_does_not_verify_identity(self):
        from django.contrib.auth.tokens import default_token_generator
        from django.utils.encoding import force_bytes
        from django.utils.http import urlsafe_base64_encode
        new = self.user('newowner', user_type='owner')
        with patch('apps.estate_app.api_views.send_welcome_email_task.delay'):
            self.client.post('/api/auth/verify/', {
                'uid': urlsafe_base64_encode(force_bytes(new.pk)),
                'token': default_token_generator.make_token(new)})
        new.refresh_from_db()
        self.assertTrue(new.email_verified)
        self.assertFalse(new.is_verified)

    def test_weak_password_rejected_at_registration(self):
        r = self.client.post('/api/auth/register/', {
            'email': 'weak@example.test', 'password': '12345678',
            'first_name': 'W', 'last_name': 'K', 'role': 'Student'})
        self.assertEqual(r.status_code, 400)

    def test_password_change_revokes_old_tokens(self):
        r = self.client.post('/api/token/', {'username': 'student', 'password': 'Sup3r-secret-pw'})
        old = r.data['access']
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {old}')
        r = self.client.post('/api/auth/change-password/', {
            'old_password': 'Sup3r-secret-pw', 'new_password': 'An0ther-long-pw'})
        new = r.data['access']
        self.assertEqual(self.client.get('/api/auth/me/').status_code, 401)
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {new}')
        self.assertEqual(self.client.get('/api/auth/me/').status_code, 200)


class PrivacyTests(Base):
    def test_public_estate_hides_owner_contact_details(self):
        owner = self.client.get('/api/estates/').data[0]['owner']
        for field in ('email', 'contact', 'address', 'id_card'):
            self.assertNotIn(field, owner)

    def test_unapproved_estate_is_not_public(self):
        hidden = Estate.objects.create(name='Pending', owner=self.owner)
        ids = [e['id'] for e in self.client.get('/api/estates/').data]
        self.assertNotIn(hidden.id, ids)
        self.assertEqual(self.client.get(f'/api/estates/{hidden.id}/').status_code, 404)
        self.login(self.owner)
        self.assertEqual(self.client.get(f'/api/estates/{hidden.id}/').status_code, 200)

    def test_orders_and_contacts_are_private(self):
        order = self.order()
        contact = ContactRequest.objects.create(
            estate=self.estate, name='C', email='c@example.test', message='hi')
        for url in ('/api/orders/', f'/api/orders/{order.id}/', '/api/contact-requests/'):
            self.assertEqual(self.client.get(url).status_code, 401, url)
        self.login(self.stranger)
        self.assertEqual(self.client.get('/api/orders/').data, [])
        self.assertEqual(self.client.get('/api/contact-requests/').data, [])
        self.assertEqual(self.client.delete(f'/api/contact-requests/{contact.id}/').status_code, 404)
        self.assertEqual(self.client.delete(f'/api/orders/{order.id}/').status_code, 404)

    def test_only_author_can_delete_review(self):
        review = Review.objects.create(estate=self.estate, user=self.student, name='S', rating=5, comment='ok')
        url = f'/api/reviews/{review.id}/'
        self.assertEqual(self.client.delete(url).status_code, 401)
        self.login(self.stranger)
        self.assertEqual(self.client.delete(url).status_code, 403)
        self.login(self.student)
        self.assertEqual(self.client.delete(url).status_code, 204)

    def test_private_media_needs_a_signature(self):
        self.assertEqual(self.client.get('/media/id_cards/card.png').status_code, 404)


class OwnershipTests(Base):
    def test_stranger_cannot_edit_rooms_or_supplements(self):
        self.login(self.stranger)
        self.assertEqual(self.client.patch(f'/api/room-categories/{self.room.id}/', {'price': 1}).status_code, 403)
        self.assertEqual(self.client.delete(f'/api/room-categories/{self.room.id}/').status_code, 403)
        r = self.client.post('/api/room-categories/', {'estate': self.estate.id, 'name': 'X', 'total_rooms': 1})
        self.assertEqual(r.status_code, 403)
        r = self.client.post('/api/supplements/', {'estate': self.estate.id, 'name': 'X', 'price': 1})
        self.assertEqual(r.status_code, 403)

    def test_owner_can_edit_own_room(self):
        self.login(self.owner)
        r = self.client.patch(f'/api/room-categories/{self.room.id}/', {'price': 30000})
        self.assertEqual(r.status_code, 200, r.data)

    def test_visitor_cannot_publish_estates(self):
        self.login(self.student)
        r = self.client.post('/api/estates/', {'name': 'Fake'})
        self.assertEqual(r.status_code, 403, r.data)

    def test_upload_rejects_non_images(self):
        self.login(self.owner)
        bad = SimpleUploadedFile('x.html', b'<script>alert(1)</script>', content_type='image/png')
        r = self.client.post(f'/api/estates/{self.estate.id}/images/', {'images': bad}, format='multipart')
        self.assertEqual(r.status_code, 400)

    def test_notifications_cannot_be_created(self):
        self.login(self.stranger)
        r = self.client.post('/api/notifications/', {'user': self.owner.id, 'type': 'info'})
        self.assertEqual(r.status_code, 405)


class BookingTests(Base):
    def reserve(self, **extra):
        data = {'room_category': self.room.id, 'check_in': '2027-01-10', 'check_out': '2027-03-10',
                'num_rooms': 1, **extra}
        return self.client.post('/api/reservations/', data, format='json')

    def test_every_room_can_be_ordered_and_no_more(self):
        data = {'estate': self.estate.id, 'room_category': self.room.id, 'name': 'A', 'phone': '600000000'}
        codes = [self.client.post('/api/orders/', data).status_code for _ in range(11)]
        self.assertEqual(codes, [201] * 10 + [400])
        self.assertFalse(QuickOrder.objects.filter(is_payment_verified=True).exists())

    def test_reservation_dates_and_count_are_validated(self):
        self.login(self.student)
        self.assertEqual(self.reserve(check_out='2027-01-09').status_code, 400)
        self.assertEqual(self.reserve(num_rooms=0).status_code, 400)
        self.assertEqual(self.reserve(num_rooms=11).status_code, 400)

    def test_reservation_cannot_be_edited_or_deleted_directly(self):
        self.login(self.student)
        pk = self.reserve().data['id']
        self.assertEqual(self.client.patch(f'/api/reservations/{pk}/', {'num_rooms': 5}).status_code, 405)
        self.assertEqual(self.client.delete(f'/api/reservations/{pk}/').status_code, 405)
        self.assertEqual(Reservation.objects.get(pk=pk).check_in, datetime.date(2027, 1, 10))

    def test_invoice_lookup_filters_by_number(self):
        self.login(self.student)
        pk = self.reserve().data['id']
        self.login(self.owner)
        with patch('apps.estate_app.bill_generator._render_pdf_bytes', return_value=b'%PDF'):
            self.assertEqual(self.client.post(f'/api/reservations/{pk}/accept/').status_code, 200)
        self.assertEqual(self.client.get('/api/invoices/?invoice_id=INV-NOPE').data, [])
        number = self.client.get('/api/invoices/').data[0]['invoice_id']
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get('/api/invoices/verify/?invoice_id=INV-NOPE').status_code, 404)
        public = self.client.get(f'/api/invoices/verify/?invoice_id={number}')
        self.assertEqual(public.status_code, 200)
        self.assertNotIn('pdf_download_url', public.data)


class WhatsAppTests(Base):
    def book(self):
        self.student.contact = '699000111'
        self.student.save(update_fields=['contact'])
        self.login(self.student)
        return BookingTests.reserve(self)

    def test_nothing_is_sent_without_credentials(self):
        with override_settings(WHATSAPP_ACCESS_TOKEN=''), patch('apps.estate_app.whatsapp.requests.post') as post:
            response = self.book()
        self.assertEqual(response.status_code, 201)
        post.assert_not_called()
        self.assertIn('api.whatsapp.com/send?phone=237652552561&text=', response.data['whatsapp_url'])

    @override_settings(WHATSAPP_ACCESS_TOKEN='t', WHATSAPP_PHONE_NUMBER_ID='1')
    def test_customer_and_customer_service_are_messaged(self):
        with patch('apps.estate_app.whatsapp.requests.post') as post:
            self.assertEqual(self.book().status_code, 201)
        self.assertEqual([c.kwargs['json']['to'] for c in post.call_args_list],
                         ['237699000111', '237652552561'])


class MessagingAndLimitTests(Base):
    def test_broadcast_carries_the_fields_the_client_needs(self):
        conv = Conversation.objects.create(client=self.student, owner=self.owner, estate=self.estate)
        layer = get_channel_layer()
        channel = async_to_sync(layer.new_channel)()
        async_to_sync(layer.group_add)(f'chat_{conv.id}', channel)
        msg = Message.objects.create(conversation=conv, sender=self.owner, text='bonjour')
        event = async_to_sync(layer.receive)(channel)
        self.assertEqual((event['id'], event['sender'], event['text']), (msg.id, self.owner.id, 'bonjour'))
        self.assertIn('created_at', event)

    def test_public_forms_are_rate_limited(self):
        data = {'name': 'N', 'email': 'n@example.test', 'message': 'hello'}
        with patch.object(PublicFormThrottle, 'THROTTLE_RATES', {'public_form': '2/hour'}):
            codes = [self.client.post('/api/contact-requests/', data).status_code for _ in range(3)]
        self.assertEqual(codes, [201, 201, 429])

    def test_task_fallback_runs_bound_tasks_when_broker_is_down(self):
        from apps.estate_app.tasks import send_welcome_email_task
        with patch.object(send_welcome_email_task, 'delay', side_effect=ConnectionError), \
             patch('apps.estate_app.tasks.send_welcome_email') as send:
            _run_task(send_welcome_email_task, self.student.id)
        send.assert_called_once()
