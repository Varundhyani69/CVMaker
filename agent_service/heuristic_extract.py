"""Deterministic (no-LLM) resume parser for the LaTeX CV Optimizer.

This module provides :func:`heuristic_extract`, a *pure* function that turns the
plain/markdown text produced by ``PDFHandler.extract_text_from_pdf`` (pymupdf's
``to_markdown``) into a :class:`models.JSONResume` **without calling any LLM**.

Why this exists
---------------
The original extraction path issues six sequential local-LLM calls (one per
section). On a 4GB-VRAM laptop that takes minutes *and* aborts entirely if any
one section returns invalid JSON. Because the app's own CVs follow a regular
layout (the university LaTeX template), the extracted text is highly regular and
can be parsed deterministically in well under a second.

This parser is therefore wired as the **primary** extraction path; the LLM path
remains a fallback for inputs this parser cannot confidently handle (see
:meth:`pdf.PDFHandler.extract_json_fast`).

Design rules
------------
- **Pure**: no I/O, no network, no LLM. Input text in, ``Optional[JSONResume]`` out.
- **Never invent data**: every field is sourced from the text. Missing sections
  simply stay empty.
- **Resilient**: tolerant of markdown noise (``#``, ``**bold**``, ``_italic_``,
  ``[text](url)`` links), wrapped/continuation lines, and missing sections.
- **Confidence gate**: returns ``None`` (so the caller falls back to the LLM)
  only when it can find neither a name nor any of skills/projects/education.
  Otherwise it returns whatever it parsed (partial results are fine).

The text format it targets (one real example) looks like::

    # **Varun Dhyani**

    [LinkedIn: https://...](https://...) [Email: a@b.com](mailto:a@b.com)
    [GitHub: https://...](https://...) Mobile: +91-7830635110

    **SKILLS**

    **Languages:** JavaScript, Java
    **Backend:** Node.js, Express.js, ...

    **PROJECTS**

    - **RetailPOS** _|_ **Subtitle** _|_ [GitHub](url) _[|](url)_ [Live](url) Jun '25 - Present
       - Architected ...
       - **Tech** : Java, Spring Boot, ...

    **EDUCATION**

    - **Lovely Professional University** Phagwara, Punjab
    Bachelor of Technology - CSE; **CGPA: 7.7** Aug '23 - Present
"""

from __future__ import annotations

import re
from typing import List, Optional, Tuple

from models import (
    Award,
    Basics,
    Certificate,
    Education,
    JSONResume,
    Profile,
    Project,
    Skill,
    Work,
)

# --------------------------------------------------------------------------- #
# Shared regexes / constants
# --------------------------------------------------------------------------- #

# Markdown inline link: [display text](href)
_MD_LINK_RE = re.compile(r"\[([^\]]*)\]\(([^)]+)\)")
# A bare URL anywhere in a line.
_URL_RE = re.compile(r"https?://[^\s)\]]+")
# An email address (also matches the address inside a mailto: link once stripped).
_EMAIL_RE = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")

# Month tokens are capitalized abbreviations in this template (e.g. "Jun '25").
# Kept case-sensitive on purpose so common words ("may", "march") inside prose
# are not mistaken for dates.
_MONTHS = r"(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)"
# A single date like "Jun '25", "Sep 2025", "Nov ’24" (curly or straight quote).
_DATE = rf"{_MONTHS}[a-z]*\.?\s*['’`]?\s*\d{{2,4}}"
# A date *range* "Jun '25 - Present" / "Jul '25 - Oct '25" (en/em/hyphen dash).
_DATE_RANGE_RE = re.compile(rf"({_DATE})\s*[–—-]\s*(Present|{_DATE})")
_SINGLE_DATE_RE = re.compile(_DATE)

# En-dash / em-dash used to separate a title from its issuer/area (NOT a plain
# hyphen, which appears inside words like "Full-Stack").
_LONG_DASH_RE = re.compile(r"\s+[–—]\s+")

# Known section headings -> canonical JSONResume section key. Compared after the
# heading line is normalized (markdown stripped, uppercased, trailing ':' removed).
_SECTION_HEADINGS = {
    "SKILLS": "skills",
    "TECHNICAL SKILLS": "skills",
    "PROJECTS": "projects",
    "PERSONAL PROJECTS": "projects",
    "CERTIFICATIONS": "certificates",
    "CERTIFICATION": "certificates",
    "CERTIFICATES": "certificates",
    "ACHIEVEMENTS": "awards",
    "ACHIEVEMENT": "awards",
    "AWARDS": "awards",
    "HONORS": "awards",
    "EXPERIENCE": "work",
    "EXPERIENCES": "work",
    "OTHER EXPERIENCES": "work",
    "OTHER EXPERIENCE": "work",
    "WORK EXPERIENCE": "work",
    "WORK": "work",
    "EMPLOYMENT": "work",
    "EDUCATION": "education",
}

