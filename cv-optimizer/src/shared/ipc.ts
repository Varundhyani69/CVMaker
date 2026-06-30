/**
 * Shared IPC contract for the LaTeX CV Optimizer (Task 6.1).
 *
 * Feature: latex-cv-optimizer.
 * Requirements: 1.1 (Electron app shell with a secure renderer bridge).
 * Design: design.md → "Architecture" / "Request flows" — the renderer talks to
 *         the Electron main process exclusively over a small, named IPC surface
 *         exposed through a `contextBridge` preload (contextIsolation: true,
 *         nodeIntegration: false). This module is the SINGLE SOURCE OF TRUTH for
 *         that surface: the channel names, the request/response payload types,
 *         and the typed `window.api` shape.
 *
 * It is intentionally dependency-free and DOM-free so it can be imported by the
 * main process, the preload, and the renderer alike without pulling in Electron
 * or browser typings. The `Window` augmentation lives in the renderer
 * (`src/renderer/src/env.d.ts`), not here.
 *
 * @module shared/ipc
 */

import type { CVDocument, JSONResume } from "./cv-document";

/* ────────────────────────────────────────────────────────────────────────────
 * Channel names — the named ipcMain.handle / ipcRenderer.invoke surface.
 * ──────────────────────────────────────────────────────────────────────────── */

/**
 * The full IPC channel surface the renderer uses (design.md "Request flows"):
 * `render`, `library.list/read/write`, `score`, `extract`, `recommend`,
 * `optimize`. Centralized so the preload and the main-process handlers cannot
 * drift apart.
 */
export const IpcChannels = {
    /** Render a CV_Document to LaTeX (+ PDF once XeLaTeX compile is wired, 7.5). */
    render: "cv:render",
    /** Export a CV_Document to a PDF saved at a user-chosen location (Req 3.4). */
    export: "cv:export",
    /** List saved CV_Documents in the CV_Library. */
    libraryList: "cv:library:list",
    /** Read a saved CV_Document by id (or path) from the CV_Library. */
    libraryRead: "cv:library:read",
    /** Write a CV_Document to the CV_Library. */
    libraryWrite: "cv:library:write",
    /** Delete a saved CV_Document from the CV_Library by id or path. */
    libraryDelete: "cv:library:delete",
    /** Read the configured CV_Library directory (where sessions are stored). */
    settingsGetLibraryDir: "cv:settings:get-library-dir",
    /** Persist the CV_Library directory; returns the resolved dir. */
    settingsSetLibraryDir: "cv:settings:set-library-dir",
    /** Open a native folder dialog to choose + persist the CV_Library directory. */
    settingsChooseLibraryDir: "cv:settings:choose-library-dir",
    /** Score a CV_Document's resume via the Agent_Service `/score`. */
    score: "cv:score",
    /** Extract a JSONResume from a PDF via the Agent_Service `/extract`. */
    extract: "cv:extract",
    /** Recommend skills for a CV + JD via the Agent_Service `/recommend-skills`. */
    recommend: "cv:recommend",
    /** Run the optimize→score loop via the Agent_Service `/optimize`. */
    optimize: "cv:optimize",
    /** Rephrase CV bullets to align with the JD via `/tailor-bullets`. */
    tailorBullets: "cv:tailor-bullets",
    /** Open a native file dialog to pick a PDF to ingest (JD_Optimizer, Req 6.1). */
    openPdf: "cv:dialog:open-pdf",
} as const;

/** A valid IPC channel string from {@link IpcChannels}. */
export type IpcChannel = (typeof IpcChannels)[keyof typeof IpcChannels];

/**
 * Main→renderer push events (one-way `webContents.send`), distinct from the
 * request/response {@link IpcChannels}. Task 6.2 uses {@link IpcEvents.agentStartupError}
 * to forward an Agent_Service startup failure to the renderer (Req 1.7).
 */
export const IpcEvents = {
    /** Emitted when the AgentSupervisor fails to start the Agent_Service. */
    agentStartupError: "cv:agent:startup-error",
    /**
     * Emitted (main→renderer) once per extracted section while a PDF import is
     * running, so the renderer can show determinate per-section progress for the
     * long, local-LLM ``/extract-stream`` operation. Payload:
     * {@link ExtractProgressPayload}.
     */
    extractProgress: "cv:extract:progress",
    /**
     * Emitted (main→renderer) for each optimize-loop event while an optimization
     * is running, so the renderer can show determinate per-iteration progress for
     * the long, many-call local-LLM ``/optimize-stream`` operation. Payload:
     * {@link OptimizeProgressPayload}.
     */
    optimizeProgress: "cv:optimize:progress",
} as const;

/**
 * Reason an Agent_Service startup failed (mirrors `AgentStartupFailureReason`
 * in `main/agent/agentSupervisor.ts`). Kept as a string union here so the
 * renderer can switch on it without importing main-process code.
 */
export type AgentStartupFailureReason =
    | "interpreter_missing"
    | "process_exited"
    | "handshake_timeout"
    | "health_timeout"
    | "spawn_error";

