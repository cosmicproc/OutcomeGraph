import io
import json
import logging
import math
import re

import pandas as pd
from django.conf import settings
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from outcomegraph.models import LayerChoices, Node
from outcomegraph.services import compute_student_results

from programs.permissions import accessible_course_ids, get_course_or_error

from .models import Student, StudentGrade

logger = logging.getLogger(__name__)


def calculate_average_student(data):
    """Calculates the average grades for all students from a list of records."""
    if not data:
        return {}
    df = pd.DataFrame(data)
    df = df.drop(columns=["student_id"], errors="ignore")
    # Coerce numerics; mean() naturally ignores NaNs.
    numeric_df = df.apply(pd.to_numeric, errors="coerce")
    average_grades = numeric_df.mean(numeric_only=True).to_dict()
    return {"student_id": "average", **average_grades}


def _sanitize_for_json(value):
    """Convert NaN/Inf values recursively to None so API responses are valid JSON."""
    if isinstance(value, dict):
        return {k: _sanitize_for_json(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_sanitize_for_json(v) for v in value]
    if isinstance(value, float) and not math.isfinite(value):
        return None
    return value


def _is_number(val):
    try:
        parsed = float(val)
        if pd.isna(parsed):
            return False
        return True
    except Exception:
        return False


def _should_ignore_header(name: str) -> bool:
    """Helper to determine if a column header should be ignored.

    Checks both raw Turkish names and their normalized (ASCII-only) forms, because
    the column may have already been passed through _normalize_header() before this
    function is called (Turkish chars like ı/ç/ş are stripped to _ by re.sub).
    """
    n = (name or "").strip().lower()
    if not n:
        return True
    if n == "student_id":
        return True

    # Raw prefixes – catch un-normalized Turkish column names
    raw_prefixes = (
        "no_",
        "adı",
        "soyadı",
        "snf_",
        "snf",
        "girme durum",
        "harf notu",
        "harf",
    )
    if any(n.startswith(p) for p in raw_prefixes):
        return True

    # Normalized prefixes – catch already-normalized names such as those produced
    # by _normalize_dataframe_columns() where Turkish special characters are replaced
    # with underscores (e.g. "Adı_0833ab" → "ad_0833ab", "HBN_0833ab" → "hbn_0833ab").
    n_norm = re.sub(r"[^a-z0-9]+", "_", n).strip("_")
    normalized_prefixes = (
        "no_",  # No / Numara – student number
        "ad_",  # Adı – student first name
        "soyad",  # Soyadı – student last name
        "snf",  # Sınıf – class/year level
        "hbn",  # Harf Başarı Notu – letter grade (output, not input)
        "b_t_",  # B/T ratio column (non-assessment)
        "giris_",  # Giriş Durumu – entrance/attendance status
        "giri_",  # Giriş Durumu variant (ş → _)
        "gecme_",  # Geçme Durumu – pass/fail status
        "ge_me_",  # Geçme Durumu variant (ç → _)
        "harf_",  # Harf notu – letter grade column
    )
    return any(n_norm.startswith(p) for p in normalized_prefixes)


def _is_student_id_header(name: str) -> bool:
    """Accept common student id header variants from uploaded files."""
    normalized = re.sub(r"[^a-z0-9]+", "_", str(name or "").strip().lower()).strip("_")
    return normalized in {"student_id", "studentid"}


def _normalize_header(name: str) -> str:
    """Normalize header names for consistent CSV/Excel processing."""
    n = re.sub(r"[^a-z0-9]+", "_", str(name or "").strip().lower()).strip("_")
    return "student_id" if _is_student_id_header(name) else n


def _normalize_student_id(value) -> str:
    """Normalize student id values so numeric IDs like 200401038.0 compare correctly."""
    s = str(value or "").strip()
    if not s or s.lower() == "nan":
        return ""
    if re.fullmatch(r"\d+\.0+", s):
        s = s.split(".", 1)[0]
    # Strip parenthesized single letters like (A) or (G) case-insensitively
    s = re.sub(r"^\([a-zA-Z]\)\s*", "", s)
    # Strip leading single-letter prefixes like A or G followed by digits
    s = re.sub(r"^[a-zA-Z]\s*(?=\d)", "", s)
    return s


def _normalize_dataframe_columns(df: pd.DataFrame) -> pd.DataFrame:
    """Normalize DataFrame columns and prevent collisions after normalization."""
    seen = {}
    renamed = []
    for col in df.columns:
        base = _normalize_header(col)
        if not base:
            base = "column"
        count = seen.get(base, 0)
        seen[base] = count + 1
        renamed.append(base if count == 0 else f"{base}_{count + 1}")
    df = df.copy()
    df.columns = renamed
    return df


def _resolve_assessment_nodes(column_name: str, course=None, allowed_course_ids=None):
    """Return the assessment nodes that an upload column provides grades for.

    A column matches by exact name, then by normalized name, then by substring,
    and the best match tier wins. Within a course a column maps to one node, and
    a missing node is created. Without a course, a column maps to every node in
    the winning tier across the allowed courses (all courses when None) and
    nothing is created.
    """
    key = str(column_name or "").strip()
    normalized = _normalize_header(key)
    nodes = Node.objects.filter(layer=LayerChoices.COURSE_CONTENT)
    if course is not None:
        nodes = nodes.filter(course=course)
    elif allowed_course_ids is not None:
        nodes = nodes.filter(course_id__in=allowed_course_ids)
    candidates = list(nodes)

    tiers = (
        [n for n in candidates if n.name.lower() == key.lower()],
        [n for n in candidates if _normalize_header(n.name) == normalized],
        [
            n
            for n in candidates
            if normalized
            and (
                normalized in _normalize_header(n.name)
                or _normalize_header(n.name) in normalized
            )
        ],
    )
    for matched in tiers:
        if matched:
            return matched[:1] if course is not None else matched

    if course is not None and key:
        return [
            Node.objects.create(
                name=key, layer=LayerChoices.COURSE_CONTENT, course=course
            )
        ]
    return []


def _extract_student_metadata(row: dict):
    """Attempt to find name and email in the row."""
    first_name = ""
    last_name = ""
    email = ""

    for k, v in row.items():
        k_lower = str(k).lower().strip()
        v_str = str(v).strip()

        # Name matching
        if k_lower.startswith(("adı", "adi", "first_name", "first name")):
            first_name = v_str
        elif k_lower.startswith(("soyadı", "soyadi", "last_name", "last name")):
            last_name = v_str
        elif k_lower in ("name", "ad soyad", "isim"):
            # Split if possible
            parts = v_str.split(None, 1)
            first_name = parts[0] if parts else ""
            last_name = parts[1] if len(parts) > 1 else ""

        # Email matching
        if (
            "email" in k_lower
            or "e-mail" in k_lower
            or "eposta" in k_lower
            or "e_posta" in k_lower
        ):
            email = v_str

    return first_name, last_name, email


def _smart_read_df(df: pd.DataFrame) -> pd.DataFrame:
    """If headers look like Unnamed, try to find them in the first non-empty row."""
    if df.empty:
        return df

    # If all headers are Unnamed, it's likely leading empty rows
    if all(str(c).startswith("Unnamed:") for c in df.columns):
        df_no_leading_nan = df.dropna(how="all")
        if not df_no_leading_nan.empty:
            new_headers = df_no_leading_nan.iloc[0]
            df_final = df_no_leading_nan.iloc[1:].copy()
            df_final.columns = new_headers
            # Clean up headers - handle potential NaN or duplicates
            clean_headers = []
            seen = {}
            for i, c in enumerate(df_final.columns):
                base = str(c).strip() if pd.notna(c) else f"column_{i}"
                if not base:
                    base = f"column_{i}"
                count = seen.get(base, 0)
                seen[base] = count + 1
                clean_headers.append(base if count == 0 else f"{base}_{count}")
            df_final.columns = clean_headers
            return df_final

    return df


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def upload_grades(request):
    """
    Handles file upload (CSV or Excel) or a JSON body.
    Stores every student's grades as StudentGrade rows linked to assessment nodes
    and returns calculated outcomes.
    """
    course_id = request.data.get("course_id") or request.query_params.get("course_id")
    course_obj = None
    if course_id:
        course_obj, error = get_course_or_error(request.user, course_id)
        if error:
            return error
    allowed_ids = None if course_id else accessible_course_ids(request.user)

    try:
        values = {}
        mode = "average"
        student_id = None
        data = []

        # File upload
        if request.FILES.get("file"):
            uploaded_file = request.FILES["file"]
            name = uploaded_file.name.lower()

            if uploaded_file.size > settings.MAX_UPLOAD_BYTES:
                return Response({"error": "The file is too large."}, status=413)

            if name.endswith((".xlsx", ".xls")):
                df = pd.read_excel(uploaded_file)
            elif name.endswith(".csv"):
                # Handle bytes-like error for csv sniffing
                decoded_file = io.StringIO(
                    uploaded_file.read().decode("utf-8", errors="replace")
                )
                df = pd.read_csv(decoded_file, sep=r"[;,]", engine="python")
            else:
                return Response(
                    {"error": "Please upload a valid CSV or Excel file."}, status=400
                )

            if len(df) > settings.MAX_UPLOAD_ROWS:
                return Response({"error": "The file has too many rows."}, status=413)

            # Fix headers if they are all Unnamed (leading empty rows)
            df = _smart_read_df(df)

            # Standardize all column names for both CSV and Excel uploads.
            df = _normalize_dataframe_columns(df)

            # Apply UI mapping if provided
            mapping_str = request.data.get("mapping")
            if mapping_str:
                try:
                    frontend_mapping = json.loads(mapping_str)
                    # frontend_mapping maps { "Component Name" -> "CSV Column Header" }
                    # We want to reverse it to rename columns in Pandas: { "CSV Column Header" -> "Component Name" }
                    rename_map = {
                        csv_col: comp
                        for comp, csv_col in frontend_mapping.items()
                        if csv_col
                    }
                    df.rename(columns=rename_map, inplace=True)
                except (ValueError, AttributeError):
                    return Response(
                        {"error": "The column mapping is invalid."}, status=400
                    )

            mode = request.data.get("mode", "average")

            if mode == "preview":
                # Return normalized headers for UI mapping selection
                preview_data = df.fillna("").astype(str).to_dict(orient="records")
                return Response(
                    {"headers": [str(c) for c in df.columns], "rows": preview_data},
                    status=200,
                )

            student_id = request.data.get("student_id")
            data = df.to_dict(orient="records")

            # Persist every student's grades so filtering works without re-uploading.
            node_cache = {}
            for row in data:
                sid = _normalize_student_id(row.get("student_id"))
                if not sid:
                    continue

                fname, lname, email = _extract_student_metadata(row)
                Student.objects.update_or_create(
                    student_id=sid,
                    defaults={"first_name": fname, "last_name": lname, "email": email},
                )

                for col, val in row.items():
                    if _should_ignore_header(col) or not _is_number(val):
                        continue
                    if col not in node_cache:
                        node_cache[col] = _resolve_assessment_nodes(
                            col, course_obj, allowed_ids
                        )
                    for node in node_cache[col]:
                        StudentGrade.objects.update_or_create(
                            student_id=sid,
                            node=node,
                            defaults={"score": float(val)},
                        )

            # Single-student mode
            if mode == "student" and student_id:
                # Find the specific student's row
                target_student_id = _normalize_student_id(student_id)
                rows = [
                    r
                    for r in data
                    if _normalize_student_id(r.get("student_id")) == target_student_id
                ]
                if not rows:
                    return Response(
                        {"error": "Student ID not found in file."}, status=422
                    )

                # Merge duplicate student rows by taking the latest valid numeric value per column.
                for row in rows:
                    for k, v in row.items():
                        if not _should_ignore_header(k) and _is_number(v):
                            values[k.strip()] = float(v)

                return Response(
                    {"message": "Student grades saved", "mapped_values": values},
                    status=200,
                )

            # Class-average mode
            else:
                # Drop ignored columns
                cols_to_drop = [c for c in df.columns if _should_ignore_header(c)]
                df_numeric = df.drop(columns=cols_to_drop, errors="ignore")

                # Force numeric; mean() naturally ignores NaNs.
                df_numeric = df_numeric.apply(pd.to_numeric, errors="coerce")
                means = df_numeric.mean().to_dict()
                values = {k.strip(): float(v) for k, v in means.items()}

        # JSON body
        else:
            body = request.data
            if "values" in body:
                try:
                    values = {k: float(v) for k, v in body["values"].items()}
                except (ValueError, TypeError, AttributeError):
                    return Response({"error": "Values must be numbers."}, status=400)
            else:
                return Response(
                    {"error": "No file uploaded or values provided."}, status=400
                )

        # Outcomes are computed on the fly; the client persists node scores via ApplyScores.

        mapping = {k: float(v) for k, v in values.items()}

        # Outcomes come from the graph, computed from the uploaded values, so
        # the response matches what the graph shows once the scores are applied.
        finite = {k: v for k, v in mapping.items() if math.isfinite(v)}
        results = compute_student_results(
            "__all__",
            course_id,
            override_grades=finite,
            allowed_course_ids=allowed_ids,
        )
        course_outcome_scores = {
            o["name"]: o["calculated_score"] for o in results["learning_outcomes"]
        }
        program_outcome_scores = {
            o["name"]: o["calculated_score"] for o in results["program_outcomes"]
        }

        response = {
            "mapped_values": mapping,
            "course_outcomes": course_outcome_scores,
            "program_outcomes": program_outcome_scores,
            # Provide per-student results and class average for the upload test expectations
            "individual_results": data if isinstance(data, list) else [],
            "average_result": calculate_average_student(data)
            if isinstance(data, list)
            else {},
        }

        return Response(_sanitize_for_json(response), status=200)

    except Exception:
        logger.exception("Grade upload failed")
        return Response({"error": "The upload could not be processed."}, status=500)
