from typing import Any, Dict, List, Optional

from outcomes.models import StudentGrade
from programs.models import Program

from .models import LayerChoices, Node, Relation


def get_full_graph(course_id: Optional[str] = None, user: Any = None) -> Dict[str, Any]:
    """Retrieve all nodes and relations, optionally filtered by course."""
    # Program outcomes are ALWAYS included (they have course=None)
    program_outcome_nodes = list(
        Node.objects.filter(layer=LayerChoices.PROGRAM_OUTCOME).only(
            "id", "name", "layer", "course_id"
        )
    )

    # Filter course-specific nodes
    if course_id:
        # Verify course exists
        course = Program.objects.get(pk=course_id)
        course_specific_nodes = list(
            Node.objects.filter(course=course)
            .exclude(layer=LayerChoices.PROGRAM_OUTCOME)
            .only("id", "name", "layer", "course_id")
        )
    else:
        # Global view: filter by user if provided
        qs = Node.objects.exclude(layer=LayerChoices.PROGRAM_OUTCOME)
        if user and user.role == "lecturer":
            # Lecturers only see their own courses
            qs = qs.filter(course__lecturer=user)

        course_specific_nodes = list(qs.only("id", "name", "layer", "course_id"))

    # Combine all nodes
    nodes = course_specific_nodes + program_outcome_nodes
    node_ids = [n.id for n in nodes]

    # Get relations between these nodes
    rels = list(
        Relation.objects.filter(node1_id__in=node_ids, node2_id__in=node_ids).only(
            "id", "node1_id", "node2_id", "weight"
        )
    )

    rel_map = {n.id: [] for n in nodes}
    for r in rels:
        stub = {
            "node1_id": r.node1_id,
            "node2_id": r.node2_id,
            "relation_id": r.id,
            "weight": r.weight,
        }
        if r.node1_id in rel_map:
            rel_map[r.node1_id].append(stub)
        if r.node2_id in rel_map:
            rel_map[r.node2_id].append(stub)

    cc, co, po = [], [], []
    for n in nodes:
        pack = {
            "id": n.id,
            "name": n.name,
            "relations": rel_map.get(n.id, []),
        }
        if n.course_id:
            pack["course_id"] = str(n.course_id)
            pack["course_name"] = n.course.name if n.course else "Unknown"
            pack["course_code"] = n.course.code if n.course else ""

        # Include score if present
        if hasattr(n, "score") and n.score is not None:
            pack["score"] = float(n.score)

        if n.layer == LayerChoices.COURSE_CONTENT:
            cc.append(pack)
        elif n.layer == LayerChoices.COURSE_OUTCOME:
            co.append(pack)
        else:
            po.append(pack)

    return {
        "course_contents": cc,
        "course_outcomes": co,
        "program_outcomes": po,
    }