/** Serializable Agent_Service startup-failure payload sent to the renderer (Req 1.7). */
export interface AgentStartupErrorPayload {
    name: "AgentStartupError";
    reason: AgentStartupFailureReason;
    message: string;
    exitCode: number | null;
    details: string;
}

/**
 * Per-section PDF-extraction progress pushed from main to the renderer over
 * {@link IpcEvents.extractProgress} while {@link CvApi.extract} runs. One event
 * is emitted before each section is extracted: `stage` is the section being
 * worked on (e.g. `"skills"`), `completed` is how many sections finished before
 * it (so it ranges `0..total-1`), and `total` is the fixed section count (6).
 * The renderer renders a determinate bar from `completed`/`total` and a label
 * like "Extracting skills… 3/6".
 */
export interface ExtractProgressPayload {
    stage: string;
    completed: number;
    total: number;
}

/**
 * Per-event optimize-loop progress pushed from main to the renderer over
 * {@link IpcEvents.optimizeProgress} while {@link CvApi.optimize} runs. Mirrors
 * the optimize loop's ``on_progress`` events (see the Agent_Service
 * ``/optimize-stream``):
 *
 * - `phase: "scoring_original"` — the original CV is being scored (no iteration).
 * - `phase: "optimizing"` — iteration `iteration`/`max_iterations` is rewriting.
 * - `phase: "scoring"` — iteration `iteration`/`max_iterations`'s candidate is
 *   being scored.
 * - `phase: "iteration_done"` — iteration `iteration` finished; `best_score` is
 *   the running best and `last_score` the just-scored candidate's score.
 *
 * The renderer renders a determinate bar from `iteration`/`max_iterations`, a
 * label like "Optimizing — iteration 2/5…", and optionally the running best.
 */
export interface OptimizeProgressPayload {
    phase: "scoring_original" | "optimizing" | "scoring" | "iteration_done";
    iteration?: number;
    max_iterations?: number;
    best_score?: number;
    last_score?: number;
}

/* ────────────────────────────────────────────────────────────────────────────
 * Payload types
 * ──────────────────────────────────────────────────────────────────────────── */

/** Per-skill honesty gate (design.md → Comfort_Level). */
export type ComfortLevel = "i_know_this" | "somewhat" | "dont_add";

/** A single skill recommendation derived from the JD (design.md). */
export interface SkillRecommendation {
    skill: string;
    /** Where the recommendation came from (e.g. "jd"). */
    source: string;
    rationale: string;
    /** `null` until the user gates it with a {@link ComfortLevel}. */
    comfort: ComfortLevel | null;
    targetSection: string;
}

/** Optimizer tuning knobs (design.md defaults: 1.0 point / 5 iterations). */
export interface OptimizeConfig {
    plateau_threshold?: number;
    max_iterations?: number;
}

/** One row of the optimize loop's per-iteration score history. */
export interface OptimizeHistoryEntry {
    iteration: number;
    score: number;
}

/** Result of the optimize→score loop (design.md → `OptimizeResult`). */
export interface OptimizeResult {
    original_score: number;
    final_cv_document: JSONResume;
    final_score: number;
    history: OptimizeHistoryEntry[];
    regressed: boolean;
    stop_reason: "plateau" | "max_iterations" | "scorer_failure";
    message: string;
}

/** Result of `/score`: the raw evaluation plus the aggregated ATS score. */
export interface ScoreResult {
    /** Raw `EvaluationData` from the scorer (shape owned by the Agent_Service). */
    evaluation: unknown;
    ats_score: number;
}

/** Result of `/extract`: the JSONResume recovered from a PDF. */
export interface ExtractResult {
    cv_document: JSONResume;
    /**
     * The user's ORIGINAL section headings captured during extraction, keyed by
     * canonical section key (`skills`/`projects`/`work`/`certificates`/`awards`/
     * `education`) → heading text (e.g. `{ work: "OTHER EXPERIENCES" }`). Used by
     * the importer to preserve the user's own headings instead of the built-in
     * defaults. Absent/empty when nothing was captured (e.g. the LLM fallback).
     */
    section_titles?: Record<string, string>;
}

/** Result of `/recommend-skills`. */
export interface RecommendResult {
    recommendations: SkillRecommendation[];
}

/**
 * One CV entry whose bullet points were rephrased to align with the JD's
 * terminology (the response of `/tailor-bullets`). `original` and `tailored`
 * have the same length; the renderer shows them side-by-side for per-change
 * approval before applying. `kind` is `"project"` or `"work"` and `index` is the
 * position in `resume.projects` / `resume.work`.
 */
export interface TailoredEntry {
    kind: "project" | "work";
    index: number;
    name: string;
    original: string[];
    tailored: string[];
}

/** Result of `/tailor-bullets`: only the entries whose bullets changed. */
export interface TailorResult {
    entries: TailoredEntry[];
}

/**
 * Result of a `render` request. Always carries the generated `.tex` source;
 * `pdfPath`/`pdfBase64`/`log` are populated once the XeLaTeX compile is wired
 * (task 7.5). `compiled` indicates whether a PDF was actually produced.
 */
