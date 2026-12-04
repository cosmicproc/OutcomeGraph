import io
import json

import pandas as pd
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from outcomegraph.models import LayerChoices, Node
from programs.models import Program
from users.models import User

from .models import StudentGrade


class FileUploadTest(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            username="testuser3",
            email="test3@example.com",
            password="StrongPassword123!",
        )
        self.client.force_authenticate(user=self.user)

    def test_upload_file(self):
        # Create a sample DataFrame
        data = {
            "student_id": [1, 2],
            "Midterm": [85, 90],
            "Final": [88, 92],
            "Assignment 1": [78, 85],
        }
        df = pd.DataFrame(data)

        # Create an in-memory Excel file
        excel_buffer = io.BytesIO()
        df.to_excel(excel_buffer, index=False)
        excel_buffer.seek(0)

        # Create a SimpleUploadedFile
        excel_file = SimpleUploadedFile(
            "grades.xlsx",
            excel_buffer.read(),
            content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )

        # URL of the upload endpoint
        url = "/api/outcomes/upload/"

        # Send the request
        response = self.client.post(url, {"file": excel_file}, format="multipart")

        # Assert the response
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        response_json = response.json()
        self.assertIn("individual_results", response_json)
        self.assertIn("average_result", response_json)


class UploadGradesFixesTest(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            username="testuser4",
            email="test4@example.com",
            password="StrongPassword123!",
        )
        self.client.force_authenticate(user=self.user)
        self.url = "/api/outcomes/upload_grades/"
        # Keep original names with spaces to validate normalization + matching.
        course = Program.objects.create(name="Course", lecturer=self.user)
        for name in ("Midterm 1", "Midterm 2", "Project"):
            Node.objects.create(
                name=name, layer=LayerChoices.COURSE_CONTENT, course=course
            )

    def _build_excel_file(self, rows, filename="grades.xlsx"):
        df = pd.DataFrame(rows)
        buf = io.BytesIO()
        df.to_excel(buf, index=False)
        buf.seek(0)
        return SimpleUploadedFile(
            filename,
            buf.read(),
            content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )

    def _build_csv_file(self, content, filename="grades.csv"):
        return SimpleUploadedFile(
            filename, content.encode("utf-8"), content_type="text/csv"
        )

    def test_preview_mode_normalizes_student_id_for_excel(self):
        excel_file = self._build_excel_file(
            [
                {"Student ID": "S001", "Midterm 1": 80, "Midterm 2": 70, "Project": 90},
            ]
        )

        response = self.client.post(
            self.url, {"file": excel_file, "mode": "preview"}, format="multipart"
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        payload = response.json()
        self.assertIn("headers", payload)
        self.assertIn("student_id", payload["headers"])
        self.assertIn("midterm_1", payload["headers"])
        self.assertIn("midterm_2", payload["headers"])
        self.assertIn("project", payload["headers"])

    def test_semicolon_csv_and_empty_values_ignored_in_average_mode(self):
        csv_content = "Student ID;Midterm 1;Midterm 2;Project\nS001;80;;90\nS002;;70;\n"
        csv_file = self._build_csv_file(csv_content)

        response = self.client.post(
            self.url, {"file": csv_file, "mode": "average"}, format="multipart"
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        mapped = response.json().get("mapped_values", {})
        # Empty cells should be ignored: averages become 80, 70, 90
        # Keys are normalized (lowercase, underscores)
        self.assertAlmostEqual(mapped.get("midterm_1", -1), 80.0)
        self.assertAlmostEqual(mapped.get("midterm_2", -1), 70.0)
        self.assertAlmostEqual(mapped.get("project", -1), 90.0)

    def test_preview_mode_normalizes_student_id_for_csv(self):
        csv_content = "Student-ID,Midterm 1,Midterm 2,Project\nS001,80,70,90\n"
        csv_file = self._build_csv_file(csv_content)

        response = self.client.post(
            self.url, {"file": csv_file, "mode": "preview"}, format="multipart"
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        payload = response.json()
        self.assertIn("student_id", payload.get("headers", []))

    def test_student_mode_with_duplicate_rows_uses_latest_valid_values(self):
        csv_content = (
            "student_id;Midterm 1;Midterm 2;Project\n"
            "200401038;44;;\n"
            "200401038;44;65;93\n"
        )
        csv_file = self._build_csv_file(csv_content)

        response = self.client.post(
            self.url,
            {"file": csv_file, "mode": "student", "student_id": "200401038"},
            format="multipart",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        mapped = response.json().get("mapped_values", {})
        self.assertEqual(mapped.get("midterm_1"), 44.0)
        self.assertEqual(mapped.get("midterm_2"), 65.0)
        self.assertEqual(mapped.get("project"), 93.0)

    def test_upload_response_has_no_nan_tokens(self):
        csv_content = (
            "student_id;Midterm 1;Midterm 2;Project\n200401015;;;\n200401038;44;;\n"
        )
        csv_file = self._build_csv_file(csv_content)

        response = self.client.post(
            self.url, {"file": csv_file, "mode": "average"}, format="multipart"
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        body = response.content.decode("utf-8")
        self.assertNotIn("NaN", body)

    def test_student_id_prefix_normalization(self):
        from outcomes.views import _normalize_student_id

        self.assertEqual(_normalize_student_id("(A)221401010"), "221401010")
        self.assertEqual(_normalize_student_id("(G)221401010"), "221401010")
        self.assertEqual(_normalize_student_id("A221401010"), "221401010")
        self.assertEqual(_normalize_student_id("g221401010"), "221401010")
        self.assertEqual(_normalize_student_id("221401010"), "221401010")
        self.assertEqual(_normalize_student_id("S100"), "100")
        self.assertEqual(_normalize_student_id("nan"), "")
        self.assertEqual(_normalize_student_id(None), "")


def _csv_file(frame, name="grades.csv"):
    buffer = io.StringIO()
    frame.to_csv(buffer, index=False)
    return SimpleUploadedFile(name, buffer.getvalue().encode(), content_type="text/csv")


class GradeLinkingTest(TestCase):
    """Uploaded grades are linked to assessment nodes once, at import."""

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            username="linker",
            email="linker@example.com",
            password="StrongPassword123!",
            role="department_head",
        )
        self.client.force_authenticate(user=self.user)
        self.course = Program.objects.create(
            name="Course A", code="A1", lecturer=self.user
        )

    def _upload(self, frame, course=None, mapping=None):
        data = {"file": _csv_file(frame), "mode": "average"}
        if course is not None:
            data["course_id"] = str(course.id)
        if mapping:
            data["mapping"] = json.dumps(mapping)
        return self.client.post(
            "/api/outcomes/upload_grades/", data, format="multipart"
        )

    def test_course_upload_creates_node_and_links_grades(self):
        frame = pd.DataFrame({"student_id": [1, 2], "Midterm Exam": [70.0, 90.0]})

        # The UI maps each assessment to its normalized column header.
        response = self._upload(
            frame, self.course, mapping={"Midterm Exam": "midterm_exam"}
        )

        self.assertEqual(response.status_code, 200)
        node = Node.objects.get(
            name="Midterm Exam", layer=LayerChoices.COURSE_CONTENT, course=self.course
        )
        self.assertEqual(
            sorted(
                StudentGrade.objects.filter(node=node).values_list("score", flat=True)
            ),
            [70.0, 90.0],
        )

    def test_column_matches_existing_node_by_normalized_name(self):
        node = Node.objects.create(
            name="Midterm Exam", layer=LayerChoices.COURSE_CONTENT, course=self.course
        )
        frame = pd.DataFrame({"student_id": [1], "midterm_exam": [55.0]})

        self._upload(frame, self.course)

        self.assertEqual(Node.objects.filter(course=self.course).count(), 1)
        self.assertEqual(StudentGrade.objects.get(node=node).score, 55.0)

    def test_reupload_updates_instead_of_duplicating(self):
        frame = pd.DataFrame({"student_id": [1], "Quiz": [40.0]})
        self._upload(frame, self.course)
        self._upload(pd.DataFrame({"student_id": [1], "Quiz": [60.0]}), self.course)

        self.assertEqual(StudentGrade.objects.count(), 1)
        self.assertEqual(StudentGrade.objects.get().score, 60.0)

    def test_program_level_upload_links_every_course_with_that_assessment(self):
        other = Program.objects.create(name="Course B", code="B1", lecturer=self.user)
        nodes = [
            Node.objects.create(
                name="Final Exam", layer=LayerChoices.COURSE_CONTENT, course=course
            )
            for course in (self.course, other)
        ]
        frame = pd.DataFrame({"student_id": [1], "Final Exam": [80.0]})

        self._upload(frame)

        self.assertEqual(
            sorted(StudentGrade.objects.values_list("node_id", flat=True)),
            sorted(n.id for n in nodes),
        )

    def test_program_level_upload_creates_no_node_for_unknown_column(self):
        self._upload(pd.DataFrame({"student_id": [1], "Mystery": [10.0]}))

        self.assertEqual(Node.objects.count(), 0)
        self.assertEqual(StudentGrade.objects.count(), 0)

    def test_response_outcomes_come_from_the_graph(self):
        quiz = Node.objects.create(
            name="Quiz", layer=LayerChoices.COURSE_CONTENT, course=self.course
        )
        outcome = Node.objects.create(
            name="Understand basics",
            layer=LayerChoices.COURSE_OUTCOME,
            course=self.course,
        )
        Node.objects.create(
            name="Unassessed", layer=LayerChoices.COURSE_OUTCOME, course=self.course
        )
        from outcomegraph.models import Relation

        Relation.objects.create(node1=quiz, node2=outcome, weight=3)
        frame = pd.DataFrame({"student_id": [1, 2], "Quiz": [60.0, 80.0]})

        body = self._upload(frame, self.course).json()

        self.assertEqual(body["course_outcomes"]["Understand basics"], 70.0)
        self.assertIsNone(body["course_outcomes"]["Unassessed"])
