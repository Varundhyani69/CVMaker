# Implementation Plan: LaTeX CV Optimizer

## Overview

This plan builds the local-only Electron + React + Python (FastAPI) application in dependency order so that each feature can be validated against the existing hiring-agent scorer before the next begins. The Agent_Service (Python, wrapping the existing `pdf.py`, `evaluator.py`, `score.py`, `models.py`, `llm_utils.py`) is built first so scoring is available early. The Electron shell, LaTeX_Renderer, and persistence layer follow. Feature 1 (CV_Builder) is completed and scorer-validated (Req 9.1) before Feature 2 (JD_Optimizer) is started and scorer-validated (Req 9.2-9.4).

Languages: **Python** for the Agent_Service (reusing existing hiring-agent modules), **TypeScript** for the Electron main process and the React renderer.

## Tasks

- [ ] 1. Scaffold Agent_Service (local FastAPI wrapper)
  - [ ] 1.1 Create FastAPI app skeleton with loopback binding and token handshake
    - Create the `agent_service/` package with a FastAPI app bound to `127.0.0.1` on an ephemeral port
    - Add `X-Agent-Token` header verification middleware and emit the chosen port/token on startup (stdout JSON line) for the supervisor to read
    - Wire `llm_utils.initialize_llm_provider` with default Ollama `gemma3:4b` and optional Gemini selection via a `provider` request field
    - _Requirements: 1.2, 1.4, 1.5_

  - [ ] 1.2 Implement `GET /health` endpoint
    - Return `{"status": "ready"}` only after provider resolution succeeds
    - _Requirements: 1.2_

  - [ ]* 1.3 Write integration test for service spawn and `/health`
    - Start the service as a subprocess, read the port/token, assert `/health` returns ready and rejects requests with a missing/invalid token
    - _Requirements: 1.2, 1.4_

- [ ] 2. Implement scoring core and `/score` endpoint
  - [ ] 2.1 Implement `compute_ats_score(evaluation)` pure function
    - Factor the `score.py` aggregation into a shared pure function: sum category scores each capped at its max (open_source 35, self_projects 30, production 25, technical_skills 10), plus `bonus_points.total`, minus `deductions.total`, clamped to MIN_FINAL_SCORE/MAX_FINAL_SCORE (−20…120)
    - _Requirements: 8.2, 9.1_

  - [ ]* 2.2 Write property test for ATS score aggregation
    - **Property 13: ATS score aggregation matches the scorer rules**
    - **Validates: Requirements 8.2, 9.1**

  - [ ] 2.3 Implement `POST /score` endpoint
    - Wrap `ResumeEvaluator.evaluate_resume`, run `compute_ats_score` on the result, return `{"evaluation": EvaluationData, "ats_score": number}`
    - On scorer error return a structured failure response the caller can surface
    - _Requirements: 8.2, 9.1, 8.6_

  - [ ]* 2.4 Write unit tests for `/score` success and failure paths
    - Test a valid `JSONResume` produces an `ats_score`; test scorer error returns the structured failure shape
    - _Requirements: 8.2, 8.6_

- [ ] 3. Implement extraction and recommendation endpoints
  - [ ] 3.1 Implement `POST /extract` endpoint
    - Wrap `PDFHandler.extract_json_from_pdf`; return `{"cv_document": JSONResume}` on success
    - Return `409 {"error": "extraction_failed", ...}` when extraction yields no valid document
    - _Requirements: 6.1, 6.5_

  - [ ] 3.2 Implement `POST /recommend-skills` endpoint
    - Use the LLM provider layer to derive `Skill_Recommendation`s from the CV_Document + JD text
    - Return `{"recommendations": [Skill_Recommendation]}` with `skill`, `source`, `rationale`, `comfort: null`, `targetSection`
    - _Requirements: 7.1_

  - [ ]* 3.3 Write integration test for `/extract` on a sample PDF
    - Run real extraction on 1-2 sample PDFs; assert a valid `JSONResume`; assert the empty-extraction path returns the 409 failure shape
    - _Requirements: 6.1, 6.5_

