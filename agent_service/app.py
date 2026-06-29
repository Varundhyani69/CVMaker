"""
FastAPI application for the local Agent_Service.

This module provides:

- An application factory (:func:`create_app`) that builds the FastAPI app with
  the ``X-Agent-Token`` verification middleware and a startup lifespan hook.
- A :class:`ProviderConfig` request model and a :func:`resolve_provider` helper
  that wraps ``llm_utils.initialize_llm_provider`` so later endpoints can
  resolve an LLM provider, defaulting to local Ollama.
- An :class:`APIRouter` (``router``) where later tasks plug in the
  ``/health``, ``/score``, ``/extract``, ``/recommend-skills``, and
  ``/optimize`` endpoints. Only skeleton stubs live here for task 1.1.

The service is local-only: it binds to loopback and requires the per-process
``X-Agent-Token`` on every request (Requirements 1.2, 1.4, 1.5).
"""

from __future__ import annotations

import asyncio
import json
import os
import queue
import sys
import threading
from contextlib import asynccontextmanager
from typing import Any, List, Optional

# Ensure the repository root (which holds models.py, llm_utils.py, prompt.py,
# pdf.py, evaluator.py) is importable regardless of the current working
# directory. The agent_service package lives directly under the repo root.
_REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if _REPO_ROOT not in sys.path:
    sys.path.insert(0, _REPO_ROOT)

from fastapi import APIRouter, FastAPI, Request
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field
from starlette.middleware.base import BaseHTTPMiddleware

from prompt import DEFAULT_MODEL, GEMINI_API_KEY, MODEL_PARAMETERS  # default model, env-driven (qwen2.5:7b here)
from llm_utils import initialize_llm_provider, extract_json_from_response
from models import EvaluationData, GeminiProvider, JSONResume, OllamaProvider
from evaluator import ResumeEvaluator
from transform import convert_json_resume_to_text
from pdf import PDFHandler

from agent_service.config import Settings, load_settings
from agent_service.scoring import compute_ats_score
from agent_service.optimize import (
    OptimizeConfig,
    OptimizeResult,
    make_default_optimize_fn,
    make_default_score_fn,
    run_optimize,
)


# --------------------------------------------------------------------------- #
# Provider resolution
# --------------------------------------------------------------------------- #
class ProviderConfig(BaseModel):
    """Selects which LLM provider/model an endpoint should use.

    Defaults to local Ollama with the repo's env-configured ``DEFAULT_MODEL``
    (``qwen2.5:7b`` for this user). Gemini can be selected explicitly by name
    (Requirement 1.5).
    """

    name: Optional[str] = Field(
        default=None,
        description="Optional explicit provider: 'ollama' or 'gemini'. "
        "When omitted, the provider is inferred from the model name.",
    )
    model: str = Field(default=DEFAULT_MODEL, description="Model identifier for the provider.")


def resolve_provider(config: Optional[ProviderConfig] = None) -> Any:
    """Resolve an LLM provider instance for the given configuration.

    Resolution rules (Requirement 1.5):

    - When ``name`` is omitted, delegate to ``llm_utils.initialize_llm_provider``,
      which infers the provider from the model-to-provider mapping in
      ``prompt.py`` (defaulting to local Ollama with the env-configured
      ``DEFAULT_MODEL``, e.g. ``qwen2.5:7b``).
    - When ``name`` explicitly selects ``"gemini"``, use the Gemini provider if a
      key is configured, otherwise fall back to local Ollama (preserving the
      local-only default and matching ``initialize_llm_provider``'s behavior).
    - When ``name`` explicitly selects ``"ollama"``, use the local Ollama provider.

    Importable for use by later endpoints.
    """
    cfg = config or ProviderConfig()

    if cfg.name is None:
        # Infer provider from the model name via the existing repo logic.
        return initialize_llm_provider(cfg.model)

    selected = cfg.name.strip().lower()
    if selected == "gemini":
        if GEMINI_API_KEY:
            return GeminiProvider(api_key=GEMINI_API_KEY)
        # No key available: stay local rather than failing (Requirement 1.4).
        return OllamaProvider()
    if selected == "ollama":
        return OllamaProvider()

    # Unknown provider name: fall back to model-based inference.
    return initialize_llm_provider(cfg.model)