def compute_student_results(
    student_id: Optional[str],
    course_id: Optional[str] = None,
    # Optional override for grades { "cc_name": score }
    override_grades: Optional[Dict[str, float]] = None,
    allowed_course_ids: Optional[List[Any]] = None,
) -> Dict[str, List[Dict[str, Any]]]:
    """Compute a student's scores for assessments, course outcomes, and program outcomes.

    A node's score is the weighted mean of the inputs that have a score; an
    outcome with no scored input has no score (None). Each outcome also reports
    its coverage: the share of its incoming edge weight whose source has a score.

    allowed_course_ids restricts a program-wide computation to those courses.

    Returns a dict with keys: course_contents, learning_outcomes, program_outcomes.
    """
    # Synthetic ids used by the UI (class-level view) select the aggregate mode.
    normalized_student_id = str(student_id or "").strip().lower()
    aggregate_mode = normalized_student_id in {
        "__all__",
        "all",
        "*",
        "__average__",
        "average",
    }

    nodes = Node.objects.select_related("course")
    if course_id:
        course_filter = {"course_id": course_id}
    elif allowed_course_ids is not None:
        course_filter = {"course_id__in": allowed_course_ids}
    else:
        course_filter = {}
    cc_nodes = list(nodes.filter(layer=LayerChoices.COURSE_CONTENT, **course_filter))
    co_nodes = list(nodes.filter(layer=LayerChoices.COURSE_OUTCOME, **course_filter))
    po_nodes = list(nodes.filter(layer=LayerChoices.PROGRAM_OUTCOME))

    cc_ids = {n.id for n in cc_nodes}
    co_ids = {n.id for n in co_nodes}

    # Incoming edges per target, restricted to sources inside this view.
    incoming: Dict[int, List[tuple]] = {}
    edges = Relation.objects.filter(
        node2__layer__in=[LayerChoices.COURSE_OUTCOME, LayerChoices.PROGRAM_OUTCOME]
    ).values_list("node1_id", "node2_id", "weight", "node2__layer")
    for source, target, weight, layer in edges:
        allowed = cc_ids if layer == LayerChoices.COURSE_OUTCOME else co_ids
        if source in allowed:
            incoming.setdefault(target, []).append((source, weight))

    # Grades of one student, by assessment node, in a single query.
    stored: Dict[int, float] = {}
    if student_id and not aggregate_mode:
        from outcomes.views import _normalize_student_id

        stored = dict(
            StudentGrade.objects.filter(
                student_id=_normalize_student_id(student_id),
                node__layer=LayerChoices.COURSE_CONTENT,
                **{f"node__{k}": v for k, v in course_filter.items()},
            ).values_list("node_id", "score")
        )

    override_by_name = {k.lower(): v for k, v in (override_grades or {}).items()}
    cc_grades: Dict[int, Optional[float]] = {}
    for n in cc_nodes:
        override = (override_grades or {}).get(n.name)
        if override is None:
            override = override_by_name.get(n.name.lower())
        if override is not None:
            cc_grades[n.id] = float(override)
        elif student_id and not aggregate_mode:
            cc_grades[n.id] = stored.get(n.id)
        else:
            cc_grades[n.id] = float(n.score) if n.score is not None else None

    def weighted_mean(target_id, scores):
        weighted_sum = total_weight = scored_weight = 0.0
        for source, weight in incoming.get(target_id, []):
            total_weight += weight
            score = scores.get(source)
            if score is not None:
                weighted_sum += score * weight
                scored_weight += weight
        if scored_weight > 0:
            return weighted_sum / scored_weight, scored_weight / total_weight
        return None, (0.0 if total_weight > 0 else None)

    co_scores: Dict[int, Optional[float]] = {}
    co_coverage: Dict[int, Optional[float]] = {}
    for n in co_nodes:
        co_scores[n.id], co_coverage[n.id] = weighted_mean(n.id, cc_grades)

    po_scores: Dict[int, Optional[float]] = {}
    po_coverage: Dict[int, Optional[float]] = {}
    for n in po_nodes:
        po_scores[n.id], po_coverage[n.id] = weighted_mean(n.id, co_scores)

    def outcome_entries(outcome_nodes, scores, coverage):
        return [
            {
                "id": n.id,
                "name": n.name,
                "calculated_score": (
                    round(scores[n.id], 2) if scores[n.id] is not None else None
                ),
                "coverage": (
                    round(coverage[n.id], 3) if coverage[n.id] is not None else None
                ),
                "course_code": n.course.code if n.course else "",
            }
            for n in outcome_nodes
        ]

    return {
        "course_contents": [
            {
                "id": n.id,
                "name": n.name,
                "student_grade": cc_grades.get(n.id),
                "course_code": n.course.code if n.course else "",
            }
            for n in cc_nodes
        ],
        "learning_outcomes": outcome_entries(co_nodes, co_scores, co_coverage),
        "program_outcomes": outcome_entries(po_nodes, po_scores, po_coverage),
    }


def update_all_node_scores():
    """Recalculate average scores for all Course Outcomes and Program Outcomes
    and persist them to the Node.score field in the database.
    """
    # Calculate scores based on the "__all__" average student ID
    results = compute_student_results(student_id="__all__", course_id=None)

    # Persist Learning Outcome scores
    for co in results.get("learning_outcomes", []):
        Node.objects.filter(pk=co["id"]).update(score=co["calculated_score"])

    # Persist Program Outcome scores
    for po in results.get("program_outcomes", []):
        Node.objects.filter(pk=po["id"]).update(score=po["calculated_score"])
