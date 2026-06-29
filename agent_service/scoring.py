"""Pure ATS scoring logic.

This module factors the resume score aggregation out of ``score.py``'s
``print_evaluation_results`` (which mixes the calculation with console output)
into a single pure function, :func:`compute_ats_score`. Keeping it pure (no
I/O, no LLM calls) lets it be property-tested independently (Property 13) and
reused by the ``/score`` endpoint.

The constants below mirror ``evaluator.py`` exactly. ``MIN_FINAL_SCORE`` and
``MAX_FINAL_SCORE`` are the final-score clamp bounds; the per-category maximums
are the fixed scoring-rubric caps (NOT the LLM-supplied ``CategoryScore.max``,
which may differ from the rubric).
"""

from models import EvaluationData

# Final-score clamp bounds. These mirror the constants in ``evaluator.py``
# (MIN_FINAL_SCORE = -20, MAX_FINAL_SCORE = 120) and are redefined here so the
# scoring logic stays a standalone, dependency-light module.
MIN_FINAL_SCORE = -20
MAX_FINAL_SCORE = 120

# Fixed per-category maximums from the scoring rubric. Each category's raw
# score is capped at its rubric maximum before aggregation. These are the
# authoritative caps and intentionally do NOT use ``CategoryScore.max`` from
# the evaluation payload, which is LLM-provided and may not match the rubric.
CATEGORY_MAXES = {
    "open_source": 35,
    "self_projects": 30,
    "production": 25,
    "technical_skills": 10,
}


def compute_ats_score(evaluation: EvaluationData) -> float:
    """Compute the final ATS score from an evaluation.

    Aggregation rules (mirroring ``score.py`` + ``evaluator.py``):

    1. Sum each category score, capped at its fixed rubric maximum
       (open_source 35, self_projects 30, production 25, technical_skills 10).
    2. Add ``bonus_points.total``.
    3. Subtract ``deductions.total``.
    4. Clamp the result to ``[MIN_FINAL_SCORE, MAX_FINAL_SCORE]`` (-20..120).

    This function is pure: it performs no I/O and makes no LLM calls.

    Args:
        evaluation: The structured evaluation result to aggregate.

    Returns:
        The final ATS score as a float, clamped to [-20, 120].
    """
    scores = evaluation.scores

    total = 0.0
    total += min(scores.open_source.score, CATEGORY_MAXES["open_source"])
    total += min(scores.self_projects.score, CATEGORY_MAXES["self_projects"])
    total += min(scores.production.score, CATEGORY_MAXES["production"])
    total += min(scores.technical_skills.score, CATEGORY_MAXES["technical_skills"])

    # Bonus points add, deductions subtract (deductions stored as positive).
    total += evaluation.bonus_points.total
    total -= evaluation.deductions.total

    # Clamp to the final-score bounds.
    if total < MIN_FINAL_SCORE:
        return float(MIN_FINAL_SCORE)
    if total > MAX_FINAL_SCORE:
        return float(MAX_FINAL_SCORE)
    return float(total)
