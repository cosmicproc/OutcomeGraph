import io
import re
from typing import Optional

import pandas as pd
from django.db import IntegrityError
from django.http import JsonResponse
from programs.models import Program
from programs.permissions import (
    accessible_course_ids,
    can_access_course,
    forbidden,
    get_course_or_error,
)
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from users.roles import is_head

from .models import LayerChoices, Node, Relation
from .serializers import (
    GetNodesResponseSerializer,
    NewNodeSerializer,
    NewRelationSerializer,
    UpdateNodeSerializer,
    UpdateRelationSerializer,
)
from .services import get_full_graph, update_all_node_scores


def _node_access_error(user, node):
    """Forbidden response unless the user may modify this node, else None."""
    if node.course_id is None:
        if is_head(user):
            return None
        return forbidden("Only department heads can change program outcomes.")
    return None if can_access_course(user, node.course) else forbidden()


def _scope(user, course_id):
    """Course ids a program-wide request may cover (None means all of them)."""
    return None if course_id else accessible_course_ids(user)


def ping(request):
    """Basic healthcheck endpoint."""
    return JsonResponse(
        {"ok": True, "service": "outcomegraph", "message": "endpoint works"}
    )


class NewNode(APIView):
    """POST /api/outcomegraph/new_node
    Body: {"name": str, "layer": "course_content"|"course_outcome"|"program_outcome", "course_id": str (UUID)}
    """

    permission_classes = [IsAuthenticated]

    def post(self, request):
        ser = NewNodeSerializer(data=request.data)
        ser.is_valid(raise_exception=True)

        name = ser.validated_data["name"].strip()
        layer = ser.validated_data["layer"]
        course_id = ser.validated_data.get("course_id")

        if layer == LayerChoices.PROGRAM_OUTCOME:
            if request.user.role not in ("head", "department_head", "admin"):
                return Response(
                    {"detail": "Only department heads can create program outcomes."},
                    status=status.HTTP_403_FORBIDDEN,
                )
            course = None
        else:
            course, error = get_course_or_error(request.user, course_id)
            if error:
                return error

        if Node.objects.filter(name=name, layer=layer, course=course).exists():
            return Response(
                {"detail": f"A node with name '{name}' already exists in this layer."},
                status=status.HTTP_409_CONFLICT,
            )

        node = Node.objects.create(
            name=name,
            layer=layer,
            course=course,
        )
        return Response(
            {"message": "Node created.", "id": node.id, "node_id": node.id},
            status=status.HTTP_201_CREATED,
        )