def check_provider_readiness(
    config: Optional[ProviderConfig] = None,
) -> tuple[bool, Optional[str]]:
    """Confirm the configured LLM provider can be initialized.

    Readiness means :func:`resolve_provider` returns a provider *object*
    without raising — i.e. the provider layer (and its client dependency, e.g.
    the ``ollama`` package) is importable and constructible. This deliberately
    does **not** issue a live LLM call: a local Ollama server may be cold, and a
    cold server is still "ready" from the service's point of view. Provider
    construction failing (missing dependency, bad configuration) is what makes
    the service genuinely not ready.

    Returns ``(ready, error)`` where ``error`` is a human-readable message when
    ``ready`` is ``False`` and ``None`` otherwise.
    """
    try:
        resolve_provider(config)
        return True, None
    except Exception as exc:  # noqa: BLE001 - surface any init failure as not-ready
        return False, f"{type(exc).__name__}: {exc}"


# --------------------------------------------------------------------------- #
# Token handshake middleware
# --------------------------------------------------------------------------- #
class TokenAuthMiddleware(BaseHTTPMiddleware):
    """Reject any request whose ``X-Agent-Token`` header is missing/invalid.

    The token is required on every endpoint (including ``/health``) per the
    design's loopback handshake. Comparison is constant-time.
    """

    def __init__(self, app, token: str):
        super().__init__(app)
        self._token = token

    async def dispatch(self, request: Request, call_next):
        import secrets as _secrets

        provided = request.headers.get("X-Agent-Token", "")
        if not provided or not _secrets.compare_digest(provided, self._token):
            return JSONResponse(
                status_code=401,
                content={"error": "unauthorized", "detail": "Missing or invalid X-Agent-Token."},
            )
        return await call_next(request)


# --------------------------------------------------------------------------- #
# API router (endpoints are filled in by later tasks)
# --------------------------------------------------------------------------- #
router = APIRouter()


@router.get("/health")
async def health(request: Request) -> JSONResponse:
    """Readiness probe (Requirement 1.2).

    Returns ``{"status": "ready"}`` only when the configured LLM provider can be
    initialized. Readiness is resolved once at startup (in the lifespan hook)
    and cached on ``app.state``; if the cache is absent (e.g. lifespan did not
    run) it is computed lazily here. Provider construction does not make a live
    LLM call, so a cold Ollama server still reports ready — only a provider that
    fails to initialize (missing dependency/config) reports not-ready.

    On not-ready, responds ``503`` with a structured body so the Electron
    supervisor can distinguish "not yet ready" from a transport/auth error.
    """
    ready = getattr(request.app.state, "provider_ready", None)
    error = getattr(request.app.state, "provider_error", None)
    if ready is None:
        # Lifespan didn't populate the cache; resolve on demand.
        ready, error = check_provider_readiness()

    if ready:
        return JSONResponse(status_code=200, content={"status": "ready"})

    return JSONResponse(
        status_code=503,
        content={
            "status": "not_ready",
            "error": "provider_unavailable",
            "detail": error or "LLM provider could not be initialized.",
        },
    )


# --------------------------------------------------------------------------- #
# /score endpoint (Requirements 8.2, 9.1, 8.6)
# --------------------------------------------------------------------------- #
class ScoreRequest(BaseModel):
    """Request body for ``POST /score``.

    ``cv_document`` is the structured CV in the JSON Resume schema the rest of
    the app round-trips. ``provider`` optionally selects the LLM provider/model;
    when omitted the env-configured ``DEFAULT_MODEL`` (``qwen2.5:7b`` here) is
    used (Requirement 9.1).
    """

    cv_document: JSONResume
    provider: Optional[ProviderConfig] = None


def _scoring_failed(detail: str) -> JSONResponse:
    """Build the structured scorer-failure response.

    The optimize loop (Requirement 8.6) and the CV_Builder validation
    (Requirement 9.1) detect failure by this stable shape rather than parsing a
    traceback. We return HTTP 502 (the failure originates upstream in the local
    LLM / scorer) with a machine-readable ``error`` discriminator and a
    human-readable ``detail``. The endpoint never surfaces a raw 500 traceback.
    """
    return JSONResponse(
        status_code=502,
        content={"error": "scoring_failed", "detail": detail},
    )


@router.post("/score")
async def score(request: ScoreRequest) -> Any:
    """Score a CV_Document with the hiring-agent Scorer.

    Pipeline (Requirements 8.2, 9.1):

    1. Flatten the JSON Resume into the plain-text form the evaluation prompt
       expects (``transform.convert_json_resume_to_text``).
    2. Run ``ResumeEvaluator.evaluate_resume`` with the selected model
       (``provider.model``, defaulting to the env ``DEFAULT_MODEL``).
    3. Aggregate the structured result into the final ATS score with the shared
       pure ``compute_ats_score``.

    On success returns ``{"evaluation": <EvaluationData dict>, "ats_score": <number>}``.

    On any scorer error (LLM failure, invalid/non-JSON response, schema
    validation error, or aggregation error) returns the structured
    ``{"error": "scoring_failed", "detail": ...}`` response (HTTP 502) the
    caller can detect and surface (Requirement 8.6) rather than a raw 500.
    """
    cfg = request.provider or ProviderConfig()
    model_name = cfg.model or DEFAULT_MODEL

    try:
        resume_text = convert_json_resume_to_text(request.cv_document)
        evaluator = ResumeEvaluator(model_name=model_name)
        evaluation: EvaluationData = evaluator.evaluate_resume(resume_text)
        ats_score = compute_ats_score(evaluation)
    except Exception as exc:  # noqa: BLE001 - surface as structured failure
        return _scoring_failed(f"{type(exc).__name__}: {exc}")

    return {
        "evaluation": evaluation.model_dump(),
        "ats_score": ats_score,
    }


