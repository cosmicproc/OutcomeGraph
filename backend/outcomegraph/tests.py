from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from outcomes.models import StudentGrade
from programs.models import Program
from rest_framework import status
from rest_framework.test import APIClient
from users.models import User

from outcomegraph.models import LayerChoices, Node, Relation


class OutcomeGraphBaseTestCase(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            username="testuser",
            email="test@example.com",
            password="S3cureP@ssw0rd!",
            role="department_head",
        )
        self.client.force_authenticate(user=self.user)


class NewNodeTests(OutcomeGraphBaseTestCase):
    def test_new_node(self):
        course = Program.objects.create(name="Test Course", lecturer=self.user)
        payload = {
            "name": "Test Node",
            "layer": LayerChoices.COURSE_CONTENT,
            "course_id": str(course.id),
        }

        response = self.client.post(
            "/api/outcomegraph/new_node/", payload, format="json"
        )

        self.assertEqual(response.status_code, 201)
        data = response.json()
        self.assertEqual(data["message"], "Node created.")

        node_id = data["node_id"]
        node = Node.objects.get(pk=node_id)

        self.assertEqual(node.name, "Test Node")
        self.assertEqual(node.layer, LayerChoices.COURSE_CONTENT)

    def test_unconnected_assessment_component_visible_in_get_nodes(self):
        course = Program.objects.create(name="Test Course 2", lecturer=self.user)
        payload = {
            "name": "Quiz 1",
            "layer": LayerChoices.COURSE_CONTENT,
            "course_id": str(course.id),
        }

        response = self.client.post(
            "/api/outcomegraph/new_node/", payload, format="json"
        )
        self.assertEqual(response.status_code, 201)

        get_resp = self.client.get(f"/api/outcomegraph/get_nodes/?courseId={course.id}")
        self.assertEqual(get_resp.status_code, 200)
        data = get_resp.json()
        cc_names = [n["name"] for n in data.get("course_contents", [])]
        self.assertIn("Quiz 1", cc_names)

    def test_new_node_program_outcome(self):
        payload = {
            "name": "Global PO 1",
            "layer": LayerChoices.PROGRAM_OUTCOME,
        }

        response = self.client.post(
            "/api/outcomegraph/new_node/", payload, format="json"
        )
        self.assertEqual(response.status_code, 201)
        node_id = response.json()["node_id"]
        node = Node.objects.get(pk=node_id)
        self.assertIsNone(node.course)


class NewRelationTests(OutcomeGraphBaseTestCase):
    def test_new_relation(self):
        course = Program.objects.create(name="Test Course", lecturer=self.user)
        n_cc = Node.objects.create(
            name="CC 1", layer=LayerChoices.COURSE_CONTENT, course=course
        )
        n_co = Node.objects.create(
            name="CO 1", layer=LayerChoices.COURSE_OUTCOME, course=course
        )

        payload = {"node1_id": n_cc.id, "node2_id": n_co.id, "weight": 3}

        response = self.client.post(
            "/api/outcomegraph/new_relation/", payload, format="json"
        )

        self.assertEqual(response.status_code, 201)
        data = response.json()
        self.assertEqual(data["message"], "Relation created.")

        rel_id = data["relation_id"]
        rel = Relation.objects.get(pk=rel_id)

        self.assertEqual(rel.node1_id, n_cc.id)
        self.assertEqual(rel.node2_id, n_co.id)
        self.assertEqual(rel.weight, 3)


class GetNodesTests(OutcomeGraphBaseTestCase):
    def test_get_nodes(self):
        n_cc = Node.objects.create(name="CC 2", layer=LayerChoices.COURSE_CONTENT)
        n_co = Node.objects.create(name="CO 2", layer=LayerChoices.COURSE_OUTCOME)
        n_po = Node.objects.create(name="PO 1", layer=LayerChoices.PROGRAM_OUTCOME)

        r1 = Relation.objects.create(node1=n_cc, node2=n_co, weight=2)
        r2 = Relation.objects.create(node1=n_co, node2=n_po, weight=5)

        response = self.client.get("/api/outcomegraph/get_nodes/")

        self.assertEqual(response.status_code, 200)
        data = response.json()

        cc_list = data.get("course_contents", [])
        self.assertTrue(any(n["id"] == n_cc.id for n in cc_list))

        cc_node = next(n for n in cc_list if n["id"] == n_cc.id)
        self.assertTrue(any(r["relation_id"] == r1.id for r in cc_node["relations"]))

        co_list = data.get("course_outcomes", [])
        self.assertTrue(any(n["id"] == n_co.id for n in co_list))

        co_node = next(n for n in co_list if n["id"] == n_co.id)
        rel_ids = {r["relation_id"] for r in co_node["relations"]}
        self.assertIn(r1.id, rel_ids)
        self.assertIn(r2.id, rel_ids)

        po_list = data.get("program_outcomes", [])
        self.assertTrue(any(n["id"] == n_po.id for n in po_list))

        po_node = next(n for n in po_list if n["id"] == n_po.id)
        self.assertTrue(any(r["relation_id"] == r2.id for r in po_node["relations"]))


