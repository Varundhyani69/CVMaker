/**
 * Pure PDF-extraction progress view-model (PDF-import progress feedback).
 *
 * Feature: latex-cv-optimizer. Requirements: 6.1, 6.5.
 *
 * The JD_Optimizer's "Import from PDF" action runs a long, local-LLM extraction
 * (six sequential section calls, ~1 min each). The Agent_Service streams one
 * progress event per section over `window.api.onExtractProgress`; this module
 * owns the SMALL PURE reducer that folds those events into a render-ready
 * progress state, plus the helpers that derive the determinate-vs-indeterminate
 * decision and the human-readable stage label ("Extracting skills… 3/6").
 *
 * It is deliberately free of React, timers, and the IPC bridge (mirroring
 * {@link module:renderer/state/recommendationState}) so it can be unit-tested
 * directly; the hook {@link module:renderer/state/useJDOptimizer} wires it to
 * React state, the progress subscription, and the elapsed-seconds timer.
 *
 * @module renderer/state/extractProgressState
 */

import type { ExtractProgressPayload } from "../../../shared/ipc";

/** Reconciled extraction-progress state the import UI renders from. */
export interface ExtractProgressState {
    /** Whether an extraction is currently in flight (controls visibility). */
    active: boolean;
    /**
     * The section currently being extracted (from the latest progress event), or
     * `null` when no progress event has arrived yet (older/buffered path).
     */
    stage: string | null;
    /** Sections completed before the current stage (`0..total-1`); `0` until events arrive. */
    completed: number;
    /** Fixed total section count from the stream; `0` until the first event arrives. */
    total: number;
}

/** Idle/cleared progress state — nothing extracting (UI hidden). */
export const INITIAL_EXTRACT_PROGRESS: ExtractProgressState = {
    active: false,
    stage: null,
    completed: 0,
    total: 0,
};

/**
 * Begin an extraction: mark active with no progress reported yet. Until the
 * first progress event arrives the UI shows an indeterminate indicator
 * ({@link isDeterminate} is `false` while `total === 0`).
 */
export function reduceExtractStart(): ExtractProgressState {
    return { active: true, stage: null, completed: 0, total: 0 };
}

/**
 * Fold one streamed progress event into the state. Negative/garbage counts are
 * clamped to `0`; once `total > 0` the UI can render a determinate bar. Always
 * keeps `active: true` (a progress event means an extraction is running).
 */
export function reduceExtractProgress(
    _previous: ExtractProgressState,
    payload: ExtractProgressPayload
): ExtractProgressState {
    const total = Math.max(0, Math.floor(payload.total));
    const rawCompleted = Math.max(0, Math.floor(payload.completed));
    // Never report more completed than the known total (defensive clamp).
    const completed = total > 0 ? Math.min(rawCompleted, total) : rawCompleted;
    return {
        active: true,
        stage: payload.stage || null,
        completed,
        total,
    };
}

/** Clear progress (success/error/cancel): hide the UI. */
export function reduceExtractCleared(): ExtractProgressState {
    return INITIAL_EXTRACT_PROGRESS;
}

/**
 * Whether a determinate bar can be shown — true once the stream has reported a
 * positive `total`. Before that (or on the older buffered path), callers show
 * an indeterminate indicator.
 */
export function isDeterminate(state: ExtractProgressState): boolean {
    return state.total > 0;
}

/** Fraction complete in `[0, 1]` for a determinate bar; `0` when indeterminate. */
export function progressFraction(state: ExtractProgressState): number {
    if (!isDeterminate(state)) {
        return 0;
    }
    return Math.min(1, Math.max(0, state.completed / state.total));
}

/** Title-case a raw section stage name (e.g. `"skills"` → `"Skills"`). */
function titleizeStage(stage: string): string {
    if (!stage) {
        return stage;
    }
    return stage.charAt(0).toUpperCase() + stage.slice(1);
}

/**
 * Human-readable progress label for the import UI:
 * - determinate with a stage → `"Extracting skills… 3/6"`,
 * - determinate without a stage → `"Extracting… 3/6"`,
 * - indeterminate (no events yet) → `"Extracting your CV…"`.
 */
export function describeExtractProgress(state: ExtractProgressState): string {
    if (isDeterminate(state)) {
        const counter = `${state.completed}/${state.total}`;
        return state.stage
            ? `Extracting ${titleizeStage(state.stage)}… ${counter}`
            : `Extracting… ${counter}`;
    }
    return "Extracting your CV…";
}

/** Format an elapsed-seconds count as a compact timer label (e.g. `"1m 05s"`, `"42s"`). */
export function formatElapsed(seconds: number): string {
    const safe = Math.max(0, Math.floor(seconds));
    if (safe < 60) {
        return `${safe}s`;
    }
    const minutes = Math.floor(safe / 60);
    const remainder = safe % 60;
    return `${minutes}m ${String(remainder).padStart(2, "0")}s`;
}
