import uuid

from django.db import models
from users.models import User


class Program(models.Model):
    id = models.UUIDField(
        default=uuid.uuid4, unique=True, primary_key=True, editable=False
    )
    code = models.CharField(max_length=10, null=True, blank=True)
    name = models.CharField(max_length=100, null=False)
    lecturer = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True)
    university = models.CharField(max_length=200)
    department = models.CharField(max_length=100)
    filter_settings = models.JSONField(default=dict, blank=True, null=True)

    def __str__(self):
        return self.name
