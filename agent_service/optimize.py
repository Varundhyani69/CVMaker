"""Iterative optimize->score loop with plateau detection (Requirement 8).

This module implements the JD_Optimizer's core algorithm exactly as specified in
``design.md`` -> "Iterative optimization algorithm with plateau detection":

1. Score the original CV; if scoring fails up front, return a ``scorer_failure``
   result whose document is the original (Req 8.6 / 9.1).
2. Loop up to ``max_iterations``: ask the LLM to rewrite the CV
   (:func:`llm_optimize`), apply the honesty hard filter
   (:func:`agent_service.honesty.enforce_honesty`), score the candidate, record
   the per-iteration score, track the running best, and stop as soon as an
   iteration's improvement over the running best drops below
   ``plateau_threshold`` (Req 8.3, 8.4). A mid-loop scorer failure halts and
   returns the last good document (Req 8.6).
3. Apply the non-regression guarantee: ``final_score = max(best, original)``;
   the returned document never scores below the original (Req 9.2-9.4).

The loop is provider-agnostic and dependency-injectable: callers (and tests)
may pass a ``score_fn`` and an ``optimize_fn`` to drive the algorithm over
synthetic score sequences without any live LLM/scorer. When omitted, the real
implementations are used (the hiring-agent scorer and a local-LLM rewrite).
"""

from __future__ import annotations

import json
import logging
from typing import Callable, Dict, List, Optional

from pydantic import BaseModel, Field

from models import JSONResume
from llm_utils import extract_json_from_response
from agent_service.honesty import enforce_honesty
from agent_service.scoring import compute_ats_score

logger = logging.getLogger(__name__)

# Stop-reason discriminators surfaced in OptimizeResult.stop_reason.
STOP_PLATEAU = "plateau"
STOP_MAX_ITERATIONS = "max_iterations"
STOP_SCORER_FAILURE = "scorer_failure"

# Number of attempts for the REAL local-LLM-backed hooks (scorer / rewrite).
# A 4GB-GPU local model (qwen2.5:7b) intermittently returns invalid/non-
# conforming JSON; retrying a couple of times turns most transient failures
# into success without aborting the whole run. This applies ONLY to the real
# hooks built by make_default_*; injected test doubles keep single-call
# semantics.
_LLM_MAX_ATTEMPTS = 3

# Type aliases for the injectable hooks.
#   ScoreFn:    CV -> ATS score, or None to signal a scorer failure.
#   OptimizeFn: (CV, jd, comfort) -> rewritten candidate CV.
ScoreFn = Callable[[JSONResume], Optional[float]]
OptimizeFn = Callable[[JSONResume, str, Dict[str, str]], JSONResume]


# --------------------------------------------------------------------------- #
# Config / result models
# --------------------------------------------------------------------------- #
class OptimizeConfig(BaseModel):
    """Tunables for the optimize loop.

    Defaults: a 1.0 ATS-point plateau threshold and at most 2 iterations (the
    loop always terminates, Req 8.4). The iteration cap is intentionally small
    to bound worst-case runtime on slow local models (each iteration is a
    rewrite + a score round-trip), while still allowing a real
    optimize->score->re-optimize cycle.
    """

    plateau_threshold: float = Field(
        default=1.0,
        description="Stop once an iteration improves the running best by less "
        "than this many ATS points (Req 8.3).",
    )
    max_iterations: int = Field(
        default=2,
        ge=0,
        description="Hard cap on optimize iterations; guarantees termination "
        "(Req 8.4). Defaults to 2 to bound worst-case runtime on slow local "
        "models while still performing a real optimize->score->re-optimize "
        "cycle.",
    )


class HistoryEntry(BaseModel):
    """A single iteration's recorded ATS score."""

    iteration: int
    score: float


class OptimizeResult(BaseModel):
    """Outcome of an optimize run (the ``/optimize`` response body, Req 8).

    Mirrors the ``OptimizeResult`` JSON shape in ``design.md``.
    """

    original_score: float
    final_cv_document: JSONResume
    final_score: float
    history: List[HistoryEntry] = Field(default_factory=list)
    regressed: bool = False
    stop_reason: str
    message: str = ""


