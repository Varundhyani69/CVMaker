# Design Document

## Overview

The LaTeX CV Optimizer is a local-only Electron desktop application (React renderer) that authors and optimizes a CV through the existing university LaTeX template and validates every result against the existing `hiring-agent` scorer. It reuses four repository capabilities directly:

- **PDF → JSON Resume extraction** — `pdf.py` (`PDFHandler.extract_json_from_pdf`)
- **JSON Resume schema** — `models.py` (`JSONResume`, `Basics`, `Skill`, `Project`, `Education`, `Award`, `Certificate`, …)
- **Scoring engine** — `evaluator.py` (`ResumeEvaluator.evaluate_resume`) producing `EvaluationData`, with total-score aggregation logic mirrored from `score.py`
- **LLM provider layer** — `models.py` (`OllamaProvider`, `GeminiProvider`) via `llm_utils.initialize_llm_provider`, default model `gemma3:4b`

The application has three runtime tiers: the Electron **main process** (lifecycle, subprocess supervision, filesystem, XeLaTeX invocation), the React **renderer** (two-pane CV Builder and the JD Optimizer UI), and a local Python **Agent_Service** that wraps the hiring-agent modules behind an HTTP API on `127.0.0.1`.

### Bridge decision: local FastAPI service over stdio/JSON-RPC

The Optimizer_App talks to the hiring-agent through a **local FastAPI service bound to `127.0.0.1` on an ephemeral port**, launched by the Electron main process as a child process. This was chosen over a stdio/JSON-RPC subprocess for three reasons grounded in the existing code:

1. **Clean operation boundaries.** The hiring-agent already exposes discrete, request/response operations — `PDFHandler.extract_json_from_pdf`, `ResumeEvaluator.evaluate_resume`. These map naturally to REST endpoints (`/extract`, `/score`, `/recommend-skills`, `/optimize`) without inventing a framing protocol over stdin/stdout.
2. **Long, concurrent LLM calls.** Extraction runs six sequential LLM calls (`_extract_all_sections_separately`) and the optimize loop issues many calls. HTTP gives request isolation, timeouts, and the ability to issue a health check (`/health`) for startup detection, which a single stdio pipe makes awkward (interleaving, partial reads, the `logger`/`print` chatter in `models.py` and `score.py` would corrupt a stdout framing protocol).
3. **Testability.** Endpoints can be exercised directly with an HTTP test client and the underlying functions can be unit/property-tested in isolation, independent of Electron.

Locality is preserved: the server binds only to loopback, uses a token handshake, and makes no outbound calls except to the user-selected local LLM provider (Ollama) — satisfying Requirement 1.4. The only non-local path is the optional Gemini provider, which is opt-in by explicit user selection.

## Architecture

```
┌─────────────────────────────────────────────────────────────────────┐
│                        Electron Main Process                          │
│                                                                       │
│  ┌────────────────┐   ┌──────────────────┐   ┌────────────────────┐  │
│  │ AgentSupervisor │   │  LaTeX_Renderer  │   │   CV_Library (fs)  │  │
│  │ spawn/health/   │   │  template fill + │   │  saved-cvs/*.json  │  │
│  │ shutdown        │   │  XeLaTeX compile │   │  list/read/write   │  │
│  └───────┬────────┘   └────────┬─────────┘   └─────────┬──────────┘  │
│          │                     │                       │             │
│          │              IPC (contextBridge, no nodeIntegration)      │
└──────────┼─────────────────────┼───────────────────────┼────────────┘
           │                     │ ▲                     │ ▲
           │ HTTP 127.0.0.1      │ │ render req/PDF      │ │ load/save
           ▼                     ▼ │                     ▼ │
┌────────────────────┐   ┌──────────────────────────────────────────┐
│   Agent_Service     │   │            React Renderer                │
│   (FastAPI)         │   │  ┌────────────────┐  ┌────────────────┐  │
│                     │   │  │   CV_Builder    │  │  JD_Optimizer  │  │
│  /health            │   │  │  two-pane:      │  │  ingest CV/JD  │  │
│  /extract  →pdf.py  │   │  │  form ⇄ preview │  │  comfort gate  │  │
│  /score    →eval.py │   │  │  section mgmt   │  │  optimize loop │  │
│  /recommend-skills  │   │  └────────────────┘  └────────────────┘  │
│  /optimize          │   │         shared CV_Document state          │
│                     │   └──────────────────────────────────────────┘
│  wraps: PDFHandler, │
│  ResumeEvaluator,   │
│  LLM_Provider       │
└─────────┬───────────┘
          │ local only
          ▼
   ┌──────────────┐        ┌──────────────────────┐
   │ Ollama (local│        │ Gemini (opt-in,       │
   │ gemma3:4b)   │        │  user-selected only)  │
   └──────────────┘        └──────────────────────┘
```