# Labels (case-insensitive) that mark a sub-bullet as a technologies/skills line
# rather than a regular highlight.
_TECH_LABELS = ("tech", "technologies", "stack", "skills", "tools")


# --------------------------------------------------------------------------- #
# Low-level text helpers
# --------------------------------------------------------------------------- #
def _extract_links(text: str) -> List[Tuple[str, str]]:
    """Return ``[(display_text, href), ...]`` for every markdown link in ``text``."""
    return [(m.group(1), m.group(2)) for m in _MD_LINK_RE.finditer(text)]


def _strip_md(text: str) -> str:
    """Remove markdown decoration, keeping human-readable content.

    - ``[text](url)`` -> ``text``
    - ``_|_`` (italic pipe separator) -> ``|``
    - ``**bold**`` / ``_italic_`` markers removed
    - leading ``#`` heading markers removed
    Whitespace is collapsed and trimmed.
    """
    text = _MD_LINK_RE.sub(lambda m: m.group(1), text)
    # Normalize Unicode lookalikes that pymupdf sometimes emits (e.g. the Greek
    # question mark U+037E renders as ';' but is not an ASCII semicolon).
    text = text.replace("\u037e", ";")
    text = text.replace("_|_", "|")
    text = text.replace("**", "")
    # Remove paired italic underscores: _word_ -> word
    text = re.sub(r"_([^_]*)_", r"\1", text)
    # Drop any leftover lone markdown markers.
    text = text.replace("_", "").replace("#", "").replace("*", "")
    return re.sub(r"\s+", " ", text).strip()


def _split_dates(text: str) -> Tuple[Optional[str], Optional[str], str]:
    """Pull a trailing date (range or single) off ``text``.

    Returns ``(start, end, remainder)``. ``remainder`` is ``text`` with the
    matched date removed (trimmed). For a single date, ``start`` holds it and
    ``end`` is ``None``.
    """
    m = _DATE_RANGE_RE.search(text)
    if m:
        start = _norm_date(m.group(1))
        end = _norm_date(m.group(2))
        remainder = (text[: m.start()] + text[m.end():]).strip(" -–—|;,")
        return start, end, remainder.strip()

    m = _SINGLE_DATE_RE.search(text)
    if m:
        single = _norm_date(m.group(0))
        remainder = (text[: m.start()] + text[m.end():]).strip(" -–—|;,")
        return single, None, remainder.strip()

    return None, None, text.strip()


def _norm_date(text: str) -> str:
    """Normalize a date token: collapse spaces, drop the curly apostrophe."""
    if text is None:
        return text
    cleaned = re.sub(r"\s+", " ", text).strip()
    return cleaned.replace("’", "").replace("`", "").replace("'", "").replace("  ", " ")


def _first_url(text: str) -> Optional[str]:
    """Return the first bare URL in ``text`` (after any markdown), else ``None``."""
    m = _URL_RE.search(text)
    return m.group(0) if m else None


# --------------------------------------------------------------------------- #
# Section splitting
# --------------------------------------------------------------------------- #
def _normalize_heading(line: str) -> Optional[str]:
    """If ``line`` is a known section heading, return its canonical key, else None."""
    stripped = line.strip()
    if not stripped or len(stripped) > 48:
        return None
    norm = _strip_md(stripped).rstrip(":").strip().upper()
    return _SECTION_HEADINGS.get(norm)


def _split_sections(text: str) -> Tuple[List[str], dict]:
    """Split raw text into the header block and named sections.

    Returns ``(header_lines, sections)`` where ``sections`` maps a canonical key
    (``skills``/``projects``/``certificates``/``awards``/``work``/``education``)
    to the list of raw lines beneath that heading. Everything above the first
    recognized heading is the header block.
    """
    header: List[str] = []
    sections: dict = {}
    current: Optional[List[str]] = header

    for raw in text.splitlines():
        key = _normalize_heading(raw)
        if key is not None:
            current = sections.setdefault(key, [])
            continue
        if current is not None:
            current.append(raw)

    return header, sections


