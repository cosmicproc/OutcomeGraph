"""Root URL configuration."""

from django.conf import settings
from django.contrib import admin
from django.urls import include, path

urlpatterns = [
    # The frontend logs in through /api/auth/ and manages users through /api/users/.
    path("api/auth/", include("users.urls")),
    path("api/users/", include("users.urls")),
    path("api/programs/", include("programs.urls")),
    path("api/outcomegraph/", include("outcomegraph.urls")),
    path("api/outcomes/", include("outcomes.urls")),
]

if settings.ENABLE_ADMIN:
    urlpatterns.insert(0, path("admin/", admin.site.urls))
