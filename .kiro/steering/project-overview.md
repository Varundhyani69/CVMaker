# Project Overview — LaTeX CV Optimizer

> This steering file is auto-loaded by Kiro in every session. It captures the project
> goal, key decisions, and how to resume work. Read this first when continuing the project.

## Goal

A **local-only desktop app** that lets the user (a 4th-year engineering student) build and
optimize an ATS-friendly CV using their university LaTeX template. It is built **on top of /
alongside** the existing HackerRank `hiring-agent` Python repo in this workspace, reusing that
repo's LLM provider layer, PDF→JSON Resume extraction, JSON Resume schema, and scoring engine.

There are **two features**:

1. **Manual CV Builder** — Two-pane UI: editable form fields on the left, live PDF preview on
   the right (exportable to PDF). Renders through the university LaTeX template. Covers all
   template sections and supports **adding / removing / reordering** sections for future needs
   (e.g. an Internship/Experience section the user doesn't have yet).

2. **CV + JD Optimizer** — User provides their current CV (PDF upload or saved JSON) + a job
   description. The tool optimizes the CV to maximize ATS score **without lying/fabricating**.
   It includes a per-skill **"flexibility / comfort level"** control: for each recommended
   skill the user marks "I know this" / "somewhat / kind of" / "don't add", and optimization
   respects those honesty limits. Runs an iterative optimize→score loop until the score
   plateaus, and never returns a CV that scores below the original.

Each feature is validated against the existing `hiring-agent` scorer to confirm favorable output.

## Key Decisions (already made)

- **Stack:** Electron desktop app + React renderer (TypeScript). Local Python **Agent_Service**
  (FastAPI on `127.0.0.1`) wraps the `hiring-agent` modules and exposes
  `/health`, `/extract`, `/score`, `/recommend-skills`, `/optimize`.
- **LaTeX engine:** system **XeLaTeX** (the template uses `fontspec` + Arial, so pdfLaTeX won't
  work). Template lives at `cv-optimizer/templates/base_cv_template.tex` (the user's real
  university template — preserve its preamble, colors, spacing, and fonts verbatim).
- **Local-only:** no cloud/network egress. Default local LLM is **Ollama**; the model is
  configurable via `DEFAULT_MODEL` (code is model-agnostic). Gemini is opt-in only.
- **Persistence:** CVs saved as JSON files in a local `saved-cvs/` library.
- **Optimizer loop defaults:** plateau threshold = 1.0 ATS point, max 5 iterations.
  Honesty enforcement is a hard filter applied to every candidate before scoring.
- **Build order:** Agent_Service first → Electron shell + supervisor → LaTeX renderer →
  persistence → Feature 1 (validated against scorer) → Feature 2 (validated against scorer).

## Open Decision — LLM Model Choice

The default in the existing repo is `gemma3:4b`, but for this app's structured-extraction and
constrained-rewriting work, a stronger **Qwen2.5 instruct** model is preferred where hardware
allows. The user is selecting based on their GPU/RAM. Rough guide (Ollama, Q4):

| Hardware | Suggested model | RAM/VRAM to run (~32K ctx) |
|---|---|---|
| 8 GB VRAM / modest laptop | `gemma3:4b` or `qwen2.5:7b` | ~5–9 GB |
| 12–16 GB VRAM | `qwen2.5:14b` or `gemma3:12b` | ~11–14 GB |
| 24 GB+ VRAM | `qwen2.5:32b` | ~22–26 GB |

Tip: the repo sets a 32K context (`num_ctx = 32768` in `models.py`). For this use case (one CV +
one JD) it can be lowered to ~8K to save memory with no real downside.

**TODO when resuming:** confirm the user's chosen model and set it as `DEFAULT_MODEL`.

## The Full Spec

The detailed, authoritative plan lives in the spec (also pushed to GitHub):

- `.kiro/specs/latex-cv-optimizer/requirements.md` — 9 EARS requirements + glossary
- `.kiro/specs/latex-cv-optimizer/design.md` — architecture, data models, API, algorithm, 16 correctness properties
- `.kiro/specs/latex-cv-optimizer/tasks.md` — the implementation task list with a dependency graph

When resuming, open `tasks.md` and continue from the first unchecked task.

## Local Setup Required (Linux)

The user is moving from Windows to Linux. Before building/running, ensure these are installed:

- **Node.js** (for Electron + React)
- **TeX Live** with `xelatex` (needs `fontspec`, `xcolor`, `enumitem`, `titlesec`,
  `tabularx`, `fontawesome5`); install Arial or substitute a metrically-compatible font if Arial
  isn't available on Linux — note the template hardcodes `\setmainfont{Arial}`.
- **Ollama** running (`ollama serve`) with a model pulled (e.g. `ollama pull qwen2.5:14b`)
- **Python 3.11+** for the existing `hiring-agent` repo (see its README)

Note: `\setmainfont{Arial}` may need attention on Linux — Arial is not installed by default.
Either install the Arial font (e.g. via `ttf-mscorefonts-installer`) or swap to a close
substitute like `Liberation Sans` / `Arimo` in the template.

## Current Status

- Spec is complete (requirements, design, tasks) and approved by the user.
- The user's real LaTeX template is saved at `cv-optimizer/templates/base_cv_template.tex`.
- **No implementation code written yet.** Next step is to start executing tasks from `tasks.md`.