# --------------------------------------------------------------------------- #
# /recommend-skills endpoint (Requirement 7.1)
# --------------------------------------------------------------------------- #

# Allowed CV target sections a recommendation can land in. The optimizer/UI use
# these to decide where an accepted skill is surfaced in the CV_Document.
VALID_TARGET_SECTIONS = (
    "skills",
    "projects",
    "certifications",
    "achievements",
    "other",
    "education",
)
_DEFAULT_TARGET_SECTION = "skills"


class SkillRecommendation(BaseModel):
    """A single JD-derived skill suggestion (design "Skill_Recommendation").

    ``comfort`` is always ``None`` at this stage: recommendations are produced
    purely from the CV + JD, and the *user* gates each one with a Comfort_Level
    later (``i_know_this`` / ``somewhat`` / ``dont_add``) before ``/optimize``
    consumes them (Requirement 7.2). ``source`` is fixed to ``"jd"`` because
    these are derived from the job description text (Requirement 7.1).
    """

    skill: str = Field(description="The skill or keyword to consider adding/emphasizing.")
    source: str = Field(default="jd", description="Where the recommendation came from.")
    rationale: str = Field(description="Short reason this skill improves JD alignment.")
    comfort: Optional[str] = Field(
        default=None,
        description="User-assigned Comfort_Level; null until the user gates it.",
    )
    targetSection: str = Field(
        description="CV section the skill should land in (one of VALID_TARGET_SECTIONS)."
    )


class RecommendSkillsResponse(BaseModel):
    """Response body for ``POST /recommend-skills``."""

    recommendations: List[SkillRecommendation]


class _LLMSkillItem(BaseModel):
    """Schema the LLM is constrained to emit for one recommendation.

    Deliberately narrower than :class:`SkillRecommendation`: the model only
    supplies the creative fields (``skill``, ``rationale``, ``targetSection``).
    ``source`` and ``comfort`` are set server-side so the model can't fabricate
    a comfort level or mislabel the source.
    """

    skill: str
    rationale: str
    targetSection: str


class _LLMSkillList(BaseModel):
    """Wrapper schema passed as the structured-output ``format`` to the provider."""

    recommendations: List[_LLMSkillItem]


class RecommendSkillsRequest(BaseModel):
    """Request body for ``POST /recommend-skills``.

    ``cv_document`` is the structured CV (JSON Resume). ``jd`` is the raw job
    description text to align against. ``provider`` optionally selects the LLM
    provider/model; when omitted the env-configured ``DEFAULT_MODEL``
    (``qwen2.5:7b`` here) is used.
    """

    cv_document: JSONResume
    jd: str
    provider: Optional[ProviderConfig] = None


def _recommendations_failed(detail: str) -> JSONResponse:
    """Build the structured recommendation-failure response.

    Mirrors the ``/score`` failure convention (HTTP 502, machine-readable
    ``error`` discriminator + human-readable ``detail``) so the caller can
    detect and surface a failed analysis instead of receiving a raw 500
    traceback when the local LLM errors or returns unparseable output.
    """
    return JSONResponse(
        status_code=502,
        content={"error": "recommendation_failed", "detail": detail},
    )