### Request flows

**Live preview (Req 3.2, 3.3):** form edit → renderer updates `CV_Document` state → debounced (≈400 ms) IPC `render(CV_Document)` → main process `LaTeX_Renderer` fills template + runs XeLaTeX → returns PDF bytes/path → renderer shows PDF; on failure the last-good preview is kept (Req 3.5).

**Optimize (Req 8):** renderer sends CV_Document + JD + comfort assignments to Agent_Service `/optimize`, which runs the iterative optimize→score loop and streams/returns the final CV_Document, the per-iteration score history, the original score, and a non-regression decision.

## Components and Interfaces

### AgentSupervisor (Electron main)
Responsibilities: spawn the Python FastAPI service as a child process, wait for `/health` to return ready within a timeout, expose the chosen port/token to IPC handlers, terminate the child on app quit.
- Startup failure (non-zero exit, port never healthy, missing interpreter) → surfaces a structured `AgentStartupError` to the renderer (Req 1.7).

### LaTeX_Renderer (Electron main)
Responsibilities: transform a `CV_Document` into a `.tex` source by filling a **parameterized** version of `base_cv_template.tex`, run `xelatex` in a temp dir, return the resulting PDF.
- Detects `xelatex` availability via `which xelatex` / configured path before first compile; absence → `MissingXeLaTeXError` (Req 1.6).
- Compile failure → returns the captured XeLaTeX log; caller retains last-good preview (Req 3.5).
- Detail in [LaTeX templating and escaping](#latex-templating-and-escaping).

### CV_Library (Electron main)
Responsibilities: list, read, and write `CV_Document` JSON files in `saved-cvs/`. Read validates against the `JSONResume` schema before returning; invalid files raise `InvalidCVDocumentError` naming the file, leaving the current session intact (Req 2.5).

### CV_Builder (renderer)
Two-pane editor (Req 3.1). Holds the authoritative in-memory `CV_Document`, applies field edits by JSON path, manages the ordered `sections` list (add/remove/reorder), and drives the debounced preview. Exposes section-specific editors for every template section (Req 4.x).

### JD_Optimizer (renderer + Agent_Service)
Ingests a CV (PDF via `/extract`, or a loaded library doc) and a JD, requests `Skill_Recommendation`s, collects per-skill `Comfort_Level`, and runs the optimize loop via `/optimize`. Renders results through the same `LaTeX_Renderer` (Req 8.5) and reports the non-regression comparison (Req 9).

## Agent_Service API

All endpoints are `POST` on `http://127.0.0.1:{port}`, require header `X-Agent-Token: {token}`, and accept/return JSON. `provider` defaults to `{"name": "ollama", "model": "gemma3:4b"}` and may select `{"name": "gemma…"|"gemini", ...}` (Req 1.5).

| Endpoint | Wraps | Request | Response |
|---|---|---|---|
| `GET /health` | — | — | `{"status": "ready"}` |
| `POST /extract` | `PDFHandler.extract_json_from_pdf` | `{"pdf_path": str}` | `{"cv_document": JSONResume}` or `409 {"error": "extraction_failed", ...}` (Req 6.1, 6.5) |
| `POST /score` | `ResumeEvaluator.evaluate_resume` + `score.py` aggregation | `{"cv_document": JSONResume}` | `{"evaluation": EvaluationData, "ats_score": number}` (Req 8.2, 9.1) |
| `POST /recommend-skills` | LLM via provider layer | `{"cv_document": JSONResume, "jd": str}` | `{"recommendations": [Skill_Recommendation]}` (Req 7.1) |
| `POST /optimize` | full loop (below) | `{"cv_document": JSONResume, "jd": str, "comfort": {skill: Comfort_Level}, "config": OptimizeConfig}` | `OptimizeResult` (Req 8) |

`ats_score` is computed exactly as `score.py` aggregates `EvaluationData`: sum of category scores each capped at its category max (`open_source` 35, `self_projects` 30, `production` 25, `technical_skills` 10), plus `bonus_points.total`, minus `deductions.total`, with the documented `MIN_FINAL_SCORE`/`MAX_FINAL_SCORE` (−20…120) clamp from `evaluator.py`. This aggregation is factored into a shared pure function `compute_ats_score(evaluation)` so it can be property-tested independently of the LLM.

`OptimizeResult`:
```json
{
  "original_score": 78.0,
  "final_cv_document": { "...JSONResume..." },
  "final_score": 86.0,
  "history": [{"iteration": 1, "score": 82.0}, {"iteration": 2, "score": 86.0}],
  "regressed": false,
  "stop_reason": "plateau" | "max_iterations" | "scorer_failure",
  "message": "string"
}
```

## Data Models

### CV_Document
The persisted CV is a superset of `JSONResume` (`models.py`) plus presentation ordering. Stored as a single JSON file in `saved-cvs/`.

```jsonc
{
  "resume": { /* exactly JSONResume from models.py: basics, skills, projects,
                 education, awards, certificates, work, ... */ },
  "sections": [
    { "id": "header",        "kind": "header",        "order": 0, "visible": true },
    { "id": "skills",        "kind": "skills",        "order": 1, "visible": true },
    { "id": "projects",      "kind": "projects",      "order": 2, "visible": true },
    { "id": "certifications","kind": "certifications","order": 3, "visible": true },
    { "id": "achievements",  "kind": "achievements",  "order": 4, "visible": true },
    { "id": "other-exp",     "kind": "other",         "order": 5, "visible": true },
    { "id": "education",     "kind": "education",      "order": 6, "visible": true },
    { "id": "custom-xyz",    "kind": "custom",         "order": 7, "visible": true,
      "title": "Publications", "items": [ /* free-form entries */ ] }
  ],
  "meta": { "id": "uuid", "name": "string", "updatedAt": "ISO-8601" }
}
```

- `resume` always validates against `JSONResume`; this is what is sent to `/score` and `/extract` round-trips so the scorer sees the exact existing schema.
- `sections` is the ordered render plan. `order` is contiguous and unique. Built-in `kind`s map to the template sections in `base_cv_template.tex`; `custom` sections carry their own `title` and `items`.
- The Skills section maps to the template's fixed categories (Languages, CS Fundamentals, Frontend, Backend, Databases, AI & LLMs, Tools & Platforms, Concepts) via `Skill.name` as the category and `Skill.keywords` as the comma-joined values (Req 4.2).

### Comfort_Level and Skill_Recommendation
```jsonc
// Comfort_Level enum
"i_know_this" | "somewhat" | "dont_add"

// Skill_Recommendation
{
  "skill": "Kubernetes",
  "source": "jd",                 // derived from JD text
  "rationale": "string",
  "comfort": "i_know_this" | "somewhat" | "dont_add" | null,  // null until user gates
  "targetSection": "skills" | "projects" | ...
}
```

Honesty mapping used by `/optimize`:
- `dont_add` → never appears in `final_cv_document` (Req 7.3).
- `somewhat` → included only at a **qualified proficiency** — written into `Skill.level` as a qualified value (e.g. "familiar"/"working knowledge"), never as an expert/strong claim, and never injected as a fabricated project highlight (Req 7.4).
- `i_know_this` / `somewhat` → the only comfort levels whose skills may be added; everything else added must already be supported by existing `resume` evidence (Req 7.5).

## LaTeX templating and escaping

`base_cv_template.tex` is converted into a parameterized template by replacing the hard-coded content blocks (header fields, skills table rows, project items, certification/achievement/education lists) with placeholders, while preserving every preamble line, macro, color, spacing, and `fontspec`/Arial setup verbatim so output matches the university format exactly. Rendering is **structure-driven by `sections`**: the renderer emits `\section{...}` blocks in `order`, so model order equals output order (Req 5.4).

### Escaping is a first-class concern
All user-supplied values are LaTeX-escaped before insertion, because content like `C# & .NET (50%)`, `R&D`, `a_b`, `100%`, or `$x$` would otherwise break compilation or silently change output. The escape function maps the LaTeX special characters:

```
\  → \textbackslash{}      &  → \&        %  → \%
$  → \$                     #  → \#        _  → \_
{  → \{                     }  → \}        ~  → \textasciitilde{}
^  → \textasciicircum{}
```

Escaping order matters: backslash is escaped first (so the replacements' own backslashes are not re-escaped), then the remaining characters. URLs placed inside `\href{...}{...}` are passed through a URL-safe escape that protects `#` and `%` without mangling the address. This escape function is pure and is the subject of a round-trip correctness property.

## Iterative optimization algorithm with plateau detection

`OptimizeConfig` defaults: `plateau_threshold = 1.0` (ATS points), `max_iterations = 5`.

```text
function optimize(cv0, jd, comfort, config):
    original_eval = score(cv0)                      # Req 8.2 / 9.1
    if original_eval failed: return scorer_failure(last=cv0)
    original_score = compute_ats_score(original_eval)

    best_cv     = cv0
    best_score  = original_score
    history     = []
    current_cv  = cv0

    for i in 1..config.max_iterations:
        candidate = llm_optimize(current_cv, jd, comfort)   # Req 8.1
        candidate = enforce_honesty(candidate, cv0, comfort) # Req 7.3-7.5 (hard filter)
        eval = score(candidate)                              # Req 8.2
        if eval failed:                                      # Req 8.6
            return result(best_cv, best_score, history,
                          stop_reason="scorer_failure", last_scored=best_cv)
        s = compute_ats_score(eval)
        history.append({iteration: i, score: s})
        improvement = s - best_score
        if s > best_score:
            best_cv, best_score = candidate, s
        current_cv = candidate
        if improvement < config.plateau_threshold:          # Req 8.3, 8.4
            stop_reason = "plateau"; break
    else:
        stop_reason = "max_iterations"

    # Non-regression guarantee (Req 9.2-9.4). final_score = max(best, original)
    # never drops below the original; the regressed flag distinguishes the two
    # honest outcomes.
    if best_score > original_score:          # some candidate strictly improved
        return result(best_cv, best_score, history, stop_reason, regressed=false)
    else:                                     # no candidate beat the original
        return result(cv0, original_score, history, stop_reason,
                      regressed=true, message="no honest improvement found")
```

Key guarantees:
- **Termination:** the loop runs at most `max_iterations` (Req 8.4) — it always halts.
- **Plateau:** stops as soon as an iteration's improvement over the running best is below `plateau_threshold` (Req 8.3).
- **Honesty filter is applied to every candidate** before scoring, so no scored/returned document can contain `dont_add` skills or unsupported additions (Req 7.x).
- **Non-regression:** the returned `final_score` is `max(best_score, original_score)` by construction; if no candidate beats the original, the original is returned with `regressed=true` (Req 9.3, 9.4).

## Error Handling

| Condition | Detection | Behavior | Requirement |
|---|---|---|---|
| XeLaTeX missing | `which xelatex` / configured path fails | `MissingXeLaTeXError`, message names the missing engine; no compile attempted | 1.6 |
| Agent_Service start failure | child exits non-zero or `/health` not ready before timeout | `AgentStartupError` surfaced to renderer | 1.7 |
| Compile error | non-zero `xelatex` exit | show captured log; retain last-good preview | 3.5 |
| Invalid library file | `JSONResume` validation fails on read | `InvalidCVDocumentError` naming file; current session retained | 2.5 |
| Optimize started without JD | empty/whitespace JD | prompt user for a JD; no loop started | 6.4 |
| PDF extraction empty | `/extract` returns no valid doc | error identifying extraction failure | 6.5 |
| Scorer failure mid-loop | `/score` raises or returns invalid | stop loop, return last successfully scored doc + failure message | 8.6 |

## Testing Strategy

Two complementary layers, with the scorer exercised for **both** features per Requirement 9.

**Property tests (≥100 iterations each):** target the pure, input-varying logic — persistence round-trip, section add/remove/reorder, LaTeX escaping round-trip, render order, honesty enforcement, plateau/termination, and the non-regression selection. The LLM and XeLaTeX are mocked here so iteration count is cheap and behavior is deterministic; `compute_ats_score` is tested directly against generated `EvaluationData`.

**Example / integration / smoke tests:** Electron+React boot (smoke), Agent_Service spawn and `/health` (integration), provider resolution (example), XeLaTeX compile of the base template and PDF export (integration), no-network verification with egress blocked (integration), real `/extract` on 1–2 sample PDFs (integration), section-field rendering for Req 4.x (example), and error-path examples (missing XeLaTeX, scorer failure, invalid file).

**Scorer-based feature validation (Req 9):**
- *CV_Builder:* build a representative CV_Document, call `/score`, record the ATS_Score, and assert it is produced and non-trivial (Req 9.1). Use a mocked scorer for deterministic property runs and one real-scorer integration run for confidence.
- *JD_Optimizer:* drive the optimize loop with a mocked scorer over synthetic score sequences (rising, flat, falling, oscillating) to prove the loop respects plateau/termination and that `final_score >= original_score` always holds (Req 9.3); verify the fallback returns the original when no candidate improves (Req 9.4). One end-to-end integration run with the real scorer confirms wiring.

Each property test is tagged **Feature: latex-cv-optimizer, Property {n}: {text}** and references its design property below.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: CV_Document persistence round-trip

For any valid CV_Document, writing it to the CV_Library and then reading it back yields an equal CV_Document, and the persisted `resume` field validates against the `JSONResume` schema.

**Validates: Requirements 2.1, 2.2, 2.4, 6.2**

### Property 2: Library listing reflects saved documents

For any set of distinct CV_Documents written to the CV_Library, listing the library returns exactly that set of documents (by id), with no omissions or extras.

**Validates: Requirements 2.3**

### Property 3: Invalid documents are rejected without disturbing state

For any JSON file whose `resume` does not conform to the `JSONResume` schema, loading it raises an InvalidCVDocumentError identifying the file and leaves the current editing session unchanged.

**Validates: Requirements 2.5, 6.5**

### Property 4: Field edits update the model at the edited path

For any CV_Document, any editable field path, and any valid value, applying that edit updates the CV_Document at exactly that path and leaves all other fields unchanged.

**Validates: Requirements 3.2**

### Property 5: Section add then remove is identity

For any CV_Document and any new CV_Section, adding the section makes it present (and increases the section count by one), and removing it returns the section list to its original contents and order.

**Validates: Requirements 5.1, 5.2**

### Property 6: Reordering is an order-preserving permutation

For any CV_Document and any permutation of its sections, reordering produces a section list whose order equals the requested permutation and whose multiset of sections is unchanged.

**Validates: Requirements 5.3**

### Property 7: Render order matches section order

For any CV_Document, the order in which sections appear in the rendered LaTeX output matches the `order` of the visible sections in the CV_Document.

**Validates: Requirements 5.4, 8.5**

### Property 8: LaTeX escaping is safe and reversible

For any user-supplied string, escaping it produces output containing no unescaped LaTeX special characters, and unescaping the result recovers the original string.

**Validates: Requirements 3.3, 3.4**

### Property 9: JD storage round-trip

For any JD text the user provides, the stored optimization target equals the provided text.

**Validates: Requirements 6.3**

### Property 10: "Don't add" recommendations never appear

For any set of Skill_Recommendations with arbitrary Comfort_Level assignments, the optimized CV_Document contains no skill marked "don't add".

**Validates: Requirements 7.3**

### Property 11: "Somewhat" skills appear only at qualified proficiency

For any included Skill_Recommendation marked "somewhat / kind of", its representation in the optimized CV_Document carries a qualified proficiency and never an expert/strong claim.

**Validates: Requirements 7.4**

### Property 12: Every addition is honestly sourced

For any optimized CV_Document, every skill present that was not in the original CV_Document traces to a Skill_Recommendation the user marked "I know this" or "somewhat / kind of".

**Validates: Requirements 7.5, 8.1**

### Property 13: ATS score aggregation matches the scorer rules

For any EvaluationData, `compute_ats_score` equals the sum of each category score capped at its category maximum, plus bonus, minus deductions, clamped to the documented score bounds.

**Validates: Requirements 8.2, 9.1**

### Property 14: Optimization loop terminates and stops at plateau

For any synthetic sequence of iteration scores and any OptimizeConfig, the optimize loop performs at most `max_iterations` iterations and stops on the first iteration whose improvement over the running best is below `plateau_threshold`.

**Validates: Requirements 8.3, 8.4**

### Property 15: Scorer failure halts with last good document

For any iteration at which the Scorer fails, the loop stops and returns the last successfully scored CV_Document together with a scoring-failure indication.

**Validates: Requirements 8.6**

### Property 16: Final score never regresses below the original

For any original CV_Document and any set of candidate optimizations and their scores, the returned final result has an ATS_Score greater than or equal to the original; when no candidate exceeds the original, the original CV_Document is returned and flagged as no honest improvement.

**Validates: Requirements 9.2, 9.3, 9.4**
