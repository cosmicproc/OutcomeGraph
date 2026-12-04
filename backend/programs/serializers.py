from rest_framework import serializers

from .models import Program


class ProgramSerializer(serializers.ModelSerializer):
    lecturer_name = serializers.SerializerMethodField()
    course_content_count = serializers.SerializerMethodField()
    course_outcome_count = serializers.SerializerMethodField()

    class Meta:
        model = Program
        fields = [
            "id",
            "code",
            "name",
            "lecturer",
            "lecturer_name",
            "university",
            "department",
            "filter_settings",
            "course_content_count",
            "course_outcome_count",
        ]

    def get_lecturer_name(self, obj):
        if obj.lecturer:
            first = obj.lecturer.first_name
            last = obj.lecturer.last_name
            if first and last:
                return f"{first} {last}"
            return obj.lecturer.username
        return None

    def get_course_content_count(self, obj):
        return obj.nodes.filter(layer="course_content").count()

    def get_course_outcome_count(self, obj):
        return obj.nodes.filter(layer="course_outcome").count()