def _build_recommend_messages(resume_text: str, jd: str) -> List[dict]:
    """Construct the provider-agnostic chat messages for skill recommendation.

    The prompt is inlined (rather than a Jinja template) to keep the request
    self-contained and model-agnostic; it asks only for JD-derived skills and
    constrains ``targetSection`` to the known CV sections.
    """
    sections = ", ".join(VALID_TARGET_SECTIONS)
    system_message = (
        "You are a careful technical resume analyst. Given a candidate's CV and a "
        "target job description (JD), identify skills, technologies, tools, or keywords "
        "that appear in (or are clearly implied by) the JD and would improve the CV's "
        "alignment with that JD. Prefer concrete, JD-relevant skills over generic advice. "
        "Do NOT invent experience for the candidate; you are only proposing skills to "
        "consider, which the user will later confirm or reject. Avoid duplicating skills "
        "the CV already represents well. For each suggestion provide: the skill name, a "
        "short rationale (one sentence) explaining why it helps alignment with the JD, and "
        f"a targetSection that is exactly one of: {sections}. "
        "Choose 'skills' for a skill/keyword listing, 'projects' when it is best shown via "
        "project work, 'certifications' for certs, 'achievements' for awards, 'education' "
        "for coursework/degrees, and 'other' for anything else. "
        "Respond ONLY with JSON matching the provided schema."
    )
    user_message = (
        "=== CANDIDATE CV ===\n"
        f"{resume_text}\n\n"
        "=== JOB DESCRIPTION ===\n"
        f"{jd}\n\n"
        "Return a JSON object of the form "
        '{"recommendations": [{"skill": "...", "rationale": "...", "targetSection": "..."}]}. '
        "Only include skills derived from the job description."
    )
    return [
        {"role": "system", "content": system_message},
        {"role": "user", "content": user_message},
    ]


def _parse_recommendations(response_text: str) -> List[_LLMSkillItem]:
    """Robustly parse the LLM response into a list of recommendation items.

    Handles markdown code fences / ``<think>`` blocks (via
    ``extract_json_from_response``), an object wrapper
    (``{"recommendations": [...]}``), or a bare top-level JSON array. Raises
    ``ValueError`` when no valid JSON list of recommendations can be recovered
    so the caller surfaces the structured failure shape.
    """
    cleaned = extract_json_from_response(response_text).strip()

    # Narrow to the outermost JSON value, tolerating stray prose around it.
    # Decide object-vs-array by whichever opening delimiter appears first, so a
    # bare top-level array isn't mistaken for the first inner object it holds.
    obj_start, obj_end = cleaned.find("{"), cleaned.rfind("}")
    arr_start, arr_end = cleaned.find("["), cleaned.rfind("]")

    has_obj = obj_start != -1 and obj_end > obj_start
    has_arr = arr_start != -1 and arr_end > arr_start

    candidate: Optional[str] = None
    if has_obj and has_arr:
        # Prefer whichever value starts first in the text.
        if obj_start <= arr_start:
            candidate = cleaned[obj_start : obj_end + 1]
        else:
            candidate = cleaned[arr_start : arr_end + 1]
    elif has_obj:
        candidate = cleaned[obj_start : obj_end + 1]
    elif has_arr:
        candidate = cleaned[arr_start : arr_end + 1]

    if candidate is None:
        raise ValueError("No JSON object or array found in model response.")

    parsed = json.loads(candidate)

    if isinstance(parsed, dict):
        raw_items = parsed.get("recommendations", [])
    elif isinstance(parsed, list):
        raw_items = parsed
    else:
        raise ValueError("Parsed JSON was neither an object nor a list.")

    if not isinstance(raw_items, list):
        raise ValueError("'recommendations' was not a list.")

    items: List[_LLMSkillItem] = []
    for raw in raw_items:
        if not isinstance(raw, dict):
            continue
        skill = str(raw.get("skill", "")).strip()
        if not skill:
            continue
        rationale = str(raw.get("rationale", "")).strip()
        items.append(
            _LLMSkillItem(
                skill=skill,
                rationale=rationale,
                targetSection=str(raw.get("targetSection", "")).strip(),
            )
        )
    return items


def _normalize_target_section(value: str) -> str:
    """Map an LLM-provided section onto the allowed set, defaulting safely."""
    normalized = (value or "").strip().lower()
    return normalized if normalized in VALID_TARGET_SECTIONS else _DEFAULT_TARGET_SECTION


