"""Honesty enforcement for the JD_Optimizer (Requirements 7.3, 7.4, 7.5).

This module implements :func:`enforce_honesty`, the **hard filter** the
optimize loop applies to every LLM-produced candidate before it is scored
(see ``design.md`` -> "Iterative optimization algorithm"). Its single job is to
guarantee the optimized resume never lies about the user's abilities:

- A skill the user marked ``dont_add`` NEVER appears in the output, even if it
  already existed in the original resume (Property 10, Req 7.3).
- A skill the user marked ``somewhat`` is represented ONLY at a *qualified*
  proficiency -- it is moved into a dedicated skill entry whose ``level`` is a
  qualified value (e.g. "familiar"), never an expert/strong claim, and is never
  promoted into a fabricated highlight (Property 11, Req 7.4).
- Any skill present in the candidate that was NOT in the original resume must
  trace to a recommendation the user marked ``i_know_this`` or ``somewhat``;
  unsourced additions are dropped (Property 12, Req 7.5).

Design notes
------------
* **What is a "skill"?** ``JSONResume.skills`` is a list of :class:`~models.Skill`
  entries, each a *category* (``name``, e.g. "Languages") holding a list of
  individual ``keywords`` (e.g. "Python", "Go"). The honesty constraints apply
  at the granularity of those individual keywords (and, defensively, the
  category ``name`` itself). The ``comfort`` map is therefore keyed by
  individual skill name.
* **Normalization.** Skills are matched case-insensitively after trimming
  surrounding whitespace (see :func:`_norm`). Matching is otherwise exact on the
  normalized token, so "Python" matches "  python " but not "Python 3".
* **Evidence = the original resume's skills.** "Already in the original" /
  "supported by existing evidence" is interpreted as the set of skill names and
  keywords present in ``cv0.skills`` (normalized). This is the directly
  comparable surface for the skill additions this filter governs.
* **Purity.** The function performs no I/O, is deterministic, and never mutates
  its inputs -- it returns a new :class:`~models.JSONResume`.
"""

from __future__ import annotations

from typing import Dict, List, Optional, Set

from models import JSONResume, Skill

# Comfort_Level enum values (see design.md "Comfort_Level and Skill_Recommendation").
DONT_ADD = "dont_add"
SOMEWHAT = "somewhat"
I_KNOW_THIS = "i_know_this"

# The qualified proficiency assigned to ``somewhat`` skills. It is intentionally
# a modest, non-expert claim so the representation can never be read as a strong
# proficiency (Property 11, Req 7.4).
QUALIFIED_LEVEL = "familiar"

# Suffix used to title the dedicated entry that holds qualified ``somewhat``
# skills, keeping them visibly distinct from confidently-claimed skills.
_QUALIFIED_SUFFIX = "(Familiar)"
_QUALIFIED_FALLBACK_NAME = "Additional Skills"


def _norm(value: Optional[str]) -> str:
    """Normalize a skill token for matching: trim + lowercase.

    Non-string / ``None`` values normalize to the empty string so callers can
    cheaply treat them as "no token".
    """
    if not isinstance(value, str):
        return ""
    return value.strip().lower()


def _collect_skill_evidence(resume: JSONResume) -> Set[str]:
    """Return the set of normalized skill tokens present in ``resume``.

    Evidence is drawn from both the skill category ``name`` and each of its
    ``keywords`` so that anything the user already lists in their resume's
    skills section counts as honestly supported.
    """
    evidence: Set[str] = set()
    for entry in resume.skills or []:
        name_token = _norm(entry.name)
        if name_token:
            evidence.add(name_token)
        for keyword in entry.keywords or []:
            keyword_token = _norm(keyword)
            if keyword_token:
                evidence.add(keyword_token)
    return evidence


