from django.db import models


class Student(models.Model):
    student_id = models.CharField(max_length=64, primary_key=True)
    first_name = models.CharField(max_length=255, blank=True)
    last_name = models.CharField(max_length=255, blank=True)
    email = models.EmailField(max_length=255, blank=True)

    def __str__(self):
        return f"{self.student_id} - {self.first_name} {self.last_name}"


class StudentGrade(models.Model):
    """A student's numeric grade for one assessment node of the graph."""

    id = models.AutoField(primary_key=True)
    student_id = models.CharField(max_length=64, db_index=True)
    node = models.ForeignKey(
        "outcomegraph.Node", on_delete=models.CASCADE, related_name="grades"
    )
    score = models.FloatField()

    class Meta:
        unique_together = ("student_id", "node")

    def __str__(self):
        return f"{self.student_id} | {self.node.name} = {self.score}"