@router.post("/recommend-skills")
async def recommend_skills(request: RecommendSkillsRequest) -> Any:
    """Derive JD-aligned ``Skill_Recommendation``s from a CV + JD (Requirement 7.1).

    Pipeline:

    1. Flatten the JSON Resume into plain text (``convert_json_resume_to_text``).
    2. Ask the selected LLM provider, with structured output constrained to
       ``_LLMSkillList`` (``format=<schema>``), for JD-derived skills.
    3. Robustly parse the response, normalize ``targetSection`` to the allowed
       set, and stamp every item with ``source="jd"`` and ``comfort=None`` (the
       user gates comfort later).

    On success returns ``{"recommendations": [SkillRecommendation, ...]}``.

    On any LLM/parse failure returns the structured
    ``{"error": "recommendation_failed", "detail": ...}`` (HTTP 502) rather than
    a raw 500 traceback, mirroring the ``/score`` failure convention.
    """
    cfg = request.provider or ProviderConfig()
    model_name = cfg.model or DEFAULT_MODEL
    model_params = MODEL_PARAMETERS.get(model_name, {"temperature": 0.1, "top_p": 0.9})

    try:
        resume_text = convert_json_resume_to_text(request.cv_document)
        provider = resolve_provider(cfg)
        messages = _build_recommend_messages(resume_text, request.jd)

        response = provider.chat(
            model=model_name,
            messages=messages,
            options={
                "stream": False,
                "temperature": model_params.get("temperature", 0.1),
                "top_p": model_params.get("top_p", 0.9),
            },
            format=_LLMSkillList.model_json_schema(),
        )
        response_text = response["message"]["content"]
        items = _parse_recommendations(response_text)
    except Exception as exc:  # noqa: BLE001 - surface as structured failure
        return _recommendations_failed(f"{type(exc).__name__}: {exc}")

    recommendations = [
        SkillRecommendation(
            skill=item.skill,
            source="jd",
            rationale=item.rationale,
            comfort=None,
            targetSection=_normalize_target_section(item.targetSection),
        )
        for item in items
    ]

    return RecommendSkillsResponse(recommendations=recommendations).model_dump()


# --------------------------------------------------------------------------- #
# /extract endpoint (Requirements 6.1, 6.5)
# --------------------------------------------------------------------------- #
class ExtractRequest(BaseModel):
    """Request body for ``POST /extract``.

    ``pdf_path`` is a local filesystem path to the CV PDF the user uploaded.
    The Agent_Service is local-only, so it reads the file directly from disk
    (Requirement 6.1).

    ``provider`` optionally selects the LLM provider/model for API symmetry with
    the other endpoints. NOTE: extraction currently runs through
    ``PDFHandler``, which builds its own provider from the env-configured
    ``DEFAULT_MODEL`` (``qwen2.5:7b`` here) and uses that model name for every
    section call. Threading a per-request model through ``PDFHandler`` is not
    straightforward without changing its internals, so for task 3.1 ``provider``
    is accepted but extraction always uses the process-wide ``DEFAULT_MODEL``.
    This is documented rather than silently ignored.
    """

    pdf_path: str
    provider: Optional[ProviderConfig] = None


def _extraction_error(
    status_code: int, error: str, detail: str, pdf_path: str
) -> JSONResponse:
    """Build a structured extraction-failure response.

    All ``/extract`` failures share a stable shape so the JD_Optimizer can
    detect them and surface a clear message (Requirement 6.5) without parsing a
    traceback. The endpoint never returns a raw 500.

    Shapes (documented):

    - ``400 {"error": "invalid_request", ...}`` — ``pdf_path`` is empty/blank.
    - ``409 {"error": "file_not_found", ...}`` — no readable file at ``pdf_path``.
    - ``409 {"error": "extraction_failed", ...}`` — extraction produced no valid
      ``JSONResume`` (Requirement 6.5), or an unexpected error occurred while
      reading/parsing the PDF.

    Every body also echoes the offending ``pdf_path`` so the caller can identify
    which upload failed.
    """
    return JSONResponse(
        status_code=status_code,
        content={"error": error, "detail": detail, "pdf_path": pdf_path},
    )


@router.post("/extract")
async def extract(request: ExtractRequest) -> Any:
    """Extract a CV PDF into a CV_Document (JSON Resume) (Requirements 6.1, 6.5).

    Pipeline:

    1. Validate ``pdf_path`` is present and points at a readable file.
    2. Run ``PDFHandler().extract_json_fast(pdf_path)``, which extracts the PDF
       text once and parses it deterministically (no LLM); only when that parse
       is not confident does it fall back to the six sequential section LLM
       calls. Returns an ``Optional[JSONResume]`` (``None`` on any failure).
    3. On a valid ``JSONResume`` return ``{"cv_document": <JSONResume dict>}``.

    On any failure return the structured ``_extraction_error`` body (see its
    docstring for the exact shapes). Crucially, when extraction yields no valid
    document the response is ``409 {"error": "extraction_failed", ...}``
    (Requirement 6.5). The endpoint never surfaces a raw 500 traceback.
    """
    pdf_path = (request.pdf_path or "").strip()

    if not pdf_path:
        return _extraction_error(
            400,
            "invalid_request",
            "pdf_path is required and must be a non-empty path.",
            request.pdf_path,
        )

    if not os.path.isfile(pdf_path):
        return _extraction_error(
            409,
            "file_not_found",
            f"No readable PDF file found at the provided path: {pdf_path}",
            pdf_path,
        )

    try:
        handler = PDFHandler()
        cv_document: Optional[JSONResume] = handler.extract_json_fast(pdf_path)
    except Exception as exc:  # noqa: BLE001 - surface as structured failure, never 500
        return _extraction_error(
            409,
            "extraction_failed",
            f"{type(exc).__name__}: {exc}",
            pdf_path,
        )

    if cv_document is None:
        return _extraction_error(
            409,
            "extraction_failed",
            "PDF extraction produced no valid CV_Document.",
            pdf_path,
        )

    return {"cv_document": cv_document.model_dump()}