# --------------------------------------------------------------------------- #
# LLM rewrite (the real optimize_fn)
# --------------------------------------------------------------------------- #
_OPTIMIZE_SYSTEM_MESSAGE = (
    "You are an expert technical resume editor. You rewrite a candidate's resume "
    "to better match a target job description so it scores higher with an "
    "applicant tracking system (ATS), WITHOUT inventing experience. You never "
    "fabricate employers, projects, dates, degrees, or skills the candidate does "
    "not have. You only rephrase, reorganize, surface, and emphasize evidence "
    "that already exists in the resume, and incorporate job-description keywords "
    "only where they are genuinely supported. You always return a single JSON "
    "object that conforms to the provided JSON Resume schema and nothing else."
)


def _build_optimize_prompt(
    current_cv: JSONResume, jd: str, comfort: Dict[str, str]
) -> str:
    """Render the user prompt for a single rewrite pass."""
    resume_json = current_cv.model_dump_json(indent=2, exclude_none=True)
    comfort_json = json.dumps(comfort or {}, indent=2)
    return (
        "Rewrite the following resume so it aligns more strongly with the target "
        "job description and maximizes the ATS score, while staying completely "
        "truthful.\n\n"
        "Honesty rules you MUST follow:\n"
        "- Do not add any skill, technology, project, or experience that is not "
        "supported by the existing resume or explicitly allowed below.\n"
        "- The 'comfort' map gives the candidate's self-assessed comfort for "
        "recommended skills: 'i_know_this' may be added confidently, 'somewhat' "
        "may be added only as a qualified/familiar proficiency (never expert), "
        "and 'dont_add' must never appear.\n"
        "- Keep all factual fields (names, dates, employers, institutions) "
        "unchanged unless correcting obvious formatting.\n\n"
        f"=== TARGET JOB DESCRIPTION ===\n{jd}\n\n"
        f"=== CANDIDATE COMFORT LEVELS (skill -> comfort) ===\n{comfort_json}\n\n"
        f"=== CURRENT RESUME (JSON Resume) ===\n{resume_json}\n\n"
        "Return ONLY the rewritten resume as a single JSON object matching the "
        "JSON Resume schema."
    )


def llm_optimize(
    current_cv: JSONResume,
    jd: str,
    comfort: Dict[str, str],
    provider,
    model_name: str,
) -> JSONResume:
    """Ask the LLM to rewrite ``current_cv`` to better match ``jd``.

    Uses the existing provider layer's structured-output mode
    (``format=JSONResume.model_json_schema()``) exactly like ``pdf.py`` and
    ``evaluator.py``. Provider-agnostic: ``provider`` is any object exposing the
    repo's ``chat(...)`` interface (Ollama or Gemini), and ``model_name``
    defaults to the env-configured ``DEFAULT_MODEL`` (``qwen2.5:7b`` here) at the
    call site.

    Returns a parsed :class:`~models.JSONResume`. Raises on transport / parse /
    validation failure so the loop's scorer-failure path is not triggered by a
    rewrite error (rewrite failures propagate to the caller/endpoint).
    """
    from prompt import MODEL_PARAMETERS

    params = MODEL_PARAMETERS.get(model_name, {"temperature": 0.1, "top_p": 0.9})
    chat_params = {
        "model": model_name,
        "messages": [
            {"role": "system", "content": _OPTIMIZE_SYSTEM_MESSAGE},
            {"role": "user", "content": _build_optimize_prompt(current_cv, jd, comfort)},
        ],
        "options": {
            "stream": False,
            "temperature": params.get("temperature", 0.1),
            "top_p": params.get("top_p", 0.9),
        },
    }
    response = provider.chat(**chat_params, format=JSONResume.model_json_schema())
    response_text = response["message"]["content"]
    response_text = extract_json_from_response(response_text)

    # Be tolerant of leading/trailing prose around the JSON object.
    json_start = response_text.find("{")
    json_end = response_text.rfind("}")
    if json_start != -1 and json_end != -1:
        response_text = response_text[json_start : json_end + 1]

    candidate_dict = json.loads(response_text)
    return JSONResume(**candidate_dict)


