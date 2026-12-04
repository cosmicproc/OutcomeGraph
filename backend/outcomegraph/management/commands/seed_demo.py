"""Load a synthetic demo course so a fresh install has something to explore."""

import random

from django.contrib.auth.password_validation import validate_password
from django.core.management.base import BaseCommand, CommandError
from outcomes.models import Student, StudentGrade
from programs.models import Program
from users.models import User

from outcomegraph.models import LayerChoices, Node, Relation
from outcomegraph.services import update_all_node_scores

ASSESSMENTS = ["Midterm Exam", "Final Exam", "Team Project", "Homework", "Quiz"]
LEARNING_OUTCOMES = [
    "Specify software requirements",
    "Design software architectures",
    "Implement and test software",
    "Collaborate and communicate in a team",
]
PROGRAM_OUTCOMES = [
    "Analyze complex computing problems",
    "Design and implement solutions",
    "Communicate and work in teams",
    "Apply professional ethics",
]

# (source index, target index, weight on the 1-5 scale)
ASSESSMENT_TO_LO = [
    (0, 0, 4),
    (0, 1, 3),
    (1, 0, 3),
    (1, 1, 5),
    (1, 2, 3),
    (2, 1, 4),
    (2, 2, 5),
    (2, 3, 5),
    (3, 2, 4),
    (4, 0, 2),
]
LO_TO_PO = [(0, 0, 4), (0, 1, 2), (1, 0, 3), (1, 1, 5), (2, 1, 4), (2, 2, 1), (3, 2, 5)]

# Per-assessment difficulty offset and noise, in points on a 0-100 scale.
OFFSET = [-4.0, -8.0, 9.0, 6.0, 0.0]
NOISE = [9.0, 10.0, 6.0, 8.0, 11.0]
MISSING_RATE = 0.06
COURSE_CODE = "SE301"


class Command(BaseCommand):
    help = (
        "Create a synthetic demo course with a department head, a lecturer and grades."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--password", required=True, help="Password for the demo users."
        )
        parser.add_argument("--students", type=int, default=60)
        parser.add_argument("--seed", type=int, default=42)

    def handle(self, *args, **options):
        if Program.objects.filter(code=COURSE_CODE).exists():
            raise CommandError("The demo course already exists.")

        head = self._user(
            "head", "head@example.com", "department_head", options["password"]
        )
        lecturer = self._user(
            "lecturer", "lecturer@example.com", "lecturer", options["password"]
        )

        course = Program.objects.create(
            code=COURSE_CODE,
            name="Software Engineering",
            lecturer=lecturer,
            university="Demo University",
            department="Computer Engineering",
        )
        assessments = self._nodes(ASSESSMENTS, LayerChoices.COURSE_CONTENT, course)
        outcomes = self._nodes(LEARNING_OUTCOMES, LayerChoices.COURSE_OUTCOME, course)
        program_outcomes = self._nodes(PROGRAM_OUTCOMES, LayerChoices.PROGRAM_OUTCOME)
        self._relations(assessments, outcomes, ASSESSMENT_TO_LO)
        self._relations(outcomes, program_outcomes, LO_TO_PO)

        self._grades(assessments, options["students"], options["seed"])
        update_all_node_scores()

        self.stdout.write(
            self.style.SUCCESS(
                f"Demo course {COURSE_CODE} created. Log in as '{head.username}' "
                f"or '{lecturer.username}'."
            )
        )

    def _user(self, username, email, role, password):
        user, _ = User.objects.get_or_create(
            username=username,
            defaults={"email": email, "role": role, "first_name": username.title()},
        )
        validate_password(password, user=user)
        user.set_password(password)
        user.save()
        return user

    def _nodes(self, names, layer, course=None):
        return [Node.objects.create(name=n, layer=layer, course=course) for n in names]

    def _relations(self, sources, targets, edges):
        for source, target, weight in edges:
            Relation.objects.create(
                node1=sources[source], node2=targets[target], weight=weight
            )

    def _grades(self, assessments, students, seed):
        rng = random.Random(seed)
        totals = {}
        for i in range(students):
            student_id = str(100001 + i)
            Student.objects.create(
                student_id=student_id,
                first_name="Student",
                last_name=f"{i + 1:03d}",
                email=f"student{i + 1:03d}@example.edu",
            )
            ability = rng.gauss(66.0, 13.0)
            for node, offset, noise in zip(assessments, OFFSET, NOISE):
                if rng.random() < MISSING_RATE:
                    continue
                score = ability + offset + rng.gauss(0.0, noise)
                score = round(min(100.0, max(0.0, score)), 1)
                StudentGrade.objects.create(
                    student_id=student_id, node=node, score=score
                )
                totals.setdefault(node.id, []).append(score)

        # The graph shows the class average, as after a grade upload.
        for node in assessments:
            scores = totals.get(node.id)
            if scores:
                node.score = sum(scores) / len(scores)
                node.save(update_fields=["score"])