# NDJSON media type for the streaming extraction endpoint.
_NDJSON_MEDIA_TYPE = "application/x-ndjson"


def _ndjson_line(payload: dict) -> bytes:
    """Encode one event as a single newline-terminated JSON (NDJSON) line."""
    return (json.dumps(payload) + "\n").encode("utf-8")


@router.post("/extract-stream")
async def extract_stream(request: ExtractRequest) -> Any:
    """Stream CV-PDF extraction progress as NDJSON (Requirements 6.1, 6.5).

    Same extraction as ``POST /extract`` via ``PDFHandler.extract_json_fast``:
    the deterministic (no-LLM) parser runs first and, on success, emits a single
    ``{"stage": "parsing", ...}`` progress pair and returns the result almost
    instantly. Only when that parse is not confident does it fall back to the
    six sequential section LLM calls, in which case the per-section progress
    lines (``basics``/``work``/.../``awards``, total 6) are emitted instead. This
    returns a ``StreamingResponse`` of newline-delimited JSON
    (``application/x-ndjson``) so the renderer can show progress while a
    (possibly long, LLM) extraction runs.

    Line protocol (one JSON object per line):

    - ``{"event": "progress", "stage": <stage>, "completed": <int>, "total": <int>}``
      — for the fast path ``stage`` is ``"reading"``/``"parsing"`` with ``total``
      1; for the LLM fallback ``stage`` is a section name with ``total`` 6.
    - ``{"event": "result", "cv_document": {...}}`` — emitted last on success.
    - ``{"event": "error", "error": <code>, "detail": ..., "pdf_path": ...}`` —
      emitted instead of a result on failure. The ``error`` codes mirror the
      ``/extract`` semantics: ``invalid_request`` (blank path), ``file_not_found``
      (no readable file), and ``extraction_failed`` (no valid CV_Document, or an
      unexpected error while reading/parsing — Requirement 6.5).

    The whole exchange is HTTP 200 (the stream always opens); failures are
    conveyed in the terminal ``error`` line rather than an HTTP status, so a
    partial progress stream is never mistaken for a transport failure. Token
    auth still applies via the middleware. The existing ``/extract`` endpoint is
    left untouched for callers that want the buffered shape.
    """
    pdf_path = (request.pdf_path or "").strip()

    # Up-front validation failures are surfaced as a single terminal error line
    # (mirroring the /extract error codes) on an otherwise-empty stream.
    if not pdf_path:

        async def invalid_stream():
            yield _ndjson_line(
                {
                    "event": "error",
                    "error": "invalid_request",
                    "detail": "pdf_path is required and must be a non-empty path.",
                    "pdf_path": request.pdf_path,
                }
            )

        return StreamingResponse(invalid_stream(), media_type=_NDJSON_MEDIA_TYPE)

    if not os.path.isfile(pdf_path):

        async def missing_stream():
            yield _ndjson_line(
                {
                    "event": "error",
                    "error": "file_not_found",
                    "detail": f"No readable PDF file found at the provided path: {pdf_path}",
                    "pdf_path": pdf_path,
                }
            )

        return StreamingResponse(missing_stream(), media_type=_NDJSON_MEDIA_TYPE)

    # The extraction is synchronous and blocking (six sequential LLM calls). Run
    # it on a worker thread and bridge its progress callback + final outcome to
    # the async generator through a thread-safe queue, so the event loop can
    # flush each NDJSON line to the client as soon as it is produced.
    events: "queue.Queue[dict]" = queue.Queue()
    _DONE = {"event": "__done__"}

    def on_progress(stage: str, completed: int, total: int) -> None:
        events.put(
            {
                "event": "progress",
                "stage": stage,
                "completed": completed,
                "total": total,
            }
        )

    def worker() -> None:
        try:
            handler = PDFHandler()
            cv_document = handler.extract_json_fast(pdf_path, on_progress)
            if cv_document is None:
                events.put(
                    {
                        "event": "error",
                        "error": "extraction_failed",
                        "detail": "PDF extraction produced no valid CV_Document.",
                        "pdf_path": pdf_path,
                    }
                )
            else:
                events.put({"event": "result", "cv_document": cv_document.model_dump()})
        except Exception as exc:  # noqa: BLE001 - surface as a structured error line
            events.put(
                {
                    "event": "error",
                    "error": "extraction_failed",
                    "detail": f"{type(exc).__name__}: {exc}",
                    "pdf_path": pdf_path,
                }
            )
        finally:
            events.put(_DONE)

    async def stream() -> Any:
        loop = asyncio.get_event_loop()
        thread = threading.Thread(target=worker, name="extract-stream", daemon=True)
        thread.start()
        while True:
            # Poll with a timeout so we can emit a heartbeat during long, silent
            # LLM calls — this keeps the HTTP stream's bytes flowing so the
            # client's inactivity (body) timeout never fires mid-extraction.
            try:
                item = await loop.run_in_executor(
                    None, lambda: events.get(timeout=10)
                )
            except queue.Empty:
                yield _ndjson_line({"event": "heartbeat"})
                continue
            if item is _DONE:
                break
            yield _ndjson_line(item)

    return StreamingResponse(stream(), media_type=_NDJSON_MEDIA_TYPE)