# --------------------------------------------------------------------------- #
# The loop
# --------------------------------------------------------------------------- #
def _safe_score(score_fn: ScoreFn, cv: JSONResume) -> Optional[float]:
    """Run ``score_fn`` and normalize failure to ``None``.

    A scorer failure is signalled either by returning ``None`` or by raising;
    both are collapsed to ``None`` so the loop has a single failure check.
    """
    try:
        result = score_fn(cv)
    except Exception as exc:  # noqa: BLE001 - any scorer error == failure (Req 8.6)
        logger.warning("Scorer raised; treating as failure: %s", exc)
        return None
    return result


def _emit_progress(on_progress: Optional[Callable[[dict], None]], event: dict) -> None:
    """Best-effort progress emission.

    The optimize loop is the source of truth for its decisions; a progress
    callback is purely observational. Wrap every call so a raising/slow callback
    (e.g. a disconnected stream) can NEVER alter the loop's control flow or
    result (Req 8 — loop logic is unchanged by progress reporting).
    """
    if on_progress is None:
        return
    try:
        on_progress(event)
    except Exception as exc:  # noqa: BLE001 - progress is best-effort, never fatal
        logger.debug("Progress callback raised; ignoring: %s", exc)


def run_optimize(
    cv0: JSONResume,
    jd: str,
    comfort: Dict[str, str],
    config: Optional[OptimizeConfig] = None,
    score_fn: Optional[ScoreFn] = None,
    optimize_fn: Optional[OptimizeFn] = None,
    on_progress: Optional[Callable[[dict], None]] = None,
) -> OptimizeResult:
    """Run the iterative optimize->score loop (design algorithm, Req 8 / 9).

    Args:
        cv0: The original CV_Document resume to optimize.
        jd: The target job description text.
        comfort: ``{skill_name: Comfort_Level}`` honesty gating map.
        config: Loop tunables; defaults to :class:`OptimizeConfig`
            (plateau_threshold=1.0, max_iterations=2).
        score_fn: Injectable scorer ``cv -> Optional[float]`` (``None`` ==
            scorer failure). Defaults to the real hiring-agent scorer; required
            (non-``None``) for tests that drive synthetic score sequences.
        optimize_fn: Injectable rewrite ``(cv, jd, comfort) -> cv``. Defaults to
            the real local-LLM rewrite.
        on_progress: Optional best-effort observer invoked with a small ``dict``
            event as the loop advances, so a caller (e.g. ``/optimize-stream``)
            can surface progress for the long, many-call local-LLM run. Fully
            backward-compatible: defaults to ``None`` (no-op) so existing callers
            and tests are unaffected, and a raising callback never breaks the
            loop. Events (all carry a ``"phase"`` discriminator):

            - ``{"phase": "scoring_original"}`` — before scoring the original CV.
            - ``{"phase": "optimizing", "iteration": i, "max_iterations": N}`` —
              before each rewrite pass.
            - ``{"phase": "scoring", "iteration": i, "max_iterations": N}`` —
              before scoring that iteration's candidate.
            - ``{"phase": "iteration_done", "iteration": i, "max_iterations": N,
              "best_score": <float>, "last_score": <float>}`` — after each
              iteration is recorded, carrying the running best and the just-
              scored candidate's score.

            ``on_progress`` is purely observational: it never changes the
            ``OptimizeResult`` shape or the loop's decisions.

    Returns:
        An :class:`OptimizeResult`. ``final_score`` is always
        ``>= original_score`` (non-regression, Req 9.3), and the loop performs
        at most ``config.max_iterations`` iterations (termination, Req 8.4).
    """
    config = config or OptimizeConfig()
    comfort = comfort or {}

    if score_fn is None:
        raise ValueError(
            "score_fn is required: pass an injected scorer, or use "
            "make_default_score_fn(...) to build the real one."
        )
    if optimize_fn is None:
        raise ValueError(
            "optimize_fn is required: pass an injected optimizer, or use "
            "make_default_optimize_fn(...) to build the real one."
        )

    # 1) Score the original. A failure here yields a scorer_failure result whose
    #    document is the original itself (the only successfully-scored doc so
    #    far is none, so we fall back to cv0). (Req 8.6 / 9.1)
    _emit_progress(on_progress, {"phase": "scoring_original"})
    original_score = _safe_score(score_fn, cv0)
    if original_score is None:
        return OptimizeResult(
            original_score=0.0,
            final_cv_document=cv0,
            final_score=0.0,
            history=[],
            regressed=False,
            stop_reason=STOP_SCORER_FAILURE,
            message="Scoring the original CV failed; no optimization performed.",
        )

    best_cv = cv0
    best_score = original_score
    history: List[HistoryEntry] = []
    current_cv = cv0
    stop_reason = STOP_MAX_ITERATIONS

    for i in range(1, config.max_iterations + 1):
        _emit_progress(
            on_progress,
            {"phase": "optimizing", "iteration": i, "max_iterations": config.max_iterations},
        )
        candidate = optimize_fn(current_cv, jd, comfort)
        # Honesty hard filter applied to EVERY candidate before scoring so no
        # scored/returned document can violate the comfort constraints (Req 7.x).
        candidate = enforce_honesty(candidate, cv0, comfort)

        _emit_progress(
            on_progress,
            {"phase": "scoring", "iteration": i, "max_iterations": config.max_iterations},
        )
        s = _safe_score(score_fn, candidate)
        if s is None:
            # Scorer failed mid-loop: stop and return the last good document
            # (the running best, which was successfully scored). (Req 8.6)
            return OptimizeResult(
                original_score=original_score,
                final_cv_document=best_cv,
                final_score=best_score,
                history=history,
                regressed=False,
                stop_reason=STOP_SCORER_FAILURE,
                message=(
                    f"Scoring failed on iteration {i}; returning the last "
                    "successfully scored CV."
                ),
            )

        history.append(HistoryEntry(iteration=i, score=s))
        improvement = s - best_score
        if s > best_score:
            best_cv, best_score = candidate, s
        current_cv = candidate

        # Surface the running best (after this iteration's update) plus the just-
        # scored candidate's score, so observers can show live progress.
        _emit_progress(
            on_progress,
            {
                "phase": "iteration_done",
                "iteration": i,
                "max_iterations": config.max_iterations,
                "best_score": best_score,
                "last_score": s,
            },
        )

        # Plateau: stop as soon as the improvement over the running best falls
        # below the threshold (Req 8.3). Computed against the best BEFORE this
        # iteration's update so a non-improving step ends the loop.
        if improvement < config.plateau_threshold:
            stop_reason = STOP_PLATEAU
            break
    else:
        stop_reason = STOP_MAX_ITERATIONS

    # Non-regression guarantee (Req 9.2-9.4). best_score is >= original_score by
    # construction, so final_score = max(best, original) never drops below the
    # original. The OptimizeResult.regressed flag distinguishes the two honest
    # outcomes: when some candidate STRICTLY beats the original we return that
    # best candidate (regressed=False); when no candidate strictly improves on
    # the original (best_score == original_score) we return the ORIGINAL cv0 and
    # flag it so the user knows no honest gain was found (Req 9.4).
    if best_score > original_score:
        return OptimizeResult(
            original_score=original_score,
            final_cv_document=best_cv,
            final_score=best_score,
            history=history,
            regressed=False,
            stop_reason=stop_reason,
            message=_summary_message(stop_reason, best_score, original_score),
        )
    return OptimizeResult(
        original_score=original_score,
        final_cv_document=cv0,
        final_score=original_score,
        history=history,
        regressed=True,
        stop_reason=stop_reason,
        message="no honest improvement found",
    )