# --------------------------------------------------------------------------- #
# Header / basics
# --------------------------------------------------------------------------- #
def _username_from_url(url: str) -> Optional[str]:
    """Best-effort username = last non-empty path segment of ``url``."""
    cleaned = url.split("?")[0].rstrip("/")
    parts = [p for p in cleaned.split("/") if p]
    if not parts:
        return None
    last = parts[-1]
    # Skip protocol/host-only URLs.
    if "." in last and "/" not in url.split("//")[-1]:
        return None
    return last or None


def _parse_header(header_lines: List[str]) -> Optional[Basics]:
    """Parse the header block into a :class:`Basics` (name, email, phone, profiles)."""
    # Name: first substantial line (cleaned of markdown).
    name: Optional[str] = None
    for raw in header_lines:
        if not raw.strip():
            continue
        candidate = _strip_md(raw)
        if candidate:
            name = candidate
            break

    full_text = "\n".join(header_lines)
    links = _extract_links(full_text)

    email: Optional[str] = None
    phone: Optional[str] = None
    profiles: List[Profile] = []

    seen_networks = set()

    for disp, href in links:
        lower = f"{disp} {href}".lower()
        if href.lower().startswith("mailto:"):
            email = email or href.split(":", 1)[1].strip()
            continue
        if "linkedin" in lower:
            if "linkedin" not in seen_networks:
                profiles.append(
                    Profile(
                        network="LinkedIn",
                        username=_username_from_url(href),
                        url=href,
                    )
                )
                seen_networks.add("linkedin")
            continue
        if "github" in lower:
            if "github" not in seen_networks:
                profiles.append(
                    Profile(
                        network="GitHub",
                        username=_username_from_url(href),
                        url=href,
                    )
                )
                seen_networks.add("github")
            continue

    # Email fallback: scan the whole header text.
    if email is None:
        m = _EMAIL_RE.search(full_text)
        if m:
            email = m.group(0)

    # Phone: prefer an explicit "Mobile:/Phone:" label, else a bare number.
    phone_label = re.search(
        r"(?:Mobile|Phone|Tel|Mob|Contact)\s*[:\-]?\s*([+\d][\d\s\-()]{6,}\d)",
        full_text,
        re.IGNORECASE,
    )
    if phone_label:
        phone = phone_label.group(1).strip()
    else:
        m = re.search(r"\+?\d[\d\s\-()]{7,}\d", full_text)
        if m:
            phone = m.group(0).strip()

    if not name:
        return None

    return Basics(
        name=name,
        email=email,
        phone=phone,
        url=None,
        profiles=profiles or None,
    )


# --------------------------------------------------------------------------- #
# Skills
# --------------------------------------------------------------------------- #
def _parse_skills(lines: List[str]) -> List[Skill]:
    """Parse "Label: a, b, c" rows into :class:`Skill` entries.

    Lines without a leading ``Label:`` are treated as wrapped continuations of
    the previous row. Values split on commas, with ``;`` as a secondary
    separator only when present.
    """
    skills: List[Skill] = []
    for raw in lines:
        if not raw.strip():
            continue
        cleaned = _strip_md(raw)
        if not cleaned:
            continue

        m = re.match(r"^([A-Za-z][\w &/+.\-]{0,39}?):\s*(.+)$", cleaned)
        if m:
            label = m.group(1).strip()
            values = m.group(2).strip()
            skills.append(Skill(name=label, keywords=_split_keywords(values)))
        elif skills:
            # Continuation of the previous skill row.
            extra = _split_keywords(cleaned)
            prev = skills[-1]
            prev.keywords = (prev.keywords or []) + extra
    return skills


def _split_keywords(values: str) -> List[str]:
    """Split a skill value string on commas (and ';' as a secondary separator)."""
    parts: List[str] = []
    # Treat ';' as an additional separator only when it appears.
    chunks = re.split(r"[;,]", values) if ";" in values else values.split(",")
    for chunk in chunks:
        kw = chunk.strip()
        if kw:
            parts.append(kw)
    return parts


# --------------------------------------------------------------------------- #
# Bullet-list helpers (projects / work)
# --------------------------------------------------------------------------- #
def _is_top_bullet(raw: str) -> bool:
    """A top-level item: starts at column 0 with a '-'/'*' bullet."""
    return bool(raw) and not raw[0].isspace() and bool(re.match(r"^[-*]\s+", raw.strip()))