class NewRelation(APIView):
    """POST /api/outcomegraph/new_relation
    Body: {"node1_id": int, "node2_id": int, "weight": 1|2|3|4|5}
    Validation: only cc→co or co→po connections are allowed.
    """

    permission_classes = [IsAuthenticated]

    def post(self, request):
        ser = NewRelationSerializer(data=request.data)
        ser.is_valid(raise_exception=True)

        source = Node.objects.select_related("course").get(
            pk=ser.validated_data["node1_id"]
        )
        target = Node.objects.get(pk=ser.validated_data["node2_id"])
        if target.course_id and target.course_id != source.course_id:
            return Response(
                {"detail": "Both nodes must belong to the same course."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if not can_access_course(request.user, source.course):
            return forbidden()

        try:
            rel = Relation.objects.create(
                node1_id=ser.validated_data["node1_id"],
                node2_id=ser.validated_data["node2_id"],
                weight=int(ser.validated_data["weight"]),
            )
        except IntegrityError:
            return Response(
                {"detail": "This relation already exists (node1 -> node2)."},
                status=status.HTTP_409_CONFLICT,
            )

        update_all_node_scores()
        return Response(
            {"message": "Relation created.", "relation_id": rel.id},
            status=status.HTTP_201_CREATED,
        )


class GetNodes(APIView):
    """GET /api/outcomegraph/get_nodes/?courseId=<id>
    Returns all nodes and relations in the graph, filtered by course if provided.
    Program outcomes are always included regardless of course filter.
    """

    permission_classes = [IsAuthenticated]

    def get(self, request):
        course_id = request.query_params.get("courseId")
        if course_id:
            _, error = get_course_or_error(request.user, course_id)
            if error:
                return error

        data = get_full_graph(course_id, user=request.user)
        ser = GetNodesResponseSerializer(data=data)
        ser.is_valid(raise_exception=True)
        return Response(ser.data, status=status.HTTP_200_OK)


class UpdateNode(APIView):
    """POST /api/outcomegraph/update_node
    Body: {"node_id": int, "name": str}
    """

    permission_classes = [IsAuthenticated]

    def post(self, request):
        ser = UpdateNodeSerializer(data=request.data)
        ser.is_valid(raise_exception=True)

        node_id = ser.validated_data["node_id"]
        name = ser.validated_data["name"]

        try:
            node = Node.objects.get(pk=node_id)
        except Node.DoesNotExist:
            return Response(
                {"detail": f"Node {node_id} not found."},
                status=status.HTTP_404_NOT_FOUND,
            )
        error = _node_access_error(request.user, node)
        if error:
            return error

        if (
            Node.objects.filter(name=name, layer=node.layer, course=node.course)
            .exclude(id=node.id)
            .exists()
        ):
            return Response(
                {"detail": f"A node with name '{name}' already exists in this layer."},
                status=status.HTTP_409_CONFLICT,
            )

        node.name = name
        node.save(update_fields=["name"])
        return Response({"message": "Node updated."}, status=status.HTTP_200_OK)


class UpdateRelation(APIView):
    """POST /api/outcomegraph/update_relation
    Body: {"relation_id": int, "weight": 1|2|3|4|5}
    """

    permission_classes = [IsAuthenticated]

    def post(self, request):
        ser = UpdateRelationSerializer(data=request.data)
        ser.is_valid(raise_exception=True)

        relation_id = ser.validated_data["relation_id"]
        weight = int(ser.validated_data["weight"])

        try:
            rel = Relation.objects.select_related("node1__course").get(pk=relation_id)
        except Relation.DoesNotExist:
            return Response(
                {"detail": f"Relation {relation_id} not found."},
                status=status.HTTP_404_NOT_FOUND,
            )
        error = _node_access_error(request.user, rel.node1)
        if error:
            return error

        rel.weight = weight
        rel.save(update_fields=["weight"])
        update_all_node_scores()
        return Response({"message": "Relation updated."}, status=status.HTTP_200_OK)


class DeleteNode(APIView):
    """DELETE /api/outcomegraph/delete_node
    Body: {"node_id": int}
    """

    permission_classes = [IsAuthenticated]

    def delete(self, request):
        node_id = request.data.get("node_id")
        if not node_id:
            return Response(
                {"detail": "node_id is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            node = Node.objects.get(pk=node_id)
        except Node.DoesNotExist:
            return Response(
                {"detail": f"Node {node_id} not found."},
                status=status.HTTP_404_NOT_FOUND,
            )
        error = _node_access_error(request.user, node)
        if error:
            return error

        node.delete()
        update_all_node_scores()
        return Response({"message": "Node deleted."}, status=status.HTTP_200_OK)

    def post(self, request):
        return self.delete(request)


class DeleteRelation(APIView):
    """DELETE /api/outcomegraph/delete_relation
    Body: {"relation_id": int}
    """

    permission_classes = [IsAuthenticated]

    def delete(self, request):
        relation_id = request.data.get("relation_id")
        if not relation_id:
            return Response(
                {"detail": "relation_id is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            rel = Relation.objects.select_related("node1__course").get(pk=relation_id)
        except Relation.DoesNotExist:
            return Response(
                {"detail": f"Relation {relation_id} not found."},
                status=status.HTTP_404_NOT_FOUND,
            )
        error = _node_access_error(request.user, rel.node1)
        if error:
            return error

        rel.delete()
        update_all_node_scores()
        return Response({"message": "Relation deleted."}, status=status.HTTP_200_OK)

    def post(self, request):
        return self.delete(request)


class GetProgramOutcomes(APIView):
    """GET /api/outcomegraph/get_program_outcomes
    Returns all program outcomes (global, not course-specific)
    """

    permission_classes = [IsAuthenticated]

    def get(self, request):
        outcomes = list(
            Node.objects.filter(layer=LayerChoices.PROGRAM_OUTCOME).values(
                "id", "name", "score"
            )
        )
        return Response(
            {"program_outcomes": outcomes},
            status=status.HTTP_200_OK,
        )


class ApplyScores(APIView):
    """POST /api/outcomegraph/apply_scores/

    Body: { "values": { "header": number, ... }, "course_id": <uuid?> }
    Maps headers to course_content nodes, sets Node.score and returns updated GetNodes response.
    """

    permission_classes = [IsAuthenticated]

    @staticmethod
    def _normalize_key(name: str) -> str:
        return re.sub(r"[^a-z0-9]+", "_", str(name or "").strip().lower()).strip("_")

    @classmethod
    def _find_best_course_content_node(
        cls, raw_key: str, course_id: Optional[str], allowed_ids=None
    ):
        key = str(raw_key or "").strip()
        normalized_key = cls._normalize_key(key)

        nodes_qs = Node.objects.filter(layer=LayerChoices.COURSE_CONTENT)
        if course_id:
            nodes_qs = nodes_qs.filter(course_id=course_id)
        elif allowed_ids is not None:
            nodes_qs = nodes_qs.filter(course_id__in=allowed_ids)
        candidates = list(nodes_qs)

        best_node = None
        best_score = -1
        for node in candidates:
            node_name = str(node.name or "").strip()
            node_normalized = cls._normalize_key(node_name)

            score = 0
            if node_name.lower() == key.lower():
                score = 100
            elif node_normalized == normalized_key:
                score = 90
            elif (
                normalized_key
                and node_normalized
                and (
                    normalized_key in node_normalized
                    or node_normalized in normalized_key
                )
            ):
                score = 50

            if score > best_score:
                best_score = score
                best_node = node

        return best_node if best_score > 0 else None

    def post(self, request):
        payload = request.data
        values = payload.get("values", {})
        course_id = payload.get("course_id")

        if not isinstance(values, dict) or not values:
            return Response(
                {"detail": "values must be a non-empty object"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        course = None
        if course_id:
            course, error = get_course_or_error(request.user, course_id)
            if error:
                return error
        allowed_ids = _scope(request.user, course_id)

        from outcomes.views import _should_ignore_header

        # Map headers to nodes
        mapping = {}
        for col, val in values.items():
            # Skip non-assessment columns (student name, number, letter grade, etc.)
            if _should_ignore_header(str(col)):
                continue

            node = self._find_best_course_content_node(str(col), course_id, allowed_ids)

            # Without a matching node, a course view creates one.
            if not node and course:
                node = Node.objects.create(
                    name=str(col).strip(),
                    layer=LayerChoices.COURSE_CONTENT,
                    course=course,
                )

            if node:
                try:
                    node.score = float(val)
                    node.save(update_fields=["score"])

                    mapping[node.name] = float(val)
                except Exception:
                    continue

        update_all_node_scores()
        data = get_full_graph(course_id, user=request.user)
        ser = GetNodesResponseSerializer(data=data)
        ser.is_valid(raise_exception=True)
        return Response(ser.data, status=status.HTTP_200_OK)


class ResetScores(APIView):
    """POST /api/outcomegraph/reset_scores/
    Body: { "course_id": <uuid?> }
    Resets scores for all nodes and deletes stored student grades for the given course.
    """

    permission_classes = [IsAuthenticated]

    def post(self, request):
        course_id = request.data.get("course_id")

        if course_id:
            _, error = get_course_or_error(request.user, course_id)
            if error:
                return error
        elif not is_head(request.user):
            return forbidden("Only department heads can reset every course.")

        if course_id:
            Node.objects.filter(course_id=course_id).update(score=None)
            Node.objects.filter(layer=LayerChoices.PROGRAM_OUTCOME).update(score=None)
        else:
            Node.objects.all().update(score=None)

        # Delete associated StudentGrade records to fully clear uploaded student scores
        from outcomes.models import StudentGrade

        if course_id:
            StudentGrade.objects.filter(node__course_id=course_id).delete()
        else:
            StudentGrade.objects.all().delete()

        update_all_node_scores()
        data = get_full_graph(course_id, user=request.user)
        ser = GetNodesResponseSerializer(data=data)
        ser.is_valid(raise_exception=True)
        return Response(ser.data, status=status.HTTP_200_OK)


class CreateProgramOutcome(APIView):
    """POST /api/outcomegraph/create_program_outcome
    Body: {"name": str}
    Only department heads can create program outcomes
    """

    permission_classes = [IsAuthenticated]

    def post(self, request):
        if request.user.role not in ("department_head", "admin"):
            return Response(
                {"detail": "Only department heads can create program outcomes."},
                status=status.HTTP_403_FORBIDDEN,
            )
        name = request.data.get("name", "").strip()

        if not name:
            return Response(
                {"detail": "name is required."},
                status=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )

        if len(name) > 255:
            return Response(
                {"detail": "name must be at most 255 characters."},
                status=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )

        outcome = Node.objects.create(
            name=name,
            layer=LayerChoices.PROGRAM_OUTCOME,
            course=None,  # Program outcomes are global
        )
        return Response(
            {"message": "Program outcome created.", "id": outcome.id},
            status=status.HTTP_201_CREATED,
        )


class UpdateProgramOutcome(APIView):
    """PUT /api/outcomegraph/update_program_outcome
    Body: {"id": int, "name": str}
    """

    permission_classes = [IsAuthenticated]

    def put(self, request):
        if request.user.role not in ("department_head", "admin"):
            return Response(
                {"detail": "Only department heads can update program outcomes."},
                status=status.HTTP_403_FORBIDDEN,
            )
        outcome_id = request.data.get("id")
        name = request.data.get("name", "").strip()

        if not outcome_id:
            return Response(
                {"detail": "id is required."},
                status=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )

        try:
            outcome = Node.objects.get(
                pk=outcome_id, layer=LayerChoices.PROGRAM_OUTCOME
            )
        except Node.DoesNotExist:
            return Response(
                {"detail": f"Outcome {outcome_id} not found."},
                status=status.HTTP_404_NOT_FOUND,
            )

        if name:
            outcome.name = name

        outcome.save()

        return Response(
            {"message": "Program outcome updated."},
            status=status.HTTP_200_OK,
        )


class CalculateStudentResults(APIView):
    """GET /api/outcomegraph/calculate_student_results/?student_id=XXX&courseId=..."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        student_id = request.query_params.get("student_id")
        course_id = request.query_params.get("courseId")

        if not student_id:
            return Response(
                {"detail": "student_id is required"},
                status=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )

        from outcomes.views import _normalize_student_id

        student_id = _normalize_student_id(student_id)

        from .services import compute_student_results

        if course_id:
            _, error = get_course_or_error(request.user, course_id)
            if error:
                return error

        res = compute_student_results(
            student_id=student_id,
            course_id=course_id,
            allowed_course_ids=_scope(request.user, course_id),
        )
        return Response(res, status=status.HTTP_200_OK)


class GenerateStudentReport(APIView):
    """POST /api/outcomegraph/generate_student_report/
    Form-data: file=<csv/xlsx>, courseId=<uuid>
    Returns JSON list of results for each student.
    """

    permission_classes = [IsAuthenticated]

    @staticmethod
    def _normalize_key(name: str) -> str:
        return re.sub(r"[^a-z0-9]+", "_", str(name or "").strip().lower()).strip("_")

    @classmethod
    def _is_student_id_key(cls, name: str) -> bool:
        normalized = cls._normalize_key(name)
        return normalized in {"student_id", "studentid"}

    def post(self, request):
        if "file" not in request.FILES:
            return Response(
                {"detail": "No file uploaded"}, status=status.HTTP_400_BAD_REQUEST
            )

        course_id = request.data.get("courseId")  # Form data
        if course_id:
            _, error = get_course_or_error(request.user, course_id)
            if error:
                return error
        allowed_ids = _scope(request.user, course_id)
        uploaded_file = request.FILES["file"]

        name = uploaded_file.name.lower()
        if name.endswith((".xlsx", ".xls")):
            df = pd.read_excel(uploaded_file)
        elif name.endswith(".csv"):
            decoded_file = io.StringIO(
                uploaded_file.read().decode("utf-8", errors="replace")
            )
            df = pd.read_csv(decoded_file, sep=r"[;,]", engine="python")
        else:
            return Response(
                {"detail": "Please upload a valid CSV or Excel file."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Convert to records
        records = df.to_dict(orient="records")

        from .services import compute_student_results

        results = []
        for row in records:
            # Clean keys
            clean_row = {}
            student_id = None

            for k, v in row.items():
                key = str(k).strip()
                val = v
                if self._is_student_id_key(key):
                    student_id = str(val)
                elif pd.notnull(val):  # only include non-null
                    try:
                        clean_row[key] = float(val)
                    except (ValueError, TypeError):
                        pass  # Ignore non-numeric

            if not student_id:
                continue

            from outcomes.views import _normalize_student_id

            student_id = _normalize_student_id(student_id)

            res = compute_student_results(
                student_id=student_id,
                course_id=course_id,
                override_grades=clean_row,
                allowed_course_ids=allowed_ids,
            )

            student_summary = {"student_id": student_id}

            for cc in res["course_contents"]:
                key = (
                    f"{cc['name']} ({cc['course_code']}, AS)"
                    if cc["course_code"]
                    else f"{cc['name']} (AS)"
                )
                student_summary[key] = cc["student_grade"]

            for co in res["learning_outcomes"]:
                key = (
                    f"{co['name']} ({co['course_code']}, LO)"
                    if co["course_code"]
                    else f"{co['name']} (LO)"
                )
                student_summary[key] = co["calculated_score"]

            for po in res["program_outcomes"]:
                key = (
                    f"{po['name']} ({po['course_code']}, PO)"
                    if po["course_code"]
                    else f"{po['name']} (PO)"
                )
                student_summary[key] = po["calculated_score"]

            results.append(student_summary)

        return Response(results, status=status.HTTP_200_OK)


class GetStudentReport(APIView):
    """GET /api/outcomegraph/get_student_report/?courseId=...
    Returns JSON list of results for each student based on stored StudentGrade data.
    """

    permission_classes = [IsAuthenticated]

    def get(self, request):
        course_id = request.query_params.get("courseId")
        if course_id:
            _, error = get_course_or_error(request.user, course_id)
            if error:
                return error
        allowed_ids = _scope(request.user, course_id)

        from outcomes.models import Student, StudentGrade

        from .models import LayerChoices

        grades = StudentGrade.objects.filter(node__layer=LayerChoices.COURSE_CONTENT)
        if course_id:
            grades = grades.filter(node__course_id=course_id)
        elif allowed_ids is not None:
            grades = grades.filter(node__course_id__in=allowed_ids)
        student_ids = list(grades.values_list("student_id", flat=True).distinct())

        from .services import compute_student_results

        results = []

        # Pre-fetch student metadata
        student_meta_map = {
            s.student_id: s for s in Student.objects.filter(student_id__in=student_ids)
        }

        for sid in student_ids:
            res = compute_student_results(
                student_id=sid, course_id=course_id, allowed_course_ids=allowed_ids
            )

            student_obj = student_meta_map.get(sid)
            student_summary = {
                "student_id": sid,
                "first_name": student_obj.first_name if student_obj else "",
                "last_name": student_obj.last_name if student_obj else "",
                "email": student_obj.email if student_obj else "",
            }
            for cc in res["course_contents"]:
                key = (
                    f"{cc['name']} ({cc['course_code']}, AS)"
                    if cc["course_code"]
                    else f"{cc['name']} (AS)"
                )
                student_summary[key] = cc["student_grade"]
            for co in res["learning_outcomes"]:
                key = (
                    f"{co['name']} ({co['course_code']}, LO)"
                    if co["course_code"]
                    else f"{co['name']} (LO)"
                )
                student_summary[key] = co["calculated_score"]
            for po in res["program_outcomes"]:
                key = (
                    f"{po['name']} ({po['course_code']}, PO)"
                    if po["course_code"]
                    else f"{po['name']} (PO)"
                )
                student_summary[key] = po["calculated_score"]
            results.append(student_summary)

        return Response(results, status=status.HTTP_200_OK)


class DeleteProgramOutcome(APIView):
    """DELETE /api/outcomegraph/delete_program_outcome
    Body: {"outcome_id": int}
    Only department heads can delete program outcomes
    """

    permission_classes = [IsAuthenticated]

    def delete(self, request):
        if request.user.role not in ("department_head", "admin"):
            return Response(
                {"detail": "Only department heads can delete program outcomes."},
                status=status.HTTP_403_FORBIDDEN,
            )
        outcome_id = request.data.get("outcome_id")
        if not outcome_id:
            return Response(
                {"detail": "outcome_id is required."},
                status=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )

        try:
            outcome = Node.objects.get(
                pk=outcome_id, layer=LayerChoices.PROGRAM_OUTCOME
            )
        except Node.DoesNotExist:
            return Response(
                {"detail": f"Program outcome {outcome_id} not found."},
                status=status.HTTP_404_NOT_FOUND,
            )

        outcome.delete()
        return Response(
            {"message": "Program outcome deleted."},
            status=status.HTTP_200_OK,
        )


class ParseSyllabus(APIView):
    """POST /api/outcomegraph/parse_syllabus/

    Upload a PDF syllabus and extract course structure using LLM.
    Returns extracted course contents, outcomes, and suggested relations.
    The user can review and confirm before applying.
    """

    permission_classes = [IsAuthenticated]

    def post(self, request):
        if "file" not in request.FILES:
            return Response(
                {"detail": "No file uploaded. Please upload a PDF file."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        uploaded_file = request.FILES["file"]

        # Validate file type
        if not uploaded_file.name.lower().endswith(".pdf"):
            return Response(
                {"detail": "Only PDF files are supported."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Read file bytes
        pdf_bytes = uploaded_file.read()

        try:
            from .syllabus_service import process_syllabus

            result = process_syllabus(pdf_bytes)

            return Response(
                {
                    "message": "Syllabus parsed successfully. Please review and confirm.",
                    "data": result,
                },
                status=status.HTTP_200_OK,
            )

        except Exception:
            return Response(
                {
                    "detail": "Unable to process the syllabus. Please ensure the file is a valid PDF and try again."
                },
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )


class ApplySyllabusImport(APIView):
    """POST /api/outcomegraph/apply_syllabus_import/

    Apply the extracted syllabus structure after user confirmation.
    Creates nodes and relations in the database.

    Body: {
        "course_id": UUID,
        "course_contents": [{"name": str, "weight": int}],
        "course_outcomes": [{"name": str}],
        "relations": [{"content_index": int, "outcome_index": int, "strength": int}]
    }
    """

    permission_classes = [IsAuthenticated]

    def post(self, request):
        course_id = request.data.get("course_id")
        course_contents = request.data.get("course_contents", [])
        course_outcomes = request.data.get("course_outcomes", [])
        relations = request.data.get("relations", [])
        clear_existing = request.data.get("clear_existing", False)

        if not course_id:
            return Response(
                {"detail": "course_id is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        course, error = get_course_or_error(request.user, course_id)
        if error:
            return error

        # Optional: Clear existing nodes before import
        if clear_existing:
            Node.objects.filter(
                course=course, layer=LayerChoices.COURSE_CONTENT
            ).delete()
            Node.objects.filter(
                course=course, layer=LayerChoices.COURSE_OUTCOME
            ).delete()

        created_nodes = {"course_contents": [], "course_outcomes": []}
        created_relations = []

        # Create course content nodes
        cc_node_map = {}  # index -> Node
        for i, cc in enumerate(course_contents):
            name = cc.get("name", "").strip()
            if not name:
                continue

            # Check if node already exists
            existing = Node.objects.filter(
                name=name, layer=LayerChoices.COURSE_CONTENT, course=course
            ).first()

            if existing:
                cc_node_map[i] = existing
            else:
                node = Node.objects.create(
                    name=name,
                    layer=LayerChoices.COURSE_CONTENT,
                    course=course,
                )
                cc_node_map[i] = node
                created_nodes["course_contents"].append(
                    {
                        "id": node.id,
                        "name": node.name,
                    }
                )

        # Create course outcome nodes
        co_node_map = {}  # index -> Node
        for i, co in enumerate(course_outcomes):
            name = co.get("name", "").strip()
            if not name:
                continue

            # Check if node already exists
            existing = Node.objects.filter(
                name=name, layer=LayerChoices.COURSE_OUTCOME, course=course
            ).first()

            if existing:
                co_node_map[i] = existing
            else:
                node = Node.objects.create(
                    name=name,
                    layer=LayerChoices.COURSE_OUTCOME,
                    course=course,
                )
                co_node_map[i] = node
                created_nodes["course_outcomes"].append(
                    {
                        "id": node.id,
                        "name": node.name,
                    }
                )

        # Create relations (CC -> CO)
        for rel in relations:
            ci = rel.get("content_index")
            oi = rel.get("outcome_index")
            strength = rel.get("strength", 3)

            if ci not in cc_node_map or oi not in co_node_map:
                continue

            cc_node = cc_node_map[ci]
            co_node = co_node_map[oi]

            # Check if relation already exists
            existing_rel = Relation.objects.filter(
                node1=cc_node,
                node2=co_node,
            ).first()

            if existing_rel:
                # Update weight if different
                if existing_rel.weight != strength:
                    existing_rel.weight = strength
                    existing_rel.save(update_fields=["weight"])
            else:
                try:
                    relation = Relation.objects.create(
                        node1=cc_node,
                        node2=co_node,
                        weight=min(5, max(1, int(strength))),
                    )
                    created_relations.append(
                        {
                            "id": relation.id,
                            "from": cc_node.name,
                            "to": co_node.name,
                            "weight": relation.weight,
                        }
                    )
                except IntegrityError:
                    # Relation already exists, skip
                    pass

        update_all_node_scores()
        return Response(
            {
                "message": "Syllabus import applied successfully.",
                "created_nodes": created_nodes,
                "created_relations": created_relations,
            },
            status=status.HTTP_201_CREATED,
        )


class ClearCourseNodes(APIView):
    """POST /api/outcomegraph/clear_course_nodes/

    Delete all course content and course outcome nodes for a specific course.
    This also removes all relations connected to those nodes.

    Body: {"course_id": UUID}
    """

    permission_classes = [IsAuthenticated]

    def post(self, request):
        course_id = request.data.get("course_id")

        if not course_id:
            return Response(
                {"detail": "course_id is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        course, error = get_course_or_error(request.user, course_id)
        if error:
            return error

        # Delete all course content and course outcome nodes for this course
        # Relations are automatically deleted via CASCADE
        deleted_cc = Node.objects.filter(
            course=course, layer=LayerChoices.COURSE_CONTENT
        ).delete()

        deleted_co = Node.objects.filter(
            course=course, layer=LayerChoices.COURSE_OUTCOME
        ).delete()

        update_all_node_scores()
        return Response(
            {
                "message": "Course nodes cleared successfully.",
                "deleted_course_contents": deleted_cc[0],
                "deleted_course_outcomes": deleted_co[0],
            },
            status=status.HTTP_200_OK,
        )


class StudentReportCard(APIView):
    """GET /api/outcomegraph/student_report_card/?student_id=XXX&courseId=...
    Generates and returns a PDF report card for the given student or all-student averages.
    """

    permission_classes = [IsAuthenticated]

    def get(self, request):
        from datetime import date
        import io
        import re

        from django.http import HttpResponse
        from reportlab.lib import colors
        from reportlab.lib.pagesizes import A4
        from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
        from reportlab.lib.units import cm
        from reportlab.platypus import (
            Paragraph,
            SimpleDocTemplate,
            Spacer,
            Table,
            TableStyle,
        )

        from outcomes.models import Student, StudentGrade

        from .services import compute_student_results

        student_id = request.query_params.get("student_id")
        course_id = request.query_params.get("courseId")

        if not student_id:
            return Response(
                {"detail": "student_id is required"},
                status=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )

        from outcomes.views import _normalize_student_id

        student_id = _normalize_student_id(student_id)

        if course_id:
            _, error = get_course_or_error(request.user, course_id)
            if error:
                return error
        allowed_ids = _scope(request.user, course_id)

        results = compute_student_results(
            student_id=student_id, course_id=course_id, allowed_course_ids=allowed_ids
        )

        normalized_student_id = str(student_id).strip().lower()
        is_average = normalized_student_id in {
            "__all__",
            "all",
            "*",
            "__average__",
            "average",
        }

        if is_average:
            full_name = "All Students (Average)"
            email = "—"
            display_student_id = "—"
        else:
            student_obj = Student.objects.filter(student_id=student_id).first()
            if student_obj and allowed_ids is not None:
                has_grades = StudentGrade.objects.filter(
                    student_id=student_id, node__course_id__in=allowed_ids
                ).exists()
                student_obj = student_obj if has_grades else None
            full_name = (
                f"{student_obj.first_name} {student_obj.last_name}".strip()
                if student_obj
                else ""
            )
            email = (student_obj.email if student_obj else "") or "—"
            display_student_id = student_id

        buffer = io.BytesIO()
        doc = SimpleDocTemplate(
            buffer,
            pagesize=A4,
            rightMargin=2 * cm,
            leftMargin=2 * cm,
            topMargin=2 * cm,
            bottomMargin=2 * cm,
        )

        styles = getSampleStyleSheet()
        story = []

        # Determine Title
        if course_id:
            title_text = (
                "Course Report Card" if is_average else "Student Course Report Card"
            )
        else:
            title_text = (
                "Program Report Card" if is_average else "Student Program Report Card"
            )

        story.append(Paragraph(title_text, styles["Title"]))
        story.append(Spacer(1, 0.4 * cm))

        # Student info table
        info_cell_style = ParagraphStyle(
            "InfoCell", parent=styles["Normal"], fontSize=10, leading=12
        )

        info_data = [
            ["Student ID:", display_student_id],
            ["Name:", full_name or "—"],
            ["Email:", email],
            ["Date:", str(date.today())],
        ]
        if course_id:
            course_obj = Program.objects.filter(pk=course_id).first()
            info_data.insert(
                2,
                [
                    "Course:",
                    f"{course_obj.name} ({course_obj.code})"
                    if (course_obj and course_obj.code)
                    else (course_obj.name if course_obj else course_id),
                ],
            )
        info_data = [
            [label, Paragraph(str(value), info_cell_style)]
            for label, value in info_data
        ]

        info_table = Table(info_data, colWidths=[4 * cm, 12.5 * cm])
        info_table.setStyle(
            TableStyle(
                [
                    ("FONTNAME", (0, 0), (0, -1), "Helvetica-Bold"),
                    ("FONTSIZE", (0, 0), (-1, -1), 10),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                ]
            )
        )
        story.append(info_table)
        story.append(Spacer(1, 0.6 * cm))

        cell_style = ParagraphStyle(
            "TableCell",
            parent=styles["Normal"],
            fontSize=9,
            leading=11,
        )
        header_style = ParagraphStyle(
            "TableHeader",
            parent=styles["Normal"],
            fontSize=9,
            leading=11,
            textColor=colors.white,
            fontName="Helvetica-Bold",
        )

        def make_section(title, rows, col_headers, score_col_index):
            story.append(Paragraph(title, styles["Heading2"]))
            story.append(Spacer(1, 0.2 * cm))
            if not rows:
                story.append(Paragraph("No data available.", styles["Normal"]))
                story.append(Spacer(1, 0.4 * cm))
                return

            table_data = [[Paragraph(h, header_style) for h in col_headers]]
            for row in rows:
                score = (
                    row.get("student_grade")
                    if row.get("student_grade") is not None
                    else row.get("calculated_score")
                )
                if score is not None:
                    score_str = f"{score:.1f}"
                    status_str = "Pass" if score >= 50 else "Fail"
                else:
                    score_str = "N/A"
                    status_str = "N/A"
                table_data.append(
                    [Paragraph(row["name"], cell_style), score_str, status_str]
                )

            col_widths = [10.5 * cm, 3 * cm, 3 * cm]
            t = Table(table_data, colWidths=col_widths)
            row_colors = []
            for i, row in enumerate(table_data[1:], start=1):
                if row[2] == "Pass":
                    bg = colors.HexColor("#e8f5e9")
                elif row[2] == "Fail":
                    bg = colors.HexColor("#ffebee")
                else:
                    bg = colors.white
                row_colors.append(("BACKGROUND", (0, i), (-1, i), bg))

            t.setStyle(
                TableStyle(
                    [
                        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1565c0")),
                        ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                        ("FONTSIZE", (0, 0), (-1, -1), 9),
                        ("ALIGN", (1, 0), (-1, -1), "CENTER"),
                        ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#cccccc")),
                        (
                            "ROWBACKGROUNDS",
                            (0, 1),
                            (-1, -1),
                            [colors.white, colors.HexColor("#f5f5f5")],
                        ),
                        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                        ("TOPPADDING", (0, 0), (-1, -1), 5),
                        *row_colors,
                    ]
                )
            )
            story.append(t)
            story.append(Spacer(1, 0.6 * cm))

        # Render sections based on type of report
        if not course_id:
            # --- Program Report Card Layout (no AS, PO first, LO tables grouped by course) ---
            # 1. Program Outcomes (PO)
            make_section(
                "Program Outcomes (PO)",
                results.get("program_outcomes", []),
                ["Program Outcome", "Score", "Status"],
                1,
            )

            # 2. Learning Outcomes (LO) grouped by course
            from collections import defaultdict

            courses_map = {c.code: c.name for c in Program.objects.all() if c.code}
            lo_by_course = defaultdict(list)
            for lo in results.get("learning_outcomes", []):
                code = lo.get("course_code") or "Other"
                lo_by_course[code].append(lo)

            for code in sorted(lo_by_course.keys()):
                course_name = courses_map.get(code)
                section_title = (
                    f"Learning Outcomes (LO) - {course_name} ({code})"
                    if course_name
                    else f"Learning Outcomes (LO) - {code}"
                )
                make_section(
                    section_title,
                    lo_by_course[code],
                    ["Learning Outcome", "Score", "Status"],
                    1,
                )
        else:
            # --- Course-Specific Report Card Layout (AS -> LO -> PO, filtered PO) ---
            # 1. Assessment Components (AS)
            make_section(
                "Assessment Components (AS)",
                results.get("course_contents", []),
                ["Assessment Component", "Score", "Status"],
                1,
            )

            # 2. Learning Outcomes (LO)
            make_section(
                "Learning Outcomes (LO)",
                results.get("learning_outcomes", []),
                ["Learning Outcome", "Score", "Status"],
                1,
            )

            # 3. Program Outcomes (PO) - filtered to only show outcomes with a score (i.e. connected to the course)
            pos = results.get("program_outcomes", [])
            pos_filtered = [p for p in pos if p.get("calculated_score") is not None]
            make_section(
                "Program Outcomes (PO)",
                pos_filtered,
                ["Program Outcome", "Score", "Status"],
                1,
            )

        doc.build(story)
        buffer.seek(0)

        if is_average:
            filename = (
                f"course_report_card_{course_id}.pdf"
                if course_id
                else "program_report_card.pdf"
            )
        else:
            safe_id = re.sub(r"[^a-zA-Z0-9_-]", "_", student_id)
            filename = f"report_card_{safe_id}.pdf"

        response = HttpResponse(buffer.read(), content_type="application/pdf")
        response["Content-Disposition"] = f'attachment; filename="{filename}"'
        return response


def _compute_class_averages(course_id=None):
    """Return {assessment name: average grade} from stored student grades.

    Without a course, grades of assessments that share a name across courses
    are averaged together.
    """
    from django.db.models import Avg

    from outcomes.models import StudentGrade

    from .models import LayerChoices

    grades = StudentGrade.objects.filter(node__layer=LayerChoices.COURSE_CONTENT)
    if course_id:
        grades = grades.filter(node__course_id=course_id)
    rows = grades.values("node__name").annotate(avg=Avg("score"))
    return {row["node__name"]: row["avg"] for row in rows}


def _make_pdf_section(story, styles, title, rows, col_headers):
    from reportlab.lib import colors
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib.units import cm
    from reportlab.platypus import Paragraph, Spacer, Table, TableStyle

    story.append(Paragraph(title, styles["Heading2"]))
    story.append(Spacer(1, 0.2 * cm))
    if not rows:
        story.append(Paragraph("No data available.", styles["Normal"]))
        story.append(Spacer(1, 0.4 * cm))
        return

    cell_style = ParagraphStyle(
        "TableCell", parent=styles["Normal"], fontSize=9, leading=11
    )
    header_style = ParagraphStyle(
        "TableHeader",
        parent=styles["Normal"],
        fontSize=9,
        leading=11,
        textColor=colors.white,
        fontName="Helvetica-Bold",
    )

    table_data = [[Paragraph(h, header_style) for h in col_headers]]
    for row in rows:
        score = row.get("student_grade") or row.get("calculated_score") or 0
        score_str = f"{score:.1f}" if score is not None else "—"
        table_data.append([Paragraph(row["name"], cell_style), score_str])

    col_widths = [12.5 * cm, 4 * cm]
    t = Table(table_data, colWidths=col_widths)
    t.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1565c0")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 9),
                ("ALIGN", (1, 0), (-1, -1), "CENTER"),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#cccccc")),
                (
                    "ROWBACKGROUNDS",
                    (0, 1),
                    (-1, -1),
                    [colors.white, colors.HexColor("#f5f5f5")],
                ),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    story.append(t)
    story.append(Spacer(1, 0.6 * cm))


class ProgramReportCard(APIView):
    """GET /api/outcomegraph/program_report_card/
    Generates a PDF program report card showing all-student averages.
    Structure: PO table first, then per-course LO tables. No AS section.
    """

    permission_classes = [IsAuthenticated]

    def get(self, request):
        from collections import defaultdict
        from datetime import date

        from django.http import HttpResponse
        from reportlab.lib.pagesizes import A4
        from reportlab.lib.styles import getSampleStyleSheet
        from reportlab.lib.units import cm
        from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer

        from .services import compute_student_results

        # Use the same execution path as the graph: request the aggregate
        # calculations via compute_student_results with the synthetic "__all__"
        # student id and NO override_grades. This ensures the Program Report
        # Card uses the same data source (Node.score fallback) and logic as
        # the graph UI.
        results = compute_student_results(
            student_id="__all__",
            course_id=None,
            allowed_course_ids=accessible_course_ids(request.user),
        )

        buffer = io.BytesIO()
        doc = SimpleDocTemplate(
            buffer,
            pagesize=A4,
            rightMargin=2 * cm,
            leftMargin=2 * cm,
            topMargin=2 * cm,
            bottomMargin=2 * cm,
        )

        styles = getSampleStyleSheet()
        story = []

        story.append(Paragraph("Program Report Card", styles["Title"]))
        story.append(Spacer(1, 0.3 * cm))
        story.append(Paragraph(f"Date: {date.today()}", styles["Normal"]))
        story.append(Spacer(1, 0.6 * cm))

        # 1. Program Outcomes table
        _make_pdf_section(
            story,
            styles,
            "Program Outcomes (PO) — Class Average",
            results.get("program_outcomes", []),
            ["Program Outcome", "Average Score"],
        )

        # 2. Per-course LO tables
        lo_by_course = defaultdict(list)
        for lo in results.get("learning_outcomes", []):
            course_code = lo.get("course_code") or "Unknown"
            lo_by_course[course_code].append(lo)

        for course_code in sorted(lo_by_course.keys()):
            _make_pdf_section(
                story,
                styles,
                f"Learning Outcomes (LO) — {course_code}",
                lo_by_course[course_code],
                ["Learning Outcome", "Average Score"],
            )

        doc.build(story)
        buffer.seek(0)

        response = HttpResponse(buffer.read(), content_type="application/pdf")
        response["Content-Disposition"] = (
            'attachment; filename="program_report_card.pdf"'
        )
        return response


class CourseReportCard(APIView):
    """GET /api/outcomegraph/course_report_card/?courseId=...
    Generates a PDF course report card showing class averages for AS, LO, and PO.
    """

    permission_classes = [IsAuthenticated]

    def get(self, request):
        from datetime import date

        from django.http import HttpResponse
        from reportlab.lib.pagesizes import A4
        from reportlab.lib.styles import getSampleStyleSheet
        from reportlab.lib.units import cm
        from reportlab.platypus import (
            Paragraph,
            SimpleDocTemplate,
            Spacer,
            Table,
            TableStyle,
        )

        course_id = request.query_params.get("courseId")
        if not course_id:
            return Response(
                {"detail": "courseId is required"},
                status=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )

        course_obj, error = get_course_or_error(request.user, course_id)
        if error:
            return error

        averages = _compute_class_averages(course_id=course_id)
        from .services import compute_student_results

        results = compute_student_results(
            student_id="__average__",
            course_id=course_id,
            override_grades=averages,
        )

        buffer = io.BytesIO()
        doc = SimpleDocTemplate(
            buffer,
            pagesize=A4,
            rightMargin=2 * cm,
            leftMargin=2 * cm,
            topMargin=2 * cm,
            bottomMargin=2 * cm,
        )

        styles = getSampleStyleSheet()
        story = []

        story.append(Paragraph("Course Report Card", styles["Title"]))
        story.append(Spacer(1, 0.3 * cm))

        info_data = [
            ["Course:", f"{course_obj.code or ''} — {course_obj.name}"],
            ["Date:", str(date.today())],
        ]
        info_table = Table(info_data, colWidths=[4 * cm, 13 * cm])
        info_table.setStyle(
            TableStyle(
                [
                    ("FONTNAME", (0, 0), (0, -1), "Helvetica-Bold"),
                    ("FONTSIZE", (0, 0), (-1, -1), 10),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                ]
            )
        )
        story.append(info_table)
        story.append(Spacer(1, 0.6 * cm))

        _make_pdf_section(
            story,
            styles,
            "Assessment Components (AS) — Class Average",
            results.get("course_contents", []),
            ["Assessment Component", "Average Score"],
        )
        _make_pdf_section(
            story,
            styles,
            "Learning Outcomes (LO) — Class Average",
            results.get("learning_outcomes", []),
            ["Learning Outcome", "Average Score"],
        )
        _make_pdf_section(
            story,
            styles,
            "Program Outcomes (PO) — Class Average",
            results.get("program_outcomes", []),
            ["Program Outcome", "Average Score"],
        )

        doc.build(story)
        buffer.seek(0)

        safe_code = re.sub(r"[^a-zA-Z0-9_-]", "_", course_obj.code or course_id)
        filename = f"course_report_card_{safe_code}.pdf"
        response = HttpResponse(buffer.read(), content_type="application/pdf")
        response["Content-Disposition"] = f'attachment; filename="{filename}"'
        return response