def _summary_message(stop_reason: str, best_score: float, original_score: float) -> str:
    """Human-readable summary for the non-regressed result."""
    if best_score > original_score:
        delta = best_score - original_score
        return (
            f"Optimization stopped ({stop_reason}); improved ATS score by "
            f"{delta:.1f} points ({original_score:.1f} -> {best_score:.1f})."
        )
    return (
        f"Optimization stopped ({stop_reason}); no candidate improved on the "
        f"original ATS score ({original_score:.1f}); original retained."
    )


# --------------------------------------------------------------------------- #
# Default (real) hook factories
# --------------------------------------------------------------------------- #
def make_default_score_fn(model_name: str, provider=None) -> ScoreFn:
    """Build the real scorer ``score_fn`` wrapping the hiring-agent pipeline.

    Mirrors the ``/score`` endpoint: flatten the resume to text, run
    ``ResumeEvaluator.evaluate_resume``, and aggregate with
    ``compute_ats_score``. Each scoring call is retried up to
    ``_LLM_MAX_ATTEMPTS`` times because the local model can intermittently
    return invalid/non-conforming JSON; a transient failure no longer aborts
    the run. Only after every attempt fails is ``None`` returned, triggering
    the loop's scorer-failure path (Req 8.6) instead of raising.
    """
    from evaluator import ResumeEvaluator
    from transform import convert_json_resume_to_text

    def _score(cv: JSONResume) -> Optional[float]:
        resume_text = convert_json_resume_to_text(cv)
        last_exc: Optional[Exception] = None
        for attempt in range(1, _LLM_MAX_ATTEMPTS + 1):
            try:
                evaluator = ResumeEvaluator(model_name=model_name)
                evaluation = evaluator.evaluate_resume(resume_text)
                return compute_ats_score(evaluation)
            except Exception as exc:  # noqa: BLE001 - retry transient scorer errors
                last_exc = exc
                logger.warning(
                    "Real scorer attempt %d/%d failed: %s",
                    attempt,
                    _LLM_MAX_ATTEMPTS,
                    exc,
                )
                # Local calls: no backoff sleep between attempts.
        logger.warning(
            "Real scorer failed after %d attempts; reporting scorer failure: %s",
            _LLM_MAX_ATTEMPTS,
            last_exc,
        )
        return None

    return _score