# --------------------------------------------------------------------------- #
# /optimize endpoint (Requirement 8)
# --------------------------------------------------------------------------- #
class OptimizeRequest(BaseModel):
    """Request body for ``POST /optimize``.

    ``cv_document`` is the original CV in JSON Resume schema; ``jd`` is the
    target job description; ``comfort`` maps each recommended skill to its
    Comfort_Level (``i_know_this`` / ``somewhat`` / ``dont_add``). ``config``
    tunes the loop (defaults: plateau 1.0, max 5 iterations) and ``provider``
    optionally selects the LLM provider/model.
    """

    cv_document: JSONResume
    jd: str
    comfort: dict[str, str] = Field(default_factory=dict)
    config: Optional[OptimizeConfig] = None
    provider: Optional[ProviderConfig] = None


@router.post("/optimize")
async def optimize(request: OptimizeRequest) -> Any:
    """Run the iterative optimize->score loop and return an ``OptimizeResult``.

    Wiring (Requirement 8): the real scorer ``score_fn`` reuses the same
    pipeline as ``POST /score`` (``convert_json_resume_to_text`` ->
    ``ResumeEvaluator.evaluate_resume`` -> ``compute_ats_score``), and the
    rewrite ``optimize_fn`` calls the local LLM via the resolved provider with
    structured JSON Resume output. The loop applies the honesty hard filter to
    every candidate, stops on plateau / max-iterations / scorer-failure, and
    guarantees the returned ``final_score`` never regresses below the original
    (Req 9.2-9.4).

    If the optional ``jd`` is empty/whitespace, returns a ``400`` so the
    renderer can prompt the user for a JD (Req 6.4).
    """
    if not request.jd or not request.jd.strip():
        return JSONResponse(
            status_code=400,
            content={"error": "jd_required", "detail": "A job description is required to optimize."},
        )

    cfg = request.provider or ProviderConfig()
    model_name = cfg.model or DEFAULT_MODEL
    provider = resolve_provider(cfg)

    score_fn = make_default_score_fn(model_name=model_name, provider=provider)
    optimize_fn = make_default_optimize_fn(model_name=model_name, provider=provider)

    result: OptimizeResult = run_optimize(
        cv0=request.cv_document,
        jd=request.jd,
        comfort=request.comfort,
        config=request.config or OptimizeConfig(),
        score_fn=score_fn,
        optimize_fn=optimize_fn,
    )
    return result.model_dump()


