# apps/estate_app/tests/test_recommendations_chatbot.py
from django.test import TestCase
from rest_framework.test import APIClient
from django.contrib.auth import get_user_model
from apps.estate_app.models import Estate, RoomCategory, Room

User = get_user_model()


class RecommendationAndChatbotTests(TestCase):
    def setUp(self):
        self.api = APIClient()
        self.owner = User.objects.create_user(
            username='owner_rec',
            email='owner_rec@test.com',
            password='Password123!',
            user_type='owner',
        )
        self.estate_match = Estate.objects.create(
            name='Cité Campus Étoile',
            owner=self.owner,
            location='Eyang',
            distance=200,
            rating='4.6',
            generator_available=True,
            wifi=True,
            status='published',
            is_verified=True,
        )
        self.rc_match = RoomCategory.objects.create(
            estate=self.estate_match,
            name='Chambre Moderne',
            price=55000,
            price_per_month=55000,
            total_rooms=2,
            available_rooms=2,
        )
        Room.objects.create(category=self.rc_match, room_number='101', status='AVAILABLE')

        self.estate_far = Estate.objects.create(
            name='Cité Lointaine',
            owner=self.owner,
            location='Okola',
            distance=1500,
            rating='3.5',
            generator_available=False,
            status='published',
            is_verified=True,
        )
        self.rc_far = RoomCategory.objects.create(
            estate=self.estate_far,
            name='Studio',
            price=95000,
            price_per_month=95000,
            total_rooms=1,
            available_rooms=1,
        )

    def test_recommendations_endpoint_with_natural_query(self):
        res = self.api.get(
            '/api/recommendations/',
            {'q': '60,000 per month maximum and 3 min from school university with a generator'},
        )
        self.assertEqual(res.status_code, 200)
        recs = res.data.get('recommendations', [])
        self.assertGreaterEqual(len(recs), 1)
        self.assertEqual(recs[0]['id'], self.estate_match.id)

    def test_chatbot_endpoint_returns_reply_and_recommendations(self):
        res = self.api.post(
            '/api/chatbot/',
            {'message': 'Que me recommandes-tu ?'},
            format='json',
        )
        self.assertEqual(res.status_code, 200)
        self.assertTrue(bool(res.data.get('reply')))
        self.assertIsInstance(res.data.get('recommendations'), list)