def make_default_optimize_fn(model_name: str, provider) -> OptimizeFn:
    """Build the real LLM rewrite ``optimize_fn`` bound to a provider/model.

    Each rewrite is retried up to ``_LLM_MAX_ATTEMPTS`` times because the local
    model can intermittently return invalid/non-conforming JSON; a transient
    parse/validation/transport error no longer aborts the run. If every attempt
    fails the last exception is RE-RAISED (the ``/optimize-stream`` worker
    catches it and emits a structured ``optimize_failed`` error); rewrite
    failures intentionally do NOT trigger the loop's scorer-failure path.
    """

    def _optimize(cv: JSONResume, jd: str, comfort: Dict[str, str]) -> JSONResume:
        last_exc: Optional[Exception] = None
        for attempt in range(1, _LLM_MAX_ATTEMPTS + 1):
            try:
                return llm_optimize(
                    cv, jd, comfort, provider=provider, model_name=model_name
                )
            except Exception as exc:  # noqa: BLE001 - retry transient rewrite errors
                last_exc = exc
                logger.warning(
                    "Real rewrite attempt %d/%d failed: %s",
                    attempt,
                    _LLM_MAX_ATTEMPTS,
                    exc,
                )
                # Local calls: no backoff sleep between attempts.
        logger.warning(
            "Real rewrite failed after %d attempts; re-raising: %s",
            _LLM_MAX_ATTEMPTS,
            last_exc,
        )
        assert last_exc is not None  # _LLM_MAX_ATTEMPTS >= 1 guarantees this
        raise last_exc

    return _optimize
