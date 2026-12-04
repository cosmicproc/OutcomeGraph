import hashlib
import logging
from datetime import timedelta

from django.conf import settings
from django.contrib.auth import authenticate
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.mail import send_mail
from django.utils import timezone
from django.utils.crypto import get_random_string
from rest_framework import status
from rest_framework.authtoken.models import Token
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import User
from .roles import is_head
from .serializers import UserSerializer
from .throttles import LoginIPThrottle, LoginUsernameThrottle

logger = logging.getLogger(__name__)

RESET_REQUEST_MESSAGE = "If the email is registered, a reset link has been sent"


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([LoginIPThrottle, LoginUsernameThrottle])
def login(request):
    username = (request.data.get("username") or "").strip()
    password = request.data.get("password")

    if not username or not password:
        return Response(
            {"error": "Please provide both username and password"},
            status=status.HTTP_400_BAD_REQUEST,
        )

    user = authenticate(username=username, password=password)

    if user:
        token, created = Token.objects.get_or_create(user=user)
        serializer = UserSerializer(user)
        return Response(
            {"token": token.key, "user": serializer.data}, status=status.HTTP_200_OK
        )

    return Response(
        {"error": "Invalid credentials"}, status=status.HTTP_401_UNAUTHORIZED
    )


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def logout(request):
    try:
        request.user.auth_token.delete()
        return Response(
            {"message": "Successfully logged out"}, status=status.HTTP_200_OK
        )
    except Exception as e:
        return Response({"error": str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def get_current_user(request):
    serializer = UserSerializer(request.user)
    return Response(serializer.data)


class CreateLecturer(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        # Check if user is department head
        if request.user.role not in ["department_head", "head"]:
            return Response(
                {"detail": "Only department heads can create lecturers"},
                status=status.HTTP_403_FORBIDDEN,
            )

        username = request.data.get("username", "").strip()
        email = request.data.get("email", "").strip()
        name = request.data.get("name", "").strip()
        first_name = request.data.get("first_name", "").strip()
        last_name = request.data.get("last_name", "").strip()

        if not name and first_name:
            name = f"{first_name} {last_name}".strip()

        university = request.data.get("university", "").strip()
        department = request.data.get("department", "").strip()
        password = request.data.get("password")

        if not username or not email or not name:
            return Response(
                {"detail": "username, email, and name are required"},
                status=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )

        if User.objects.filter(username=username).exists():
            return Response(
                {"detail": "Username already exists"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if User.objects.filter(email=email).exists():
            return Response(
                {"detail": "Email already exists"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            name_parts = name.split(" ", 1)
            user = User.objects.create_user(
                username=username,
                email=email,
                first_name=name_parts[0],
                last_name=name_parts[1] if len(name_parts) > 1 else "",
                password=password,
                role="lecturer",
                university=university,
                department=department,
            )

            serializer = UserSerializer(user)
            return Response(serializer.data, status=status.HTTP_201_CREATED)
        except ValidationError as e:
            return Response(
                {"detail": " ".join(e.messages)},
                status=status.HTTP_400_BAD_REQUEST,
            )


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def create_user(request):
    if request.user.role not in ["department_head", "head", "admin"]:
        return Response(
            {"detail": "Permission denied"},
            status=status.HTTP_403_FORBIDDEN,
        )

    serializer = UserSerializer(data=request.data, context={"request": request})
    if serializer.is_valid():
        serializer.save()
        return Response(serializer.data, status=status.HTTP_201_CREATED)
    return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


@api_view(["PUT"])
@permission_classes([IsAuthenticated])
def update_user(request, pk):
    try:
        user = User.objects.get(pk=pk)
    except User.DoesNotExist:
        return Response({"detail": "User not found"}, status=status.HTTP_404_NOT_FOUND)

    # Allow users to update themselves or heads to update anyone
    if str(request.user.id) != str(pk) and request.user.role not in [
        "department_head",
        "head",
        "admin",
    ]:
        return Response(
            {"detail": "Permission denied"}, status=status.HTTP_403_FORBIDDEN
        )

    serializer = UserSerializer(
        user, data=request.data, partial=True, context={"request": request}
    )
    if serializer.is_valid():
        serializer.save()
        return Response(serializer.data, status=status.HTTP_200_OK)

    return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def get_user(request, pk):
    try:
        user = User.objects.get(pk=pk)
    except User.DoesNotExist:
        return Response({"detail": "User not found"}, status=status.HTTP_404_NOT_FOUND)

    if str(request.user.id) != str(pk) and not is_head(request.user):
        return Response(
            {"detail": "Permission denied"}, status=status.HTTP_403_FORBIDDEN
        )

    serializer = UserSerializer(user)
    return Response(serializer.data)


@api_view(["DELETE"])
@permission_classes([IsAuthenticated])
def delete_user(request, pk):
    if request.user.role not in ["department_head", "head", "admin"]:
        return Response(
            {"detail": "Only department heads can delete users"},
            status=status.HTTP_403_FORBIDDEN,
        )

    try:
        user = User.objects.get(pk=pk)
    except User.DoesNotExist:
        return Response({"detail": "User not found"}, status=status.HTTP_404_NOT_FOUND)

    user.delete()
    return Response(status=status.HTTP_204_NO_CONTENT)


@api_view(["POST"])
@permission_classes([AllowAny])
def request_password_reset(request):
    """Email a single-use reset link. The response never reveals whether the email exists."""
    email = (request.data.get("email") or "").strip()
    if not email:
        return Response(
            {"error": "Email is required"}, status=status.HTTP_400_BAD_REQUEST
        )

    user = User.objects.filter(email__iexact=email).first()
    if user:
        token = get_random_string(64)
        user.reset_token = _hash_token(token)
        user.reset_token_expiry = timezone.now() + timedelta(hours=1)
        user.save(update_fields=["reset_token", "reset_token_expiry"])

        reset_url = f"{settings.FRONTEND_URL.rstrip('/')}/reset-password?token={token}"
        try:
            send_mail(
                subject=f"Password reset for {settings.APP_NAME}",
                message=(
                    f"Hello {user.first_name or user.username},\n\n"
                    f"Use the link below to reset your {settings.APP_NAME} password:\n"
                    f"{reset_url}\n\n"
                    "The link expires in 1 hour. If you did not request a reset, "
                    "ignore this email.\n"
                ),
                from_email=settings.DEFAULT_FROM_EMAIL,
                recipient_list=[user.email],
                fail_silently=False,
            )
        except Exception:
            logger.exception("Could not send the password reset email")

    return Response({"message": RESET_REQUEST_MESSAGE}, status=status.HTTP_200_OK)


@api_view(["POST"])
@permission_classes([AllowAny])
def reset_password(request):
    """Set a new password using a reset token from the emailed link."""
    token = request.data.get("token")
    new_password = request.data.get("password")

    if not token or not new_password:
        return Response(
            {"error": "Token and password are required"},
            status=status.HTTP_400_BAD_REQUEST,
        )

    invalid = Response(
        {"error": "Invalid or expired reset token"}, status=status.HTTP_400_BAD_REQUEST
    )
    user = User.objects.filter(reset_token=_hash_token(str(token))).first()
    if (
        not user
        or not user.reset_token_expiry
        or user.reset_token_expiry < timezone.now()
    ):
        return invalid

    try:
        validate_password(new_password, user=user)
    except ValidationError as e:
        return Response(
            {"error": " ".join(e.messages)}, status=status.HTTP_400_BAD_REQUEST
        )

    user.set_password(new_password)
    user.reset_token = None
    user.reset_token_expiry = None
    user.save()
    return Response({"message": "Password reset successful"}, status=status.HTTP_200_OK)