def _is_sub_bullet(raw: str) -> bool:
    """A sub-bullet: indented, then a '-'/'*' bullet."""
    return bool(raw) and raw[0].isspace() and bool(re.match(r"^[-*]\s+", raw.strip()))


def _bullet_content(raw: str) -> str:
    """Strip the leading '-'/'*' bullet marker from a (stripped) line."""
    return re.sub(r"^[-*]\s+", "", raw.strip())


def _is_tech_line(text: str) -> Tuple[bool, str]:
    """Return ``(is_tech, values)`` if ``text`` is a "Tech: ..." style sub-line."""
    m = re.match(r"^([A-Za-z][\w &/]{0,20}?)\s*:\s*(.+)$", text)
    if m and m.group(1).strip().lower() in _TECH_LABELS:
        return True, m.group(2).strip()
    return False, ""


# --------------------------------------------------------------------------- #
# Projects
# --------------------------------------------------------------------------- #
def _parse_projects(lines: List[str]) -> List[Project]:
    """Parse the PROJECTS section into :class:`Project` entries.

    Each top-level bullet starts a new project; its title carries the name
    (before the first ``|``), an optional subtitle (description), and GitHub/Live
    links. Indented sub-bullets become highlights, except a "Tech:" sub-line
    which populates ``technologies``. Non-bullet lines are wrapped continuations
    of the previous sub-bullet/tech line.
    """
    projects: List[Project] = []
    current: Optional[dict] = None
    # Where a continuation line should be appended: ("highlight", idx) | ("tech",) | None
    pending: Optional[tuple] = None

    def finalize(proj: dict) -> None:
        technologies = None
        if proj["tech_raw"]:
            technologies = _split_keywords(proj["tech_raw"])
        projects.append(
            Project(
                name=proj["name"],
                description=proj["description"],
                url=proj["url"],
                startDate=proj["start"],
                endDate=proj["end"],
                technologies=technologies,
                highlights=proj["highlights"] or None,
            )
        )

    for raw in lines:
        if not raw.strip():
            continue

        if _is_top_bullet(raw):
            if current is not None:
                finalize(current)
            current = _new_project(_bullet_content(raw))
            pending = ("title",)
            continue

        if current is None:
            continue

        if _is_sub_bullet(raw):
            content = _bullet_content(raw)
            cleaned = _strip_md(content)
            is_tech, values = _is_tech_line(cleaned)
            if is_tech:
                current["tech_raw"] = values
                pending = ("tech",)
            else:
                current["highlights"].append(cleaned)
                pending = ("highlight", len(current["highlights"]) - 1)
        else:
            # Continuation of the previous logical line.
            cleaned = _strip_md(raw)
            if not cleaned or pending is None:
                continue
            if pending[0] == "tech":
                current["tech_raw"] = f"{current['tech_raw']}, {cleaned}".strip(", ")
            elif pending[0] == "highlight":
                idx = pending[1]
                current["highlights"][idx] = f"{current['highlights'][idx]} {cleaned}".strip()
            # (title continuations are ignored; the name is already captured)

    if current is not None:
        finalize(current)

    return projects


def _new_project(title_raw: str) -> dict:
    """Parse a project title line into the working dict used by :func:`_parse_projects`."""
    links = _extract_links(title_raw)

    # Pick a URL: prefer GitHub, then Live/Demo, then any link, then bare URL.
    url = None
    github_url = None
    live_url = None
    for disp, href in links:
        d = disp.lower()
        if "github" in d or "github.com" in href.lower():
            github_url = github_url or href
        elif "live" in d or "demo" in d or "deploy" in d:
            live_url = live_url or href
    if links and url is None:
        url = github_url or live_url or links[0][1]
    if url is None:
        url = _first_url(title_raw)

    # Clean the title text and peel off any trailing date range.
    cleaned = _strip_md(title_raw)
    start, end, remainder = _split_dates(cleaned)

    # Split on '|' into name | subtitle | link-labels.
    parts = [p.strip() for p in remainder.split("|") if p.strip()]
    name = parts[0] if parts else remainder.strip()

    description = None
    _link_labels = {"github", "live", "demo", "portfolio", "website", "link", "code"}
    for part in parts[1:]:
        if part.lower() in _link_labels:
            continue
        description = part
        break

    return {
        "name": name or None,
        "description": description,
        "url": url,
        "start": start,
        "end": end,
        "tech_raw": None,
        "highlights": [],
    }