class UpdateNodeTests(OutcomeGraphBaseTestCase):
    def test_update_node(self):
        node = Node.objects.create(
            name="Old Name",
            layer=LayerChoices.COURSE_CONTENT,
        )

        payload = {"node_id": node.id, "name": "New Name"}

        response = self.client.post(
            "/api/outcomegraph/update_node/", payload, format="json"
        )

        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["message"], "Node updated.")

        node.refresh_from_db()
        self.assertEqual(node.name, "New Name")

    def test_update_node_not_found(self):
        payload = {"node_id": 9999, "name": "Anything"}

        response = self.client.post(
            "/api/outcomegraph/update_node/", payload, format="json"
        )
        self.assertEqual(response.status_code, 404)
        self.assertIn("not found", response.json()["detail"])


class UpdateRelationTests(OutcomeGraphBaseTestCase):
    def test_update_relation(self):
        n1 = Node.objects.create(name="A", layer=LayerChoices.COURSE_CONTENT)
        n2 = Node.objects.create(name="B", layer=LayerChoices.COURSE_OUTCOME)
        rel = Relation.objects.create(node1=n1, node2=n2, weight=1)

        payload = {"relation_id": rel.id, "weight": 5}

        response = self.client.post(
            "/api/outcomegraph/update_relation/", payload, format="json"
        )

        self.assertEqual(response.status_code, 200)
        rel.refresh_from_db()
        self.assertEqual(rel.weight, 5)

    def test_update_relation_not_found(self):
        payload = {"relation_id": 9999, "weight": 5}

        response = self.client.post(
            "/api/outcomegraph/update_relation/", payload, format="json"
        )
        self.assertEqual(response.status_code, 404)


class DeleteNodeTests(OutcomeGraphBaseTestCase):
    def test_delete_node(self):
        node = Node.objects.create(name="To Delete", layer=LayerChoices.COURSE_CONTENT)
        payload = {"node_id": node.id}

        response = self.client.post(
            "/api/outcomegraph/delete_node/", payload, format="json"
        )

        self.assertEqual(response.status_code, 200)
        self.assertFalse(Node.objects.filter(pk=node.id).exists())

    def test_delete_node_missing_id(self):
        payload = {}

        response = self.client.post(
            "/api/outcomegraph/delete_node/", payload, format="json"
        )
        self.assertEqual(response.status_code, 400)

    def test_delete_node_not_found(self):
        payload = {"node_id": 9999}

        response = self.client.post(
            "/api/outcomegraph/delete_node/", payload, format="json"
        )
        self.assertEqual(response.status_code, 404)


class DeleteRelationTests(OutcomeGraphBaseTestCase):
    def test_delete_relation(self):
        n1 = Node.objects.create(name="A", layer=LayerChoices.COURSE_CONTENT)
        n2 = Node.objects.create(name="B", layer=LayerChoices.COURSE_OUTCOME)
        rel = Relation.objects.create(node1=n1, node2=n2, weight=1)

        payload = {"relation_id": rel.id}

        response = self.client.post(
            "/api/outcomegraph/delete_relation/", payload, format="json"
        )

        self.assertEqual(response.status_code, 200)
        self.assertFalse(Relation.objects.filter(pk=rel.id).exists())

    def test_delete_relation_missing_id(self):
        payload = {}

        response = self.client.post(
            "/api/outcomegraph/delete_relation/", payload, format="json"
        )
        self.assertEqual(response.status_code, 400)

    def test_delete_relation_not_found(self):
        payload = {"relation_id": 9999}

        response = self.client.post(
            "/api/outcomegraph/delete_relation/", payload, format="json"
        )
        self.assertEqual(response.status_code, 404)


class ProgramOutcomeTests(OutcomeGraphBaseTestCase):
    def test_get_program_outcomes(self):
        response = self.client.get("/api/outcomegraph/get_program_outcomes/")
        self.assertEqual(response.status_code, 200)

    def test_create_program_outcome(self):
        payload = {"name": "New PO", "description": "Test description"}

        response = self.client.post(
            "/api/outcomegraph/create_program_outcome/", payload, format="json"
        )
        self.assertEqual(response.status_code, 201)

    def test_delete_program_outcome(self):
        node = Node.objects.create(
            name="PO to delete", layer=LayerChoices.PROGRAM_OUTCOME
        )
        payload = {"outcome_id": node.id}

        response = self.client.delete(
            "/api/outcomegraph/delete_program_outcome/", payload, format="json"
        )
        self.assertEqual(response.status_code, 200)


class PingTest(TestCase):
    def test_ping(self):
        client = APIClient()
        response = client.get("/api/outcomegraph/ping/")
        self.assertEqual(response.status_code, 200)


