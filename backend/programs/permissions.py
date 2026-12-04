"""Course-level access rules shared by every endpoint that touches graph data.

Department heads and admins can reach every course; a lecturer only reaches the
courses assigned to them.
"""

from django.core.exceptions import ValidationError
from rest_framework import status
from rest_framework.response import Response
from users.roles import is_head

from .models import Program


def accessible_courses(user):
    if is_head(user):
        return Program.objects.all()
    return Program.objects.filter(lecturer=user)


def accessible_course_ids(user):
    """Ids of the courses the user can reach, or None when there is no restriction."""
    if is_head(user):
        return None
    return list(accessible_courses(user).values_list("id", flat=True))


def can_access_course(user, course) -> bool:
    return bool(course) and (is_head(user) or course.lecturer_id == user.id)


def get_course_or_error(user, course_id):
    """Return (course, None), or (None, error_response) when missing or forbidden."""
    try:
        course = Program.objects.filter(pk=course_id).first()
    except (ValidationError, ValueError):
        course = None
    if course is None:
        return None, Response(
            {"detail": f"Course {course_id} not found."},
            status=status.HTTP_404_NOT_FOUND,
        )
    if not can_access_course(user, course):
        return None, forbidden()
    return course, None


def forbidden(detail="You do not have access to this course."):
    return Response({"detail": detail}, status=status.HTTP_403_FORBIDDEN)