# --------------------------------------------------------------------------- #
# Work / Other Experiences
# --------------------------------------------------------------------------- #
def _parse_work(lines: List[str]) -> List[Work]:
    """Parse the WORK/OTHER EXPERIENCES section into :class:`Work` entries."""
    work: List[Work] = []
    current: Optional[dict] = None
    pending: Optional[tuple] = None

    def finalize(item: dict) -> None:
        work.append(
            Work(
                name=item["name"],
                position=item["position"],
                url=item["url"],
                startDate=item["start"],
                endDate=item["end"],
                highlights=item["highlights"] or None,
            )
        )

    for raw in lines:
        if not raw.strip():
            continue

        if _is_top_bullet(raw):
            if current is not None:
                finalize(current)
            current = _new_work(_bullet_content(raw))
            pending = ("title",)
            continue

        if current is None:
            continue

        if _is_sub_bullet(raw):
            content = _bullet_content(raw)
            cleaned = _strip_md(content)
            is_meta, _ = _is_tech_line(cleaned)
            if is_meta:
                # "Skills:/Tech:" meta line — not a Work field; skip from highlights.
                pending = ("meta",)
            else:
                current["highlights"].append(cleaned)
                pending = ("highlight", len(current["highlights"]) - 1)
        else:
            cleaned = _strip_md(raw)
            if not cleaned or pending is None:
                continue
            if pending[0] == "highlight":
                idx = pending[1]
                current["highlights"][idx] = f"{current['highlights'][idx]} {cleaned}".strip()

    if current is not None:
        finalize(current)

    return work


def _new_work(title_raw: str) -> dict:
    """Parse a work title line into the working dict used by :func:`_parse_work`."""
    links = _extract_links(title_raw)
    url = links[0][1] if links else _first_url(title_raw)

    # Position is the bold token (first **...**); fall back to the cleaned title.
    position = None
    m = re.search(r"\*\*(.+?)\*\*", title_raw)
    if m:
        position = m.group(1).strip()

    cleaned = _strip_md(title_raw)
    start, end, remainder = _split_dates(cleaned)

    # Company/name: the first link's display text (minus a leading dash), if any.
    name = None
    if links:
        disp = _strip_md(links[0][0]).lstrip("-–— ").strip()
        # Drop a trailing '|' separator fragment.
        disp = disp.split("|")[0].strip()
        if disp:
            name = disp

    if position is None:
        # No bold token: take the part before the first '|' as the position.
        position = remainder.split("|")[0].strip() or None

    return {
        "name": name,
        "position": position,
        "url": url,
        "start": start,
        "end": end,
        "highlights": [],
    }


# --------------------------------------------------------------------------- #
# Certificates / Awards (bullet entries, optional continuation)
# --------------------------------------------------------------------------- #
def _group_bullet_entries(lines: List[str]) -> List[str]:
    """Group raw lines into one merged string per bullet entry.

    A new entry begins at a line that contains a bullet marker (``•``) near its
    start or starts with ``-``/``*``; other non-empty lines are appended as
    continuations of the current entry (e.g. a date that wrapped to its own line).
    """
    entries: List[str] = []
    for raw in lines:
        if not raw.strip():
            continue
        head = raw.lstrip()[:6]
        starts_entry = ("•" in head) or bool(re.match(r"^[-*]\s+", raw.strip()))
        if starts_entry or not entries:
            entries.append(raw.strip())
        else:
            entries[-1] = f"{entries[-1]} {raw.strip()}".strip()
    return entries


def _parse_certificates(lines: List[str]) -> List[Certificate]:
    """Parse the CERTIFICATIONS section into :class:`Certificate` entries.

    Each bullet -> ``name`` (text before the issuer dash), ``issuer`` (after the
    dash), ``date`` (trailing month/year), ``url`` (any link).
    """
    certs: List[Certificate] = []
    for entry in _group_bullet_entries(lines):
        url = None
        links = _extract_links(entry)
        if links:
            url = links[0][1]
        else:
            url = _first_url(entry)

        cleaned = _strip_md(entry).lstrip("•").strip()
        date, _end, remainder = _split_dates(cleaned)

        name = remainder
        issuer = None
        split = _LONG_DASH_RE.split(remainder)
        if len(split) >= 2:
            name = split[0].strip()
            issuer = split[-1].strip()

        if not name:
            continue
        certs.append(Certificate(name=name, issuer=issuer, date=date, url=url))
    return certs