export interface RenderResult {
    latex: string;
    pdfPath?: string;
    pdfBase64?: string;
    log?: string;
    compiled: boolean;
    /**
     * The page count parsed from the XeLaTeX log (soft one-page guardrail). Only
     * present when a PDF was compiled and the count could be parsed from the log;
     * `undefined` otherwise.
     */
    pageCount?: number;
}

/**
 * Result of an `export` request (Req 3.4). When the user picks a destination the
 * PDF is written there and `saved` is `true` with the chosen `path`; if the user
 * cancels the save dialog, `saved` is `false` and `path` is omitted. A compile
 * failure does NOT resolve to this shape — it rejects the `export` invoke so the
 * renderer can surface the error while keeping the last-good preview (Req 3.5).
 */
export interface ExportResult {
    /** True when a PDF was written to disk; false when the user cancelled. */
    saved: boolean;
    /** Absolute path the PDF was written to (present only when `saved`). */
    path?: string;
}

/** A single CV_Library listing entry (mirrors CVLibrary's `CVLibraryEntry`). */
export interface LibraryEntry {
    id: string;
    name: string;
    path: string;
    updatedAt?: string;
}

/** Result of a `library.write`. */
export interface LibraryWriteResult {
    document: CVDocument;
    path: string;
}

/* ────────────────────────────────────────────────────────────────────────────
 * The typed bridge exposed on `window.api`
 * ──────────────────────────────────────────────────────────────────────────── */

/**
 * The typed surface exposed to the renderer via `contextBridge` as `window.api`.
 * Every method is a thin `ipcRenderer.invoke` over a channel in
 * {@link IpcChannels}. Implemented by the preload (`src/preload/index.ts`) and
 * serviced by the main-process handlers (`src/main/ipc.ts`).
 */
export interface CvApi {
    /** Render a CV_Document (LaTeX now; PDF once 7.5 lands). */
    render(doc: CVDocument): Promise<RenderResult>;
    /**
     * Export a CV_Document to PDF (Req 3.4): renders through the CV_Template and
     * prompts for a save location, writing the PDF there. Rejects on a compile
     * failure so the renderer can show the error and retain the last-good
     * preview (Req 3.5).
     */
    export(doc: CVDocument): Promise<ExportResult>;
    /** CV_Library access. */
    library: {
        list(): Promise<LibraryEntry[]>;
        read(idOrPath: string): Promise<CVDocument>;
        write(doc: CVDocument): Promise<LibraryWriteResult>;
        /** Delete a saved CV_Document by id or path (no-op if already gone). */
        delete(idOrPath: string): Promise<void>;
    };
    /** Session-storage settings (where the CV_Library lives). */
    settings: {
        /** The configured CV_Library directory sessions are saved to. */
        getLibraryDir(): Promise<string>;
        /** Persist a new CV_Library directory; resolves with the resolved dir. */
        setLibraryDir(dir: string): Promise<string>;
        /**
         * Open a native folder picker; on confirmation persist + return the
         * chosen directory, or `null` if the user cancelled.
         */
        chooseLibraryDir(): Promise<string | null>;
    };
    /** Score the document's resume. */
    score(doc: CVDocument): Promise<ScoreResult>;
    /** Extract a JSONResume from a PDF path. */
    extract(pdfPath: string): Promise<ExtractResult>;
    /** Recommend skills for the document against a JD. */
    recommend(doc: CVDocument, jd: string): Promise<RecommendResult>;
    /** Run the optimize→score loop. */
    optimize(
        doc: CVDocument,
        jd: string,
        comfort: Record<string, ComfortLevel>,
        config?: OptimizeConfig
    ): Promise<OptimizeResult>;
    /** Rephrase the document's bullets to align with a JD (honesty-preserving). */
    tailorBullets(doc: CVDocument, jd: string): Promise<TailorResult>;
    /**
     * Open a native open-file dialog filtered to PDFs and resolve with the
     * absolute path the user chose, or `null` if they cancelled (JD_Optimizer
     * CV ingestion, Req 6.1). The chosen path is passed to {@link extract}.
     */
    openPdfDialog(): Promise<string | null>;
    /**
     * Subscribe to Agent_Service startup failures (Req 1.7). The callback fires
     * if the local agent could not be started; returns an unsubscribe function.
     */
    onAgentStartupError(callback: (payload: AgentStartupErrorPayload) => void): () => void;
    /**
     * Subscribe to per-section PDF-extraction progress while {@link extract}
     * runs. The callback fires once per extracted section with an
     * {@link ExtractProgressPayload}; returns an unsubscribe function. When no
     * progress events arrive (older buffered path), callers fall back to an
     * indeterminate indicator.
     */
    onExtractProgress(callback: (payload: ExtractProgressPayload) => void): () => void;
    /**
     * Subscribe to per-event optimize-loop progress while {@link optimize}
     * runs. The callback fires once per loop event with an
     * {@link OptimizeProgressPayload}; returns an unsubscribe function. When no
     * progress events arrive (older buffered path), callers fall back to an
     * indeterminate indicator.
     */
    onOptimizeProgress(callback: (payload: OptimizeProgressPayload) => void): () => void;
}