- [ ] 4. Implement honesty enforcement and the `/optimize` loop
  - [ ] 4.1 Implement `enforce_honesty(candidate, cv0, comfort)` hard filter
    - Remove any skill marked `dont_add`; represent `somewhat` skills only at qualified proficiency (write `Skill.level` as a qualified value, never expert/strong, never a fabricated highlight); allow additions only when sourced from `i_know_this`/`somewhat` recommendations or existing `resume` evidence
    - _Requirements: 7.3, 7.4, 7.5_

  - [ ]* 4.2 Write property test for "don't add" exclusion
    - **Property 10: "Don't add" recommendations never appear**
    - **Validates: Requirements 7.3**

  - [ ]* 4.3 Write property test for qualified-proficiency representation
    - **Property 11: "Somewhat" skills appear only at qualified proficiency**
    - **Validates: Requirements 7.4**

  - [ ]* 4.4 Write property test for honest sourcing of additions
    - **Property 12: Every addition is honestly sourced**
    - **Validates: Requirements 7.5, 8.1**

  - [ ] 4.5 Implement the iterative optimize→score loop with plateau detection
    - Implement `POST /optimize` running the algorithm: score original, loop up to `max_iterations`, `llm_optimize` → `enforce_honesty` → `score` → record history, stop on plateau (improvement < `plateau_threshold`) or scorer failure; return `OptimizeResult` with non-regression selection (`final_score = max(best, original)`)
    - Defaults: `plateau_threshold = 1.0`, `max_iterations = 5`
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.6_

  - [ ]* 4.6 Write property test for loop termination and plateau
    - **Property 14: Optimization loop terminates and stops at plateau**
    - **Validates: Requirements 8.3, 8.4**

  - [ ]* 4.7 Write property test for scorer-failure halt
    - **Property 15: Scorer failure halts with last good document**
    - **Validates: Requirements 8.6**

  - [ ]* 4.8 Write property test for non-regression
    - **Property 16: Final score never regresses below the original**
    - **Validates: Requirements 9.2, 9.3, 9.4**

- [ ] 5. Checkpoint - Agent_Service complete
  - Ensure all Agent_Service tests pass, ask the user if questions arise.

- [ ] 6. Scaffold Electron app shell and process supervision
  - [ ] 6.1 Set up Electron + React + TypeScript project structure
    - Create the Electron main process, React renderer, and a secure preload script (`contextBridge`, `contextIsolation: true`, `nodeIntegration: false`)
    - Establish the IPC channel surface the renderer will use (render, library, score, extract, recommend, optimize)
    - _Requirements: 1.1_

  - [ ] 6.2 Implement AgentSupervisor in the main process
    - Spawn the Python FastAPI service as a child process, read its port/token, poll `/health` until ready within a timeout, expose port/token to IPC handlers, terminate the child on app quit
    - On non-zero exit / never-healthy / missing interpreter surface a structured `AgentStartupError` to the renderer
    - _Requirements: 1.2, 1.7_

  - [ ]* 6.3 Write integration test for AgentSupervisor lifecycle
    - Assert spawn→health→ready succeeds and that a forced startup failure surfaces `AgentStartupError`
    - _Requirements: 1.2, 1.7_

  - [ ]* 6.4 Write smoke test for Electron + React boot
    - Assert the app window loads the renderer with the secure preload bridge available
    - _Requirements: 1.1_