def _parse_awards(lines: List[str]) -> List[Award]:
    """Parse the ACHIEVEMENTS section into :class:`Award` entries.

    Each bullet -> ``title`` (text), ``date`` (trailing month/year if present).
    """
    awards: List[Award] = []
    for entry in _group_bullet_entries(lines):
        cleaned = _strip_md(entry).lstrip("•").strip()
        date, _end, remainder = _split_dates(cleaned)
        title = remainder.strip() or cleaned
        if not title:
            continue
        awards.append(Award(title=title, date=date))
    return awards


# --------------------------------------------------------------------------- #
# Education
# --------------------------------------------------------------------------- #
def _parse_education(lines: List[str]) -> List[Education]:
    """Parse the EDUCATION section into :class:`Education` entries.

    Each entry is a top-level bullet (``- **Institution** Location``) followed by
    a degree line (``Degree - Area; **CGPA/Percentage: X** dates``).
    """
    education: List[Education] = []
    current: Optional[dict] = None

    def finalize(item: dict) -> None:
        education.append(
            Education(
                institution=item["institution"],
                area=item["area"],
                studyType=item["studyType"],
                score=item["score"],
                startDate=item["start"],
                endDate=item["end"],
            )
        )

    for raw in lines:
        if not raw.strip():
            continue

        if _is_top_bullet(raw):
            if current is not None:
                finalize(current)
            current = _new_education(_bullet_content(raw))
        else:
            if current is None:
                continue
            _apply_education_degree_line(current, raw)

    if current is not None:
        finalize(current)

    return education


def _new_education(title_raw: str) -> dict:
    """Parse the institution line: bold institution + trailing location text."""
    institution = None
    m = re.search(r"\*\*(.+?)\*\*", title_raw)
    if m:
        institution = m.group(1).strip()
        # Location is whatever follows the bold institution name.
        rest = title_raw[m.end():]
        location = _strip_md(rest).strip(" ,")  # noqa: F841 - retained for clarity
    else:
        institution = _strip_md(title_raw) or None

    return {
        "institution": institution,
        "area": None,
        "studyType": None,
        "score": None,
        "start": None,
        "end": None,
    }


def _apply_education_degree_line(current: dict, raw: str) -> None:
    """Parse the degree/score/date line and fill the current education entry."""
    cleaned = _strip_md(raw)
    if not cleaned:
        return

    # Score: "CGPA: 7.7" or "Percentage: 78".
    score_m = re.search(r"((?:CGPA|GPA|Percentage|Percent|Marks)\s*[:\-]?\s*[\d.]+%?)", cleaned, re.IGNORECASE)
    if score_m:
        current["score"] = score_m.group(1).strip()
        cleaned = (cleaned[: score_m.start()] + cleaned[score_m.end():]).strip(" ;,")

    start, end, remainder = _split_dates(cleaned)
    current["start"] = start
    current["end"] = end

    # Degree portion is whatever remains before a ';' separator.
    degree = remainder.split(";")[0].strip(" ;,")
    if degree:
        split = _LONG_DASH_RE.split(degree)
        if len(split) >= 2:
            current["studyType"] = split[0].strip()
            current["area"] = split[1].strip()
        else:
            current["studyType"] = degree


# --------------------------------------------------------------------------- #
# Public entry point
# --------------------------------------------------------------------------- #
def heuristic_extract(text: str) -> Optional[JSONResume]:
    """Deterministically parse resume ``text`` into a :class:`JSONResume`.

    Returns the parsed resume on success, or ``None`` (low confidence) when the
    text yields neither a name nor any of skills/projects/education — the signal
    for the caller to fall back to the LLM extraction path.

    This function is pure: it performs no I/O and never calls an LLM.
    """
    if not text or not text.strip():
        return None

    header_lines, sections = _split_sections(text)

    basics = _parse_header(header_lines)
    skills = _parse_skills(sections.get("skills", []))
    projects = _parse_projects(sections.get("projects", []))
    certificates = _parse_certificates(sections.get("certificates", []))
    awards = _parse_awards(sections.get("awards", []))
    work = _parse_work(sections.get("work", []))
    education = _parse_education(sections.get("education", []))

    # Confidence gate: need a name OR at least one of skills/projects/education.
    has_name = basics is not None and bool(basics.name)
    has_core = bool(skills) or bool(projects) or bool(education)
    if not has_name and not has_core:
        return None

    return JSONResume(
        basics=basics,
        work=work or None,
        education=education or None,
        awards=awards or None,
        certificates=certificates or None,
        skills=skills or None,
        projects=projects or None,
    )
