"""
Syllabus Import Service
Extracts course contents, course outcomes from syllabus PDFs
using PyMuPDF4LLM for PDF parsing and Google AI Studio (Gemini) for extraction.
"""

import json
import logging
import os
import re
from typing import Any, Dict

# PDF parsing
import fitz  # PyMuPDF
import pymupdf4llm
from openai import OpenAI

logger = logging.getLogger(__name__)

# LLM API configuration - can be overridden via environment variables
# Using Google AI Studio OpenAI-compatible endpoint
LLM_API_URL = os.environ.get(
    "LLM_API_URL", "https://generativelanguage.googleapis.com/v1beta/openai/"
)
LLM_MODEL = os.environ.get("LLM_MODEL", "gemma-4-26b-a4b-it")
LLM_API_KEY = os.environ.get("LLM_API_KEY", "")

# Maximum allowed PDF size (10 MB)
MAX_PDF_SIZE = 10 * 1024 * 1024

# Initialize OpenAI client
_client = None


def get_client() -> OpenAI:
    """Get or initialize the OpenAI client (singleton pattern)."""
    global _client
    if _client is None:
        _client = OpenAI(
            base_url=LLM_API_URL,
            api_key=LLM_API_KEY,
            timeout=60.0,  # Google API is usually fast, 60s is plenty
        )
    return _client


def extract_text_from_pdf(pdf_path: str) -> str:
    """Extract text from PDF using PyMuPDF4LLM."""
    md_text = pymupdf4llm.to_markdown(pdf_path)
    return md_text


def extract_text_from_pdf_bytes(pdf_bytes: bytes) -> str:
    """Extract text from PDF bytes using PyMuPDF4LLM."""
    # Open PDF from bytes using fitz (PyMuPDF) with context manager
    # to ensure proper cleanup even if an exception occurs
    with fitz.open(stream=pdf_bytes, filetype="pdf") as doc:
        md_text = pymupdf4llm.to_markdown(doc)
    return md_text


def build_extraction_prompt(syllabus_text: str) -> str:
    """Build the prompt for the LLM to extract course structure."""
    # Truncate text if too long to fit in context
    # Gemini has huge context, but we keep it reasonable for extraction
    max_chars = 20000
    if len(syllabus_text) > max_chars:
        syllabus_text = syllabus_text[:max_chars] + "\n...[truncated]..."

    prompt = f"""Analyze the following course syllabus and extract structured information.

Extract these two things:

1. Course Contents (CC): These are ONLY the evaluation/assessment methods used to grade students.
   Examples: Midterm Exam, Final Exam, Project, Homework, Quiz, Presentation, Lab Report, Attendance, Participation
   DO NOT include weekly topics, lecture subjects, or chapter names as course contents.

2. Course Outcomes (CO): These are the learning outcomes, learning objectives, or competencies.
   Look for sections titled: "Learning Outcomes", "Course Outcomes", "Learning Objectives", "Course Objectives", "Competencies"
   Extract each item from the list exactly as written.

IMPORTANT RULES:
- Extract text EXACTLY as written in the syllabus, do not modify or rephrase
- DO NOT use markdown formatting (like **bold**, *italics*, etc.) inside the node names. Use plain text only.
- DO NOT include list numbers (e.g., "1.", "a)"), bullets (e.g., "-", "*"), or any prefixes. Start the name directly with the content.

Output ONLY valid JSON in this exact format:
{{
  "course_contents": [
    "Exact name from syllabus"
  ],
  "course_outcomes": [
    "Exact outcome text from syllabus"
  ]
}}

SYLLABUS:
{syllabus_text}

Respond with ONLY the JSON object, no explanation or markdown:"""
    return prompt


def parse_llm_response(response_text: str) -> Dict[str, Any]:
    """Parse the LLM response to extract JSON."""
    if not response_text:
        return {
            "course_contents": [],
            "course_outcomes": [],
            "parse_error": "Empty response from AI service",
        }

    # Clean the text: remove thinking tags and markdown code blocks
    clean_text = re.sub(r"<think>.*?</think>", "", response_text, flags=re.DOTALL)
    clean_text = clean_text.strip()

    if "```" in clean_text:
        # Try to extract content between ```json and ```
        # or just between ``` and ```
        match = re.search(r"```(?:json)?\s*([\s\S]*?)\s*```", clean_text)
        if match:
            clean_text = match.group(1).strip()

    # Try to extract JSON from the response
    # We look for the first '{'
    start_idx = clean_text.find("{")

    if start_idx != -1:
        json_candidate = clean_text[start_idx:]

        # Pre-process candidate string to fix common issues before decoding
        # 1. Trailing commas: [1, 2,] -> [1, 2]
        json_candidate = re.sub(r",\s*([\]}])", r"\1", json_candidate)

        try:
            # Use raw_decode to get the first valid JSON object
            # and ignore everything after it (the "Extra data")
            decoder = json.JSONDecoder()
            obj, _ = decoder.raw_decode(json_candidate)
            return obj
        except json.JSONDecodeError:
            # Truncated or padded responses: retry with everything up to the last brace.
            end_idx = json_candidate.rfind("}")
            if end_idx != -1:
                final_try = json_candidate[: end_idx + 1]
                try:
                    return json.loads(final_try)
                except Exception:
                    pass

            return {
                "course_contents": [],
                "course_outcomes": [],
                "parse_error": "The AI response was not valid JSON.",
            }

    return {
        "course_contents": [],
        "course_outcomes": [],
        "parse_error": "No JSON object found in LLM response",
    }