- [ ] 7. Implement LaTeX_Renderer (template + escaping + compile)
  - [ ] 7.1 Implement the LaTeX escaping/unescaping functions
    - Pure escape mapping (`\`, `&`, `%`, `$`, `#`, `_`, `{`, `}`, `~`, `^`) with backslash escaped first, plus a URL-safe escape for `\href` targets
    - _Requirements: 3.3, 3.4_

  - [ ]* 7.2 Write property test for LaTeX escaping round-trip
    - **Property 8: LaTeX escaping is safe and reversible**
    - **Validates: Requirements 3.3, 3.4**

  - [ ] 7.3 Parameterize `base_cv_template.tex`
    - Replace hard-coded content blocks (header fields, skills rows, project items, certifications, achievements, other experiences, education) with placeholders while preserving every preamble line, macro, color, spacing, and fontspec/Arial setup verbatim
    - Emit `\section{...}` blocks driven by the `sections` order so model order equals output order
    - _Requirements: 3.3, 5.4_

  - [ ]* 7.4 Write property test for render order
    - **Property 7: Render order matches section order**
    - **Validates: Requirements 5.4, 8.5**

  - [ ] 7.5 Implement XeLaTeX compile and PDF export with error handling
    - Detect `xelatex` availability before first compile; absence → `MissingXeLaTeXError` naming the engine (no compile attempted)
    - Run `xelatex` in a temp dir, return PDF bytes/path; on non-zero exit return the captured log so the caller can retain the last-good preview
    - _Requirements: 1.3, 1.6, 3.4, 3.5_

  - [ ]* 7.6 Write integration test for XeLaTeX compile and error paths
    - Compile the parameterized base template to a real PDF; assert the missing-engine and compile-error paths produce the documented errors/logs
    - _Requirements: 1.3, 1.6, 3.5_

- [ ] 8. Implement CV_Document model and CV_Library persistence
  - [ ] 8.1 Define the CV_Document data model and section schema
    - Implement the `{ resume: JSONResume, sections: [...], meta: {...} }` model in TypeScript with contiguous/unique `order` and built-in `kind`s mapped to template sections; skills map categories to `Skill.name` and comma-joined `Skill.keywords`
    - _Requirements: 2.1, 4.2_

  - [ ] 8.2 Implement CV_Library list/read/write with schema validation
    - Write/read `saved-cvs/*.json`; validate `resume` against `JSONResume` on read; invalid files raise `InvalidCVDocumentError` naming the file and leave the current session intact
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5_

  - [ ]* 8.3 Write property test for persistence round-trip
    - **Property 1: CV_Document persistence round-trip**
    - **Validates: Requirements 2.1, 2.2, 2.4, 6.2**

  - [ ]* 8.4 Write property test for library listing
    - **Property 2: Library listing reflects saved documents**
    - **Validates: Requirements 2.3**

  - [ ]* 8.5 Write property test for invalid-document rejection
    - **Property 3: Invalid documents are rejected without disturbing state**
    - **Validates: Requirements 2.5, 6.5**

- [ ] 9. Checkpoint - Renderer and persistence foundations complete
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 10. Feature 1 — CV_Builder two-pane editor and section coverage
  - [ ] 10.1 Build the two-pane CV_Builder layout and shared CV_Document state
    - Left pane editable form fields, right pane rendered preview; hold the authoritative in-memory CV_Document
    - _Requirements: 3.1_

  - [ ] 10.2 Implement field editing by JSON path
    - Apply edits to the CV_Document at exactly the edited path, leaving other fields unchanged
    - _Requirements: 3.2_

  - [ ]* 10.3 Write property test for field edits
    - **Property 4: Field edits update the model at the edited path**
    - **Validates: Requirements 3.2**

  - [ ] 10.4 Implement section editors for all template sections
    - Header (name, LinkedIn, Email, GitHub, Mobile); Skills categories (Languages, CS Fundamentals, Frontend, Backend, Databases, AI & LLMs, Tools & Platforms, Concepts); Projects (title, GitHub, Live, date range, bullets, Tech line); Certifications; Achievements; Other Experiences (role, organization, links, date, bullets, skills line); Education (institution, location, degree/score, dates)
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7_

  - [ ]* 10.5 Write example tests for section-field rendering
    - Verify each section's fields render into the parameterized template
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7_

  - [ ] 10.6 Implement section add/remove/reorder
    - Maintain the ordered `sections` list; add includes the new section, remove deletes it, reorder updates order; renderer reflects updated order
    - _Requirements: 5.1, 5.2, 5.3, 5.4_

  - [ ]* 10.7 Write property test for add-then-remove identity
    - **Property 5: Section add then remove is identity**
    - **Validates: Requirements 5.1, 5.2**

  - [ ]* 10.8 Write property test for reordering permutation
    - **Property 6: Reordering is an order-preserving permutation**
    - **Validates: Requirements 5.3**

  - [ ] 10.9 Wire debounced live preview and PDF export
    - Debounced (~400 ms) IPC `render(CV_Document)` → LaTeX_Renderer → show PDF; on compile failure show the error and retain last-good preview; add an export action producing a PDF of the current CV_Document
    - _Requirements: 3.3, 3.4, 3.5_

- [ ] 11. Feature 1 validation — scorer integration
  - [ ] 11.1 Wire CV_Builder scoring to `/score` and record the ATS_Score
    - Add a "validate" action that sends the current CV_Document `resume` to `/score` and records/displays the resulting ATS_Score
    - _Requirements: 9.1_

  - [ ]* 11.2 Write integration test scoring a built CV_Document with the real scorer
    - Build a representative CV_Document, call `/score`, assert an ATS_Score is produced and non-trivial
    - _Requirements: 9.1_

- [ ] 12. Checkpoint - Feature 1 (CV_Builder) complete and scorer-validated
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 13. Feature 2 — JD_Optimizer ingestion and skill gating UI
  - [ ] 13.1 Implement CV + JD ingestion
    - Ingest a CV via `/extract` (PDF) or a loaded library doc; store JD text as the optimization target; if optimization starts without a JD, prompt for one; surface extraction failures
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5_

  - [ ]* 13.2 Write property test for JD storage round-trip
    - **Property 9: JD storage round-trip**
    - **Validates: Requirements 6.3**

  - [ ] 13.3 Implement Skill_Recommendation display and Comfort_Level gating UI
    - Request recommendations via `/recommend-skills`; let the user assign "I know this" / "somewhat / kind of" / "don't add" per recommendation; pass the comfort map to `/optimize`
    - _Requirements: 7.1, 7.2_

- [ ] 14. Feature 2 — optimize loop wiring and validation
  - [ ] 14.1 Wire the optimize loop and result presentation
    - Send CV_Document + JD + comfort assignments to `/optimize`; render the final optimized CV_Document through the same LaTeX_Renderer; display final ATS_Score, per-iteration history, stop reason, and the non-regression comparison to the original
    - _Requirements: 8.1, 8.4, 8.5, 9.2, 9.3, 9.4_

  - [ ] 14.2 Handle scorer-failure result presentation
    - When `/optimize` returns `stop_reason: scorer_failure`, present the last successfully scored CV_Document with the failure message
    - _Requirements: 8.6_

  - [ ]* 14.3 Write integration test for the end-to-end optimize→score loop with the real scorer
    - Drive a full optimize run with the real scorer; assert `final_score >= original_score` and that the fallback returns the original when no candidate improves
    - _Requirements: 9.2, 9.3, 9.4_

- [ ] 15. No-network locality verification
  - [ ]* 15.1 Write integration test asserting no remote egress
    - With egress blocked (Ollama provider), run extract/score/optimize/render flows and assert no outbound network calls leave loopback
    - _Requirements: 1.4_

- [ ] 16. Final checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional (tests) and can be skipped for a faster MVP.
- Each task references specific requirements for traceability; property test tasks each reference one of the 16 design correctness properties.
- Build order keeps the scorer available early: Feature 1 (CV_Builder) is fully scorer-validated (Req 9.1) at Task 11 before Feature 2 (JD_Optimizer) begins at Task 13, per the user's request to validate against the scorer after each feature.
- Property tests mock the LLM and XeLaTeX for determinism and speed; dedicated integration tasks (3.3, 7.6, 11.2, 14.3) exercise real extraction, a real XeLaTeX compile, and a real end-to-end scorer run.
- `compute_ats_score` mirrors `score.py` aggregation and is property-tested independently (Property 13).

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "2.1", "7.1", "8.1"] },
    { "id": 1, "tasks": ["1.2", "2.2", "2.3", "4.1", "7.2", "7.3", "8.2"] },
    { "id": 2, "tasks": ["1.3", "2.4", "3.1", "3.2", "4.2", "4.3", "4.4", "4.5", "6.1", "7.4", "7.5", "8.3", "8.4", "8.5"] },
    { "id": 3, "tasks": ["3.3", "4.6", "4.7", "4.8", "6.2", "7.6"] },
    { "id": 4, "tasks": ["6.3", "6.4", "10.1"] },
    { "id": 5, "tasks": ["10.2", "10.4", "10.6"] },
    { "id": 6, "tasks": ["10.3", "10.5", "10.7", "10.8", "10.9"] },
    { "id": 7, "tasks": ["11.1", "13.1", "13.3"] },
    { "id": 8, "tasks": ["11.2", "13.2", "14.1", "14.2"] },
    { "id": 9, "tasks": ["14.3", "15.1"] }
  ]
}
```
