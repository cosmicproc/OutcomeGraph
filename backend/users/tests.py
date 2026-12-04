from datetime import timedelta
from unittest.mock import patch

from django.core import mail
from django.core.cache import cache
from django.test import TestCase, override_settings
from django.utils import timezone
from .models import User
from rest_framework.test import APIClient
from rest_framework import status
from rest_framework.authtoken.models import Token


class UserModelTest(TestCase):
    def test_create_user(self):
        user = User.objects.create_user(
            username="testuser", email="test@example.com", password="StrongPassword123!"
        )
        self.assertEqual(user.username, "testuser")
        self.assertEqual(user.email, "test@example.com")
        self.assertTrue(user.check_password("StrongPassword123!"))
        self.assertFalse(user.is_staff)
        self.assertFalse(user.is_superuser)

    def test_create_superuser(self):
        superuser = User.objects.create_superuser(
            username="superuser",
            email="superuser@example.com",
            password="StrongSuperPassword123!",
        )
        self.assertEqual(superuser.username, "superuser")
        self.assertEqual(superuser.email, "superuser@example.com")
        self.assertTrue(superuser.check_password("StrongSuperPassword123!"))
        self.assertTrue(superuser.is_staff)
        self.assertTrue(superuser.is_superuser)


class UserViewsTest(TestCase):
    def setUp(self):
        self.client = APIClient()
        # create a department head so view actions requiring elevated permissions succeed
        self.user = User.objects.create_user(
            username="testuser",
            email="test@example.com",
            password="StrongPassword123!",
            role="department_head",
        )
        self.token = Token.objects.create(user=self.user)
        self.client.credentials(HTTP_AUTHORIZATION="Token " + self.token.key)

    def test_login(self):
        self.client.logout()
        data = {"username": "testuser", "password": "StrongPassword123!"}
        response = self.client.post("/api/users/login/", data, format="json")
        self.assertEqual(response.status_code, status.HTTP_200_OK)

    def test_logout(self):
        response = self.client.post("/api/users/logout/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)

    def test_get_current_user(self):
        response = self.client.get("/api/users/me/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)

    def test_create_lecturer(self):
        data = {
            "username": "newlecturer",
            "email": "lecturer@example.com",
            "name": "New Lecturer",
            "university": "Test University",
            "department": "Test Department",
        }
        response = self.client.post("/api/users/create_lecturer/", data, format="json")
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)

    def test_create_user(self):
        data = {
            "username": "newuser",
            "email": "new@example.com",
            "password": "StrongNewPassword123!",
        }
        response = self.client.post("/api/users/create/", data, format="json")
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)

    def test_get_user(self):
        response = self.client.get(f"/api/users/{self.user.id}/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)

    def test_update_user(self):
        data = {
            "first_name": "Updated",
            "last_name": "User",
            "email": "updated@example.com",
            "university": "Updated University",
            "department": "Updated Department",
        }
        response = self.client.put(
            f"/api/users/{self.user.id}/update/", data, format="json"
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)


class UserPermissionTests(TestCase):
    """Role changes and profile access are restricted."""

    def setUp(self):
        self.head = User.objects.create_user(
            username="head",
            email="head@example.com",
            password="StrongPassword123!",
            role="department_head",
        )
        self.lecturer = User.objects.create_user(
            username="lecturer",
            email="lecturer@example.com",
            password="StrongPassword123!",
            role="lecturer",
        )
        self.other = User.objects.create_user(
            username="other",
            email="other@example.com",
            password="StrongPassword123!",
            role="lecturer",
        )
        self.client = APIClient()

    def _update(self, actor, target, data):
        self.client.force_authenticate(user=actor)
        return self.client.put(f"/api/users/{target.id}/update/", data, format="json")

    def test_lecturer_cannot_promote_themselves(self):
        response = self._update(
            self.lecturer, self.lecturer, {"role": "department_head"}
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.lecturer.refresh_from_db()
        self.assertEqual(self.lecturer.role, "lecturer")

    def test_lecturer_cannot_grant_themselves_staff_or_reactivate(self):
        self._update(
            self.lecturer, self.lecturer, {"is_staff": True, "is_active": False}
        )
        self.lecturer.refresh_from_db()
        self.assertFalse(self.lecturer.is_staff)
        self.assertTrue(self.lecturer.is_active)

    def test_lecturer_can_edit_own_profile_fields(self):
        response = self._update(self.lecturer, self.lecturer, {"first_name": "Ada"})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.lecturer.refresh_from_db()
        self.assertEqual(self.lecturer.first_name, "Ada")

    def test_lecturer_cannot_edit_another_user(self):
        response = self._update(self.lecturer, self.other, {"first_name": "Eve"})
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_head_can_change_a_role_but_never_staff_flags(self):
        response = self._update(
            self.head, self.lecturer, {"role": "department_head", "is_staff": True}
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.lecturer.refresh_from_db()
        self.assertEqual(self.lecturer.role, "department_head")
        self.assertFalse(self.lecturer.is_staff)

    def test_head_cannot_create_staff_users_through_the_api(self):
        self.client.force_authenticate(user=self.head)
        response = self.client.post(
            "/api/users/create/",
            {
                "username": "newuser",
                "email": "new@example.com",
                "password": "StrongNewPassword123!",
                "is_staff": True,
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertFalse(User.objects.get(username="newuser").is_staff)

    def test_lecturer_cannot_read_another_users_profile(self):
        self.client.force_authenticate(user=self.lecturer)
        response = self.client.get(f"/api/users/{self.other.id}/")
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_user_can_read_own_profile_and_head_can_read_any(self):
        self.client.force_authenticate(user=self.lecturer)
        own = self.client.get(f"/api/users/{self.lecturer.id}/")
        self.assertEqual(own.status_code, status.HTTP_200_OK)
        self.client.force_authenticate(user=self.head)
        anyone = self.client.get(f"/api/users/{self.other.id}/")
        self.assertEqual(anyone.status_code, status.HTTP_200_OK)


@override_settings(
    FRONTEND_URL="https://app.example.org",
    EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
    DEFAULT_FROM_EMAIL="noreply@example.org",
)
class PasswordResetTests(TestCase):
    def setUp(self):
        cache.clear()
        self.user = User.objects.create_user(
            username="resetme",
            email="resetme@example.com",
            password="OldPassword123!",
        )
        self.client = APIClient()

    def _request_reset(self, email, **extra):
        return self.client.post(
            "/api/users/request-password-reset/",
            {"email": email},
            format="json",
            **extra,
        )

    def _emailed_token(self):
        body = mail.outbox[-1].body
        return body.split("token=")[1].split()[0]

    def test_reset_link_uses_configured_frontend_url_not_origin_header(self):
        self._request_reset("resetme@example.com", HTTP_ORIGIN="https://evil.example")

        body = mail.outbox[0].body
        self.assertIn("https://app.example.org/reset-password?token=", body)
        self.assertNotIn("evil.example", body)

    def test_known_and_unknown_emails_get_identical_responses(self):
        known = self._request_reset("resetme@example.com")
        unknown = self._request_reset("nobody@example.com")

        self.assertEqual(known.status_code, unknown.status_code)
        self.assertEqual(known.json(), unknown.json())
        self.assertEqual(len(mail.outbox), 1)

    def test_token_is_stored_hashed_and_is_single_use(self):
        self._request_reset("resetme@example.com")
        token = self._emailed_token()
        self.user.refresh_from_db()
        self.assertNotEqual(self.user.reset_token, token)

        first = self.client.post(
            "/api/users/reset-password/",
            {"token": token, "password": "BrandNewPassword456!"},
            format="json",
        )
        second = self.client.post(
            "/api/users/reset-password/",
            {"token": token, "password": "AnotherPassword789!"},
            format="json",
        )

        self.assertEqual(first.status_code, status.HTTP_200_OK)
        self.assertEqual(second.status_code, status.HTTP_400_BAD_REQUEST)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password("BrandNewPassword456!"))

    def test_expired_token_is_rejected(self):
        self._request_reset("resetme@example.com")
        token = self._emailed_token()
        User.objects.filter(pk=self.user.pk).update(
            reset_token_expiry=timezone.now() - timedelta(minutes=1)
        )

        response = self.client.post(
            "/api/users/reset-password/",
            {"token": token, "password": "BrandNewPassword456!"},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_mail_failure_does_not_leak_details_or_reveal_the_account(self):
        with (
            patch("users.views.send_mail", side_effect=RuntimeError("smtp secret")),
            self.assertLogs("users.views", level="ERROR"),
        ):
            response = self._request_reset("resetme@example.com")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertNotIn("smtp secret", response.content.decode())
        self.assertEqual(
            response.json(), self._request_reset("nobody@example.com").json()
        )


@override_settings(LOGIN_THROTTLE_RATE="3/min")
class LoginThrottleTests(TestCase):
    def setUp(self):
        cache.clear()
        User.objects.create_user(
            username="victim", email="victim@example.com", password="RightPassword123!"
        )

    def test_repeated_failed_logins_are_throttled(self):
        client = APIClient()
        codes = [
            client.post(
                "/api/users/login/",
                {"username": "victim", "password": "wrong"},
                format="json",
            ).status_code
            for _ in range(5)
        ]

        self.assertEqual(codes[:3], [status.HTTP_401_UNAUTHORIZED] * 3)
        self.assertEqual(codes[3:], [status.HTTP_429_TOO_MANY_REQUESTS] * 2)