def extract_syllabus_structure(syllabus_text: str) -> Dict[str, Any]:
    """
    Use LLM API to extract course structure from syllabus text.
    Returns dict with course_contents, course_outcomes.
    """
    prompt = build_extraction_prompt(syllabus_text)

    # Call LLM API using OpenAI client
    try:
        client = get_client()
        response = client.chat.completions.create(
            model=LLM_MODEL,
            messages=[
                {
                    "role": "system",
                    "content": "You are a data extraction expert. You MUST return valid JSON. Do NOT include markdown code blocks or any other text.",
                },
                {"role": "user", "content": prompt},
            ],
            max_tokens=8192,
            temperature=0,
            response_format={"type": "json_object"},
        )

        response_text = response.choices[0].message.content or ""

        if not response_text:
            logger.warning(
                "LLM returned empty content (finish reason: %s)",
                response.choices[0].finish_reason,
            )

    except Exception as e:
        logger.exception("Syllabus extraction request failed")
        error_msg = str(e)
        if "Connection" in error_msg or "connect" in error_msg.lower():
            return {
                "course_contents": [],
                "course_outcomes": [],
                "parse_error": "The AI service is currently unavailable. Please try again later.",
            }
        return {
            "course_contents": [],
            "course_outcomes": [],
            "parse_error": "Failed to analyze the syllabus. Please try again.",
        }

    result = parse_llm_response(response_text)

    if "parse_error" in result:
        logger.warning("LLM response could not be parsed: %s", result["parse_error"])

    # Validate and clean up the result
    result = validate_and_clean_result(result)

    return result


def strip_markdown(text: str) -> str:
    """Remove common markdown characters and leading list markers from text."""
    if not text:
        return ""
    # Remove leading list markers like "1. ", "a) ", "- ", "* "
    # Supports up to 2 characters for numbers/letters (e.g., "10.", "aa)")
    text = re.sub(r"^\s*([0-9a-zA-Z]{1,2}[\.\)]|[\-\*•])\s+", "", text)
    # Remove bold/italic markers
    text = re.sub(r"(\*\*|__|\*|_)", "", text)
    # Remove markdown links [text](url) -> text
    text = re.sub(r"\[([^\]]+)\]\([^\)]+\)", r"\1", text)
    # Remove inline code `code` -> code
    text = re.sub(r"`([^`]+)`", r"\1", text)
    return text.strip()


def validate_and_clean_result(result: Dict[str, Any]) -> Dict[str, Any]:
    """Validate and clean the extracted result."""
    # Ensure required keys exist
    if "course_contents" not in result:
        result["course_contents"] = []
    if "course_outcomes" not in result:
        result["course_outcomes"] = []

    # Clean course contents - handle both string arrays and object arrays
    cleaned_contents = []
    for i, cc in enumerate(result["course_contents"]):
        if isinstance(cc, str):
            # New format: just strings
            name = strip_markdown(cc)
            if name:
                cleaned_contents.append(
                    {
                        "name": name[:255],
                        "index": i,
                    }
                )
        elif isinstance(cc, dict) and "name" in cc:
            # Old format: objects with "name" key
            name = strip_markdown(str(cc["name"]))
            cleaned_contents.append(
                {
                    "name": name[:255],
                    "index": i,
                }
            )
    result["course_contents"] = cleaned_contents

    # Clean course outcomes - handle both string arrays and object arrays
    cleaned_outcomes = []
    for i, co in enumerate(result["course_outcomes"]):
        if isinstance(co, str):
            name = strip_markdown(co)
            if name:
                cleaned_outcomes.append(
                    {
                        "name": name[:255],
                        "index": i,
                    }
                )
        elif isinstance(co, dict) and "name" in co:
            name = strip_markdown(str(co["name"]))
            cleaned_outcomes.append(
                {
                    "name": name[:255],
                    "index": i,
                }
            )
    result["course_outcomes"] = cleaned_outcomes

    return result


def process_syllabus(pdf_bytes: bytes) -> Dict[str, Any]:
    """
    Main entry point: process a PDF syllabus and extract structure.

    Args:
        pdf_bytes: Raw PDF file bytes

    Returns:
        Dict containing:
        - course_contents: List of {name, index}
        - course_outcomes: List of {name, index}
        - raw_text: Extracted text from PDF (truncated)
    """
    # Check PDF size to prevent memory issues
    if len(pdf_bytes) > MAX_PDF_SIZE:
        return {
            "course_contents": [],
            "course_outcomes": [],
            "parse_error": f"PDF file too large. Maximum allowed size is {MAX_PDF_SIZE // (1024 * 1024)} MB.",
        }

    # Extract text from PDF
    syllabus_text = extract_text_from_pdf_bytes(pdf_bytes)

    # Extract structure using LLM
    result = extract_syllabus_structure(syllabus_text)

    return result