def enforce_honesty(
    candidate: JSONResume,
    cv0: JSONResume,
    comfort: Dict[str, str],
) -> JSONResume:
    """Apply the honesty hard filter to an optimized candidate resume.

    Args:
        candidate: The LLM-optimized resume to constrain. Not mutated.
        cv0: The original resume, used as the evidence baseline. Not mutated.
        comfort: Map of ``{skill_name: Comfort_Level}`` where Comfort_Level is
            one of ``"i_know_this"``, ``"somewhat"``, or ``"dont_add"``.

    Returns:
        A new :class:`~models.JSONResume` whose ``skills`` have been filtered so
        that:

        * ``dont_add`` skills never appear (Req 7.3);
        * ``somewhat`` *additions* appear only at :data:`QUALIFIED_LEVEL`
          proficiency in a dedicated entry (Req 7.4);
        * every added skill is sourced from ``i_know_this``/``somewhat`` comfort
          or from existing ``cv0`` evidence; unsourced additions are dropped
          (Req 7.5).

        All non-skill content from ``candidate`` is preserved unchanged.
    """
    # Build normalized comfort lookups. A later duplicate (case-insensitive)
    # simply overrides an earlier one -- deterministic for a given dict order.
    comfort_lookup: Dict[str, str] = {}
    for skill_name, level in (comfort or {}).items():
        token = _norm(skill_name)
        if token:
            comfort_lookup[token] = level

    dont_add: Set[str] = {t for t, lvl in comfort_lookup.items() if lvl == DONT_ADD}
    somewhat: Set[str] = {t for t, lvl in comfort_lookup.items() if lvl == SOMEWHAT}
    i_know: Set[str] = {t for t, lvl in comfort_lookup.items() if lvl == I_KNOW_THIS}

    cv0_evidence = _collect_skill_evidence(cv0)

    # Work on a deep copy so inputs are never mutated (purity guarantee).
    result = candidate.model_copy(deep=True)

    cleaned_entries: List[Skill] = []
    # Qualified ``somewhat`` additions, grouped by their original category so we
    # can re-emit them with a qualified level. ``order`` preserves first-seen
    # category order for deterministic output.
    somewhat_by_category: Dict[str, List[str]] = {}
    somewhat_order: List[str] = []

    for entry in result.skills or []:
        entry_name_token = _norm(entry.name)

        # Drop an entire category if the category name itself is marked
        # ``dont_add`` -- it (and its keywords) must never appear (Req 7.3).
        if entry_name_token and entry_name_token in dont_add:
            continue

        original_keywords = entry.keywords or []
        kept_keywords: List[str] = []

        for keyword in original_keywords:
            token = _norm(keyword)
            if not token:
                continue  # drop empty / non-string keywords

            if token in dont_add:
                continue  # Property 10: never appears (Req 7.3)

            if token in cv0_evidence:
                # Already in the original resume -> preserve as-is. Existing
                # evidence takes precedence over comfort gating; we only
                # constrain *additions*.
                kept_keywords.append(keyword)
                continue

            # This keyword is an ADDITION (not present in cv0). It survives only
            # if the user sourced it via comfort (Req 7.5 / Property 12).
            if token in somewhat:
                category = entry.name or _QUALIFIED_FALLBACK_NAME
                bucket = somewhat_by_category.get(category)
                if bucket is None:
                    bucket = []
                    somewhat_by_category[category] = bucket
                    somewhat_order.append(category)
                if keyword not in bucket:
                    bucket.append(keyword)
            elif token in i_know:
                kept_keywords.append(keyword)
            # else: unsourced addition -> dropped (Property 12, Req 7.5)

        new_entry = entry.model_copy(deep=True)
        new_entry.keywords = kept_keywords

        # Keep the entry if it still has keywords, or if it never had any
        # (a bare category placeholder is preserved). An entry that originally
        # had keywords but lost them all is dropped to avoid empty noise.
        if kept_keywords or not original_keywords:
            cleaned_entries.append(new_entry)

    # Emit qualified ``somewhat`` additions in dedicated entries so their
    # proficiency can never read as expert/strong (Property 11, Req 7.4).
    for category in somewhat_order:
        keywords = somewhat_by_category[category]
        if not keywords:
            continue
        base = category.strip() if isinstance(category, str) and category.strip() else _QUALIFIED_FALLBACK_NAME
        cleaned_entries.append(
            Skill(
                name=f"{base} {_QUALIFIED_SUFFIX}",
                level=QUALIFIED_LEVEL,
                keywords=keywords,
            )
        )

    result.skills = cleaned_entries
    return result