@router.post("/optimize-stream")
async def optimize_stream(request: OptimizeRequest) -> Any:
    """Stream the optimize->score loop's progress as NDJSON (Requirement 8).

    Same optimization as ``POST /optimize`` (``run_optimize`` with the real
    scorer + local-LLM rewrite hooks), but instead of buffering the whole
    multi-minute run it returns a ``StreamingResponse`` of newline-delimited
    JSON so the renderer can show live progress. The loop is slow (it scores the
    original, then per iteration does a rewrite + a score, up to
    ``max_iterations``), so each ``on_progress`` event from ``run_optimize`` is
    flushed to the client as it happens.

    Line protocol (one JSON object per line):

    - ``{"event": "progress", "phase": <phase>, ...}`` — one per loop event;
      ``phase`` is ``scoring_original`` / ``optimizing`` / ``scoring`` /
      ``iteration_done`` (the latter carries ``best_score``/``last_score``), with
      ``iteration``/``max_iterations`` on the per-iteration phases.
    - ``{"event": "result", "result": <OptimizeResult dict>}`` — emitted last on
      success.
    - ``{"event": "error", "error": <code>, "detail": ...}`` — emitted instead of
      a result on failure: ``jd_required`` (blank JD, mirroring ``/optimize``'s
      400 semantics — Req 6.4) or ``optimize_failed`` (unexpected error while
      running the loop).

    The whole exchange is HTTP 200 (the stream always opens); failures are
    conveyed in a terminal ``error`` line rather than an HTTP status, so a
    partial progress stream is never mistaken for a transport failure. Token
    auth still applies via the middleware. The buffered ``/optimize`` endpoint is
    left untouched for callers that want the buffered shape.
    """
    # Up-front validation: an empty JD is surfaced as a single terminal error
    # line (mirroring /optimize's jd_required 400) on an otherwise-empty stream.
    if not request.jd or not request.jd.strip():

        async def jd_required_stream():
            yield _ndjson_line(
                {
                    "event": "error",
                    "error": "jd_required",
                    "detail": "A job description is required to optimize.",
                }
            )

        return StreamingResponse(jd_required_stream(), media_type=_NDJSON_MEDIA_TYPE)

    cfg = request.provider or ProviderConfig()
    model_name = cfg.model or DEFAULT_MODEL
    provider = resolve_provider(cfg)

    score_fn = make_default_score_fn(model_name=model_name, provider=provider)
    optimize_fn = make_default_optimize_fn(model_name=model_name, provider=provider)

    # The loop is synchronous and blocking (many sequential LLM calls). Run it on
    # a worker thread and bridge its progress callback + final outcome to the
    # async generator through a thread-safe queue, so the event loop can flush
    # each NDJSON line to the client as soon as it is produced (same shape as
    # /extract-stream).
    events: "queue.Queue[dict]" = queue.Queue()
    _DONE = {"event": "__done__"}

    def on_progress(event: dict) -> None:
        events.put({"event": "progress", **event})

    def worker() -> None:
        try:
            result: OptimizeResult = run_optimize(
                cv0=request.cv_document,
                jd=request.jd,
                comfort=request.comfort,
                config=request.config or OptimizeConfig(),
                score_fn=score_fn,
                optimize_fn=optimize_fn,
                on_progress=on_progress,
            )
            events.put({"event": "result", "result": result.model_dump()})
        except Exception as exc:  # noqa: BLE001 - surface as a structured error line
            events.put(
                {
                    "event": "error",
                    "error": "optimize_failed",
                    "detail": f"{type(exc).__name__}: {exc}",
                }
            )
        finally:
            events.put(_DONE)

    async def stream() -> Any:
        loop = asyncio.get_event_loop()
        thread = threading.Thread(target=worker, name="optimize-stream", daemon=True)
        thread.start()
        while True:
            # Poll with a timeout so we can emit a heartbeat during the long,
            # silent LLM rewrite/score calls — this keeps the HTTP stream's bytes
            # flowing so the client's inactivity (body) timeout never fires
            # mid-optimization (the rewrite alone can take minutes on a small GPU).
            try:
                item = await loop.run_in_executor(
                    None, lambda: events.get(timeout=10)
                )
            except queue.Empty:
                yield _ndjson_line({"event": "heartbeat"})
                continue
            if item is _DONE:
                break
            yield _ndjson_line(item)

    return StreamingResponse(stream(), media_type=_NDJSON_MEDIA_TYPE)


# --------------------------------------------------------------------------- #
# Application factory
# --------------------------------------------------------------------------- #
def create_app(settings: Optional[Settings] = None) -> FastAPI:
    """Build and configure the Agent_Service FastAPI application."""
    settings = settings or load_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        # Resolve the configured LLM provider once at startup and cache the
        # readiness result on app.state. /health consults this cache. Provider
        # construction confirms the LLM layer initializes (importable client,
        # valid config) without issuing a live call, so a cold Ollama server is
        # still considered ready (Requirement 1.2).
        provider_ready, provider_error = check_provider_readiness()
        app.state.provider_ready = provider_ready
        app.state.provider_error = provider_error

        # Emit a single JSON line on stdout so the Electron supervisor can
        # discover the bound port and the per-process token. The real bound
        # port is injected onto app.state by the entrypoint after the server
        # binds (port 0 -> OS-assigned); fall back to the configured port.
        # The supervisor reads this line for the handshake, then polls
        # GET /health for readiness.
        bound_port = getattr(app.state, "bound_port", settings.port)
        ready_line = json.dumps(
            {
                "event": "agent_ready",
                "status": "ready" if provider_ready else "not_ready",
                "port": bound_port,
                "token": settings.token,
            }
        )
        print(ready_line, flush=True)
        yield

    app = FastAPI(title="LaTeX CV Optimizer Agent_Service", lifespan=lifespan)
    app.state.settings = settings
    app.add_middleware(TokenAuthMiddleware, token=settings.token)
    app.include_router(router)
    return app