class SimplifiedOutcomeGraphTests(OutcomeGraphBaseTestCase):
    def setUp(self):
        super().setUp()
        self.course = Program.objects.create(name="CS 101", lecturer=self.user)

    def test_calculate_student_results_simple(self):
        """
        Just tests that the endpoint is reachable and returns 200.
        It runs the REAL compute_student_results logic.
        """
        url = "/api/outcomegraph/calculate_student_results/"

        # We assume the service handles empty data gracefully
        response = self.client.get(
            url, {"student_id": "12345", "courseId": str(self.course.id)}
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        # We can just check that the structure is correct, even if empty
        data = response.json()
        self.assertIn("course_contents", data)

    def test_generate_student_report_csv(self):
        """
        Tests the file upload without mocking.
        Creates a real in-memory file object using Django's helper.
        """
        csv_content = b"student_id,Midterm,Final\n1001,80,90\n1002,70,85"

        file_obj = SimpleUploadedFile(
            "grades.csv", csv_content, content_type="text/csv"
        )

        url = "/api/outcomegraph/generate_student_report/"
        payload = {"file": file_obj, "courseId": str(self.course.id)}

        response = self.client.post(url, payload, format="multipart")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(isinstance(response.json(), list))

    def test_generate_student_report_includes_numeric_cc_columns_for_filtering(self):
        Node.objects.create(
            name="Midterm 1", layer=LayerChoices.COURSE_CONTENT, course=self.course
        )
        Node.objects.create(
            name="Midterm 2", layer=LayerChoices.COURSE_CONTENT, course=self.course
        )

        csv_content = b"student_id,Midterm 1,Midterm 2\n1001,44,65\n"
        file_obj = SimpleUploadedFile(
            "grades.csv", csv_content, content_type="text/csv"
        )

        response = self.client.post(
            "/api/outcomegraph/generate_student_report/",
            {"file": file_obj, "courseId": str(self.course.id)},
            format="multipart",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        payload = response.json()
        self.assertTrue(isinstance(payload, list))
        self.assertGreater(len(payload), 0)
        row = payload[0]
        self.assertIn("Midterm 1 (AS)", row)
        self.assertIn("Midterm 2 (AS)", row)
        self.assertTrue(isinstance(row["Midterm 1 (AS)"], (int, float)))
        self.assertTrue(isinstance(row["Midterm 2 (AS)"], (int, float)))

    def test_generate_student_report_semicolon_csv_supports_filter_columns(self):
        Node.objects.create(
            name="Midterm 1", layer=LayerChoices.COURSE_CONTENT, course=self.course
        )
        Node.objects.create(
            name="Midterm 2", layer=LayerChoices.COURSE_CONTENT, course=self.course
        )

        csv_content = b"student_id;Midterm 1;Midterm 2\n1001;44;65\n"
        file_obj = SimpleUploadedFile(
            "grades.csv", csv_content, content_type="text/csv"
        )

        response = self.client.post(
            "/api/outcomegraph/generate_student_report/",
            {"file": file_obj, "courseId": str(self.course.id)},
            format="multipart",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        payload = response.json()
        self.assertTrue(isinstance(payload, list))
        self.assertGreater(len(payload), 0)
        self.assertIn("Midterm 2 (AS)", payload[0])

    def test_apply_scores_maps_normalized_key_to_spaced_cc_name(self):
        cc = Node.objects.create(
            name="Midterm 2",
            layer=LayerChoices.COURSE_CONTENT,
            course=self.course,
        )

        response = self.client.post(
            "/api/outcomegraph/apply_scores/",
            {
                "values": {"midterm_2": 65},
                "course_id": str(self.course.id),
            },
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        cc.refresh_from_db()
        self.assertEqual(cc.score, 65.0)

    def test_calculate_student_results_all_uses_uploaded_node_scores(self):
        cc1 = Node.objects.create(
            name="Midterm 1",
            layer=LayerChoices.COURSE_CONTENT,
            course=self.course,
            score=80,
        )
        cc2 = Node.objects.create(
            name="Final",
            layer=LayerChoices.COURSE_CONTENT,
            course=self.course,
            score=60,
        )
        co = Node.objects.create(
            name="CO 1",
            layer=LayerChoices.COURSE_OUTCOME,
            course=self.course,
        )
        po = Node.objects.create(
            name="PO 1",
            layer=LayerChoices.PROGRAM_OUTCOME,
        )

        Relation.objects.create(node1=cc1, node2=co, weight=1)
        Relation.objects.create(node1=cc2, node2=co, weight=1)
        Relation.objects.create(node1=co, node2=po, weight=1)

        response = self.client.get(
            "/api/outcomegraph/calculate_student_results/",
            {"student_id": "__all__", "courseId": str(self.course.id)},
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        payload = response.json()

        course_scores = {
            row["id"]: row["student_grade"] for row in payload["course_contents"]
        }
        self.assertAlmostEqual(course_scores[cc1.id], 80.0)
        self.assertAlmostEqual(course_scores[cc2.id], 60.0)

        co_score = next(
            row["calculated_score"]
            for row in payload["learning_outcomes"]
            if row["id"] == co.id
        )
        po_score = next(
            row["calculated_score"]
            for row in payload["program_outcomes"]
            if row["id"] == po.id
        )

        self.assertAlmostEqual(co_score, 70.0)
        self.assertAlmostEqual(po_score, 70.0)

    def test_get_nodes_includes_score_when_present(self):
        cc = Node.objects.create(
            name="Quiz",
            layer=LayerChoices.COURSE_CONTENT,
            course=self.course,
            score=55,
        )
        co = Node.objects.create(
            name="CO1",
            layer=LayerChoices.COURSE_OUTCOME,
            course=self.course,
        )
        Relation.objects.create(node1=cc, node2=co, weight=3)

        response = self.client.get(
            "/api/outcomegraph/get_nodes/", {"courseId": str(self.course.id)}
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        payload = response.json()
        node = next(row for row in payload["course_contents"] if row["id"] == cc.id)
        self.assertIn("score", node)
        self.assertAlmostEqual(node["score"], 55.0)


class StudentReportCardPDFTests(OutcomeGraphBaseTestCase):
    def setUp(self):
        super().setUp()
        self.course = Program.objects.create(
            name="CS 101",
            code="CS101",
            university="Test University",
            department="Computer Science",
            lecturer=self.user,
        )

    def test_missing_student_id_returns_422(self):
        response = self.client.get("/api/outcomegraph/student_report_card/")
        self.assertEqual(response.status_code, 422)

    def test_returns_pdf_for_unknown_student(self):
        response = self.client.get(
            "/api/outcomegraph/student_report_card/",
            {"student_id": "unknown_999", "courseId": str(self.course.id)},
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Content-Type"], "application/pdf")
        self.assertIn("report_card_unknown_999.pdf", response["Content-Disposition"])

    def test_returns_pdf_with_student_grades(self):
        from outcomes.models import Student, StudentGrade

        student = Student.objects.create(
            student_id="S001",
            first_name="Alice",
            last_name="Smith",
            email="alice@example.com",
        )
        node = Node.objects.create(
            name="Midterm",
            layer=LayerChoices.COURSE_CONTENT,
            course=self.course,
        )
        StudentGrade.objects.create(
            student_id=student.student_id,
            node=node,
            score=75.0,
        )

        response = self.client.get(
            "/api/outcomegraph/student_report_card/",
            {"student_id": student.student_id, "courseId": str(self.course.id)},
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Content-Type"], "application/pdf")
        # Verify it is a real PDF (starts with PDF magic bytes)
        content = (
            b"".join(response.streaming_content)
            if hasattr(response, "streaming_content")
            else response.content
        )
        self.assertTrue(content.startswith(b"%PDF"))

    def test_requires_authentication(self):
        from rest_framework.test import APIClient as UnauthClient

        unauth = UnauthClient()
        response = unauth.get(
            "/api/outcomegraph/student_report_card/",
            {"student_id": "S001"},
        )
        self.assertEqual(response.status_code, 401)


class ProgramReportCardTests(OutcomeGraphBaseTestCase):
    def setUp(self):
        super().setUp()
        self.course = Program.objects.create(
            name="Algorithms",
            code="ALG101",
            university="Test University",
            department="Computer Science",
            lecturer=self.user,
        )

    def test_returns_pdf(self):
        response = self.client.get("/api/outcomegraph/program_report_card/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Content-Type"], "application/pdf")
        self.assertIn("program_report_card.pdf", response["Content-Disposition"])

    def test_pdf_is_valid(self):
        response = self.client.get("/api/outcomegraph/program_report_card/")
        self.assertEqual(response.status_code, 200)
        content = (
            b"".join(response.streaming_content)
            if hasattr(response, "streaming_content")
            else response.content
        )
        self.assertTrue(content.startswith(b"%PDF"))

    def test_requires_authentication(self):
        from rest_framework.test import APIClient as UnauthClient

        unauth = UnauthClient()
        response = unauth.get("/api/outcomegraph/program_report_card/")
        self.assertEqual(response.status_code, 401)

    def test_returns_pdf_with_grade_data(self):
        from outcomes.models import Student, StudentGrade

        node = Node.objects.create(
            name="Project",
            layer=LayerChoices.COURSE_CONTENT,
            course=self.course,
        )
        Student.objects.create(student_id="S100", first_name="Bob", last_name="Jones")
        StudentGrade.objects.create(student_id="S100", node=node, score=80.0)

        response = self.client.get("/api/outcomegraph/program_report_card/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Content-Type"], "application/pdf")


class CourseReportCardTests(OutcomeGraphBaseTestCase):
    def setUp(self):
        super().setUp()
        self.course = Program.objects.create(
            name="Data Structures",
            code="DS201",
            university="Test University",
            department="Computer Science",
            lecturer=self.user,
        )

    def test_missing_course_id_returns_422(self):
        response = self.client.get("/api/outcomegraph/course_report_card/")
        self.assertEqual(response.status_code, 422)

    def test_invalid_course_id_returns_404(self):
        response = self.client.get(
            "/api/outcomegraph/course_report_card/",
            {"courseId": "00000000-0000-0000-0000-000000000000"},
        )
        self.assertEqual(response.status_code, 404)

    def test_returns_pdf_for_valid_course(self):
        response = self.client.get(
            "/api/outcomegraph/course_report_card/",
            {"courseId": str(self.course.id)},
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Content-Type"], "application/pdf")
        self.assertIn("course_report_card_DS201.pdf", response["Content-Disposition"])

    def test_pdf_is_valid(self):
        response = self.client.get(
            "/api/outcomegraph/course_report_card/",
            {"courseId": str(self.course.id)},
        )
        content = (
            b"".join(response.streaming_content)
            if hasattr(response, "streaming_content")
            else response.content
        )
        self.assertTrue(content.startswith(b"%PDF"))

    def test_requires_authentication(self):
        from rest_framework.test import APIClient as UnauthClient

        unauth = UnauthClient()
        response = unauth.get(
            "/api/outcomegraph/course_report_card/",
            {"courseId": str(self.course.id)},
        )
        self.assertEqual(response.status_code, 401)

    def test_returns_pdf_with_grade_data(self):
        from outcomes.models import Student, StudentGrade

        node = Node.objects.create(
            name="Final",
            layer=LayerChoices.COURSE_CONTENT,
            course=self.course,
        )
        Student.objects.create(student_id="S200", first_name="Carol", last_name="Lee")
        StudentGrade.objects.create(student_id="S200", node=node, score=65.0)

        response = self.client.get(
            "/api/outcomegraph/course_report_card/",
            {"courseId": str(self.course.id)},
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Content-Type"], "application/pdf")


class StudentOutcomesRegressionTests(OutcomeGraphBaseTestCase):
    def setUp(self):
        super().setUp()
        self.course = Program.objects.create(name="Test Course", lecturer=self.user)

    def test_reset_scores_deletes_student_grades(self):
        from outcomes.models import StudentGrade

        node = Node.objects.create(
            name="Quiz 1", layer=LayerChoices.COURSE_CONTENT, course=self.course
        )
        StudentGrade.objects.create(student_id="12345", node=node, score=90.0)

        self.assertEqual(
            StudentGrade.objects.filter(node__course_id=self.course.id).count(),
            1,
        )

        response = self.client.post(
            "/api/outcomegraph/reset_scores/",
            {"course_id": str(self.course.id)},
            format="json",
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            StudentGrade.objects.filter(node__course_id=self.course.id).count(),
            0,
        )

    def test_compute_student_results_in_program_view(self):
        from outcomes.models import Student, StudentGrade
        from .services import compute_student_results

        node = Node.objects.create(
            name="Project",
            layer=LayerChoices.COURSE_CONTENT,
            course=self.course,
        )
        Student.objects.create(
            student_id="221401010", first_name="John", last_name="Doe"
        )
        StudentGrade.objects.create(student_id="221401010", node=node, score=85.0)

        # Program view (no course): the grade is found through the node link.
        res = compute_student_results(student_id="221401010", course_id=None)

        self.assertIn("course_contents", res)
        project_grades = [
            item["student_grade"]
            for item in res["course_contents"]
            if item["name"] == "Project"
        ]
        self.assertEqual(len(project_grades), 1)
        self.assertEqual(project_grades[0], 85.0)

    def test_cross_course_student_data_does_not_leak(self):
        from outcomes.models import Student, StudentGrade

        course_a = Program.objects.create(name="Course A", lecturer=self.user)
        course_b = Program.objects.create(name="Course B", lecturer=self.user)

        # Course A has student grades uploaded
        node_a = Node.objects.create(
            name="Exam 1", layer=LayerChoices.COURSE_CONTENT, course=course_a
        )
        Student.objects.create(
            student_id="999001", first_name="Alice", last_name="Smith"
        )
        StudentGrade.objects.create(student_id="999001", node=node_a, score=95.0)

        # Course B has a node with the same name, but NO uploaded grades
        Node.objects.create(
            name="Exam 1", layer=LayerChoices.COURSE_CONTENT, course=course_b
        )

        # Request student report for Course B
        response = self.client.get(
            f"/api/outcomegraph/get_student_report/?courseId={course_b.id}"
        )
        self.assertEqual(response.status_code, 200)
        data = response.json()

        # Student from Course A MUST NOT appear in Course B's report
        student_ids_in_b = [row["student_id"] for row in data]
        self.assertNotIn("999001", student_ids_in_b)
        self.assertEqual(len(data), 0)


class ScoringServiceTests(OutcomeGraphBaseTestCase):
    def setUp(self):
        super().setUp()
        self.course = Program.objects.create(name="Scoring", lecturer=self.user)

    def _node(self, name, layer, course=True):
        return Node.objects.create(
            name=name, layer=layer, course=self.course if course else None
        )

    def _grade(self, node, score, student="777"):
        from outcomes.models import StudentGrade

        StudentGrade.objects.create(student_id=student, node=node, score=score)

    def _result(self, items, name):
        return next(item for item in items if item["name"] == name)

    def test_outcome_is_weighted_mean_of_scored_inputs_with_coverage(self):
        from .services import compute_student_results

        midterm = self._node("Midterm", LayerChoices.COURSE_CONTENT)
        final = self._node("Final", LayerChoices.COURSE_CONTENT)
        outcome = self._node("Outcome", LayerChoices.COURSE_OUTCOME)
        Relation.objects.create(node1=midterm, node2=outcome, weight=3)
        Relation.objects.create(node1=final, node2=outcome, weight=1)
        self._grade(midterm, 80.0)

        res = compute_student_results("777", str(self.course.id))
        item = self._result(res["learning_outcomes"], "Outcome")

        self.assertEqual(item["calculated_score"], 80.0)
        self.assertEqual(item["coverage"], 0.75)

        self._grade(final, 40.0)
        item = self._result(
            compute_student_results("777", str(self.course.id))["learning_outcomes"],
            "Outcome",
        )
        self.assertEqual(item["calculated_score"], 70.0)
        self.assertEqual(item["coverage"], 1.0)

    def test_outcome_without_scored_inputs_is_undefined(self):
        from .services import compute_student_results

        quiz = self._node("Quiz", LayerChoices.COURSE_CONTENT)
        evidenced = self._node("Evidenced", LayerChoices.COURSE_OUTCOME)
        isolated = self._node("Isolated", LayerChoices.COURSE_OUTCOME)
        program = self._node("Program", LayerChoices.PROGRAM_OUTCOME, course=False)
        Relation.objects.create(node1=quiz, node2=evidenced, weight=2)
        Relation.objects.create(node1=isolated, node2=program, weight=2)

        res = compute_student_results("777", str(self.course.id))

        evidenced_item = self._result(res["learning_outcomes"], "Evidenced")
        self.assertIsNone(evidenced_item["calculated_score"])
        self.assertEqual(evidenced_item["coverage"], 0.0)
        isolated_item = self._result(res["learning_outcomes"], "Isolated")
        self.assertIsNone(isolated_item["calculated_score"])
        self.assertIsNone(isolated_item["coverage"])
        program_item = self._result(res["program_outcomes"], "Program")
        self.assertIsNone(program_item["calculated_score"])
        self.assertEqual(program_item["coverage"], 0.0)

    def test_program_outcome_aggregates_course_outcomes(self):
        from .services import compute_student_results

        exam = self._node("Exam", LayerChoices.COURSE_CONTENT)
        lo_a = self._node("LO A", LayerChoices.COURSE_OUTCOME)
        lo_b = self._node("LO B", LayerChoices.COURSE_OUTCOME)
        program = self._node("PO", LayerChoices.PROGRAM_OUTCOME, course=False)
        Relation.objects.create(node1=exam, node2=lo_a, weight=1)
        Relation.objects.create(node1=lo_a, node2=program, weight=4)
        Relation.objects.create(node1=lo_b, node2=program, weight=1)
        self._grade(exam, 60.0)

        item = self._result(compute_student_results("777")["program_outcomes"], "PO")

        self.assertEqual(item["calculated_score"], 60.0)
        self.assertEqual(item["coverage"], 0.8)

    def test_query_count_does_not_grow_with_graph_size(self):
        from .services import compute_student_results

        program = self._node("PO", LayerChoices.PROGRAM_OUTCOME, course=False)
        for i in range(8):
            outcome = self._node(f"LO {i}", LayerChoices.COURSE_OUTCOME)
            Relation.objects.create(node1=outcome, node2=program, weight=2)
            for j in range(6):
                assessment = self._node(f"A{i}-{j}", LayerChoices.COURSE_CONTENT)
                Relation.objects.create(node1=assessment, node2=outcome, weight=3)
                self._grade(assessment, 50.0 + j)

        with self.assertNumQueries(5):
            compute_student_results("777")

        with self.assertNumQueries(4):
            compute_student_results("__all__")


class CourseAccessControlTests(TestCase):
    """A lecturer can only reach the courses they teach; heads can reach all."""

    def setUp(self):
        self.head = User.objects.create_user(
            username="head",
            email="head@example.com",
            password="S3cureP@ssw0rd!",
            role="department_head",
        )
        self.lecturer_a = User.objects.create_user(
            username="lect-a", email="a@example.com", password="S3cureP@ssw0rd!"
        )
        self.lecturer_b = User.objects.create_user(
            username="lect-b", email="b@example.com", password="S3cureP@ssw0rd!"
        )
        self.course_a = Program.objects.create(
            name="Course A", code="A101", lecturer=self.lecturer_a
        )
        self.course_b = Program.objects.create(
            name="Course B", code="B101", lecturer=self.lecturer_b
        )
        self.a_exam = Node.objects.create(
            name="Midterm", layer=LayerChoices.COURSE_CONTENT, course=self.course_a
        )
        self.a_outcome = Node.objects.create(
            name="Understand", layer=LayerChoices.COURSE_OUTCOME, course=self.course_a
        )
        self.po = Node.objects.create(
            name="Problem solving", layer=LayerChoices.PROGRAM_OUTCOME
        )
        self.a_relation = Relation.objects.create(
            node1=self.a_exam, node2=self.a_outcome, weight=3
        )
        Relation.objects.create(node1=self.a_outcome, node2=self.po, weight=4)
        self.a_exam.score = 70.0
        self.a_exam.save()
        StudentGrade.objects.create(student_id="1001", node=self.a_exam, score=70.0)
        self.client = APIClient()

    def as_user(self, user):
        self.client.force_authenticate(user=user)

    def _csv(self):
        return SimpleUploadedFile(
            "g.csv", b"student_id,Midterm\n1001,10\n", content_type="text/csv"
        )

    def _calls_against_course_a(self):
        """(name, callable) pairs that act on course A's data."""
        c, a = self.client, self.course_a
        j = {"format": "json"}
        return [
            (
                "new_node",
                lambda: c.post(
                    "/api/outcomegraph/new_node/",
                    {"name": "Quiz", "layer": "course_content", "course_id": str(a.id)},
                    **j,
                ),
            ),
            (
                "new_relation",
                lambda: c.post(
                    "/api/outcomegraph/new_relation/",
                    {
                        "node1_id": self.a_exam.id,
                        "node2_id": self.a_outcome.id,
                        "weight": 2,
                    },
                    **j,
                ),
            ),
            (
                "get_nodes",
                lambda: c.get(f"/api/outcomegraph/get_nodes/?courseId={a.id}"),
            ),
            (
                "update_node",
                lambda: c.post(
                    "/api/outcomegraph/update_node/",
                    {"node_id": self.a_exam.id, "name": "Renamed"},
                    **j,
                ),
            ),
            (
                "delete_node",
                lambda: c.delete(
                    "/api/outcomegraph/delete_node/", {"node_id": self.a_exam.id}, **j
                ),
            ),
            (
                "update_relation",
                lambda: c.post(
                    "/api/outcomegraph/update_relation/",
                    {"relation_id": self.a_relation.id, "weight": 5},
                    **j,
                ),
            ),
            (
                "delete_relation",
                lambda: c.delete(
                    "/api/outcomegraph/delete_relation/",
                    {"relation_id": self.a_relation.id},
                    **j,
                ),
            ),
            (
                "apply_scores",
                lambda: c.post(
                    "/api/outcomegraph/apply_scores/",
                    {"values": {"Midterm": 1}, "course_id": str(a.id)},
                    **j,
                ),
            ),
            (
                "reset_scores",
                lambda: c.post(
                    "/api/outcomegraph/reset_scores/", {"course_id": str(a.id)}, **j
                ),
            ),
            (
                "clear_course_nodes",
                lambda: c.post(
                    "/api/outcomegraph/clear_course_nodes/",
                    {"course_id": str(a.id)},
                    **j,
                ),
            ),
            (
                "apply_syllabus_import",
                lambda: c.post(
                    "/api/outcomegraph/apply_syllabus_import/",
                    {
                        "course_id": str(a.id),
                        "course_contents": [{"name": "Lab"}],
                        "course_outcomes": [],
                    },
                    **j,
                ),
            ),
            (
                "calculate_student_results",
                lambda: c.get(
                    f"/api/outcomegraph/calculate_student_results/?student_id=1001&courseId={a.id}"
                ),
            ),
            (
                "get_student_report",
                lambda: c.get(f"/api/outcomegraph/get_student_report/?courseId={a.id}"),
            ),
            (
                "student_report_card",
                lambda: c.get(
                    f"/api/outcomegraph/student_report_card/?student_id=1001&courseId={a.id}"
                ),
            ),
            (
                "course_report_card",
                lambda: c.get(f"/api/outcomegraph/course_report_card/?courseId={a.id}"),
            ),
            (
                "generate_student_report",
                lambda: c.post(
                    "/api/outcomegraph/generate_student_report/",
                    {"file": self._csv(), "courseId": str(a.id)},
                    format="multipart",
                ),
            ),
            (
                "upload_grades",
                lambda: c.post(
                    "/api/outcomes/upload_grades/",
                    {"file": self._csv(), "course_id": str(a.id), "mode": "average"},
                    format="multipart",
                ),
            ),
        ]

    def test_another_lecturer_is_denied_on_every_course_endpoint(self):
        self.as_user(self.lecturer_b)

        for name, call in self._calls_against_course_a():
            with self.subTest(endpoint=name):
                self.assertEqual(call().status_code, 403)

        self.assertTrue(Node.objects.filter(pk=self.a_exam.pk, name="Midterm").exists())
        self.assertTrue(
            Relation.objects.filter(pk=self.a_relation.pk, weight=3).exists()
        )
        self.assertEqual(StudentGrade.objects.filter(node=self.a_exam).count(), 1)

    def test_course_owner_is_allowed_on_read_endpoints(self):
        self.as_user(self.lecturer_a)
        reads = {
            "get_nodes",
            "calculate_student_results",
            "get_student_report",
            "student_report_card",
            "course_report_card",
        }

        for name, call in self._calls_against_course_a():
            if name in reads:
                with self.subTest(endpoint=name):
                    self.assertEqual(call().status_code, 200)

    def test_department_head_is_allowed_on_read_endpoints(self):
        self.as_user(self.head)

        response = self.client.get(
            f"/api/outcomegraph/get_nodes/?courseId={self.course_a.id}"
        )

        self.assertEqual(response.status_code, 200)

    def test_program_outcomes_are_head_only_for_generic_node_endpoints(self):
        self.as_user(self.lecturer_a)

        rename = self.client.post(
            "/api/outcomegraph/update_node/",
            {"node_id": self.po.id, "name": "Hacked"},
            format="json",
        )
        delete = self.client.delete(
            "/api/outcomegraph/delete_node/", {"node_id": self.po.id}, format="json"
        )

        self.assertEqual(rename.status_code, 403)
        self.assertEqual(delete.status_code, 403)
        self.as_user(self.head)
        ok = self.client.post(
            "/api/outcomegraph/update_node/",
            {"node_id": self.po.id, "name": "Renamed"},
            format="json",
        )
        self.assertEqual(ok.status_code, 200)

    def test_relation_cannot_join_nodes_of_different_courses(self):
        other_outcome = Node.objects.create(
            name="Other", layer=LayerChoices.COURSE_OUTCOME, course=self.course_b
        )
        self.as_user(self.head)

        response = self.client.post(
            "/api/outcomegraph/new_relation/",
            {"node1_id": self.a_exam.id, "node2_id": other_outcome.id, "weight": 2},
            format="json",
        )

        self.assertEqual(response.status_code, 400)

    def test_program_level_reports_only_cover_the_lecturers_own_courses(self):
        self.as_user(self.lecturer_b)

        report = self.client.get("/api/outcomegraph/get_student_report/")
        results = self.client.get(
            "/api/outcomegraph/calculate_student_results/?student_id=1001"
        )

        self.assertEqual(report.json(), [])
        names = [item["name"] for item in results.json()["course_contents"]]
        self.assertNotIn("Midterm", names)

    def test_program_level_scores_and_uploads_cannot_touch_other_courses(self):
        self.as_user(self.lecturer_b)

        apply = self.client.post(
            "/api/outcomegraph/apply_scores/", {"values": {"Midterm": 1}}, format="json"
        )
        reset = self.client.post("/api/outcomegraph/reset_scores/", {}, format="json")
        upload = self.client.post(
            "/api/outcomes/upload_grades/",
            {"file": self._csv(), "mode": "average"},
            format="multipart",
        )

        self.assertEqual(apply.status_code, 200)
        self.assertEqual(reset.status_code, 403)
        self.assertEqual(upload.status_code, 200)
        self.a_exam.refresh_from_db()
        self.assertEqual(self.a_exam.score, 70.0)
        self.assertEqual(
            list(
                StudentGrade.objects.filter(node=self.a_exam).values_list(
                    "score", flat=True
                )
            ),
            [70.0],
        )

    def test_a_lecturer_cannot_attach_work_to_a_course_they_do_not_teach(self):
        self.as_user(self.lecturer_b)

        response = self.client.get(
            f"/api/outcomegraph/get_nodes/?courseId={self.course_a.id}"
        )

        self.assertEqual(response.status_code, 403)
        self.assertNotIn("Midterm", str(response.content))


class SeedDemoTests(TestCase):
    def test_seed_demo_builds_a_scored_graph_and_refuses_a_second_run(self):
        from io import StringIO

        from django.core.management import call_command
        from django.core.management.base import CommandError

        call_command(
            "seed_demo", password="S3cureP@ssw0rd!", students=10, stdout=StringIO()
        )

        course = Program.objects.get(code="SE301")
        self.assertEqual(Node.objects.filter(course=course).count(), 9)
        self.assertEqual(
            Node.objects.filter(layer=LayerChoices.PROGRAM_OUTCOME).count(), 4
        )
        self.assertEqual(Relation.objects.count(), 17)
        self.assertTrue(StudentGrade.objects.exists())
        # One program outcome has no incoming outcomes and stays unscored.
        self.assertEqual(
            Node.objects.filter(
                layer=LayerChoices.PROGRAM_OUTCOME, score__isnull=False
            ).count(),
            3,
        )
        with self.assertRaises(CommandError):
            call_command("seed_demo", password="S3cureP@ssw0rd!", stdout=StringIO())
