/**
 * Pure optimize-loop progress view-model (optimization progress feedback).
 *
 * Feature: latex-cv-optimizer. Requirements: 8.1, 8.4, 8.5.
 *
 * The JD_Optimizer's "Run optimization" action runs a long, local-LLM
 * optimize->score loop: it scores the original CV, then per iteration does a
 * rewrite + a score, up to `max_iterations` (each LLM call takes a while, so
 * the whole run is minutes long). The Agent_Service streams one progress event
 * per loop step over `window.api.onOptimizeProgress`; this module owns the
 * SMALL PURE reducer that folds those events into a render-ready progress
 * state, plus the helpers that derive the determinate-vs-indeterminate decision,
 * the determinate fraction, and the human-readable stage label
 * ("Optimizing — iteration 2/5…").
 *
 * It is deliberately free of React, timers, and the IPC bridge (mirroring
 * {@link module:renderer/state/extractProgressState}) so it can be unit-tested
 * directly; the hook {@link module:renderer/state/useJDOptimizer} wires it to
 * React state, the progress subscription, and the elapsed-seconds timer.
 *
 * @module renderer/state/optimizeProgressState
 */

import type { OptimizeProgressPayload } from "../../../shared/ipc";

/** Reconciled optimize-progress state the "Run optimization" UI renders from. */
export interface OptimizeProgressState {
    /** Whether an optimization is currently in flight (controls visibility). */
    active: boolean;
    /**
     * The current loop phase (from the latest progress event), or `null` when no
     * progress event has arrived yet (older/buffered path).
     */
    phase: OptimizeProgressPayload["phase"] | null;
    /** The current iteration number (`0` before the loop enters its iterations). */
    iteration: number;
    /** The configured iteration cap from the stream; `0` until the first event. */
    maxIterations: number;
    /** The running best ATS score, or `null` until an iteration completes. */
    bestScore: number | null;
    /** The most recently scored candidate's ATS score, or `null` until scored. */
    lastScore: number | null;
}

/** Idle/cleared progress state — nothing optimizing (UI hidden). */
export const INITIAL_OPTIMIZE_PROGRESS: OptimizeProgressState = {
    active: false,
    phase: null,
    iteration: 0,
    maxIterations: 0,
    bestScore: null,
    lastScore: null,
};

/**
 * Begin an optimization: mark active with no progress reported yet. Until the
 * first progress event arrives the UI shows an indeterminate indicator
 * ({@link isDeterminate} is `false` while `maxIterations === 0`).
 */
export function reduceOptimizeStart(): OptimizeProgressState {
    return {
        active: true,
        phase: null,
        iteration: 0,
        maxIterations: 0,
        bestScore: null,
        lastScore: null,
    };
}

/**
 * Fold one streamed progress event into the state. Negative/garbage iteration
 * counts are clamped to `0`; once `maxIterations > 0` the UI can render a
 * determinate bar. Scores carry forward when an event omits them (e.g. the
 * `scoring`/`optimizing` phases don't restate the running best). Always keeps
 * `active: true` (a progress event means an optimization is running).
 */
export function reduceOptimizeProgress(
    previous: OptimizeProgressState,
    payload: OptimizeProgressPayload
): OptimizeProgressState {
    const maxIterations = Math.max(
        0,
        Math.floor(payload.max_iterations ?? previous.maxIterations)
    );
    const iteration =
        payload.iteration !== undefined
            ? Math.max(0, Math.floor(payload.iteration))
            : previous.iteration;
    // Best/last scores only appear on `iteration_done`; carry forward otherwise.
    const bestScore =
        payload.best_score !== undefined ? payload.best_score : previous.bestScore;
    const lastScore =
        payload.last_score !== undefined ? payload.last_score : previous.lastScore;
    return {
        active: true,
        phase: payload.phase ?? previous.phase,
        iteration,
        maxIterations,
        bestScore,
        lastScore,
    };
}

/** Clear progress (success/error/cancel): hide the UI. */
export function reduceOptimizeCleared(): OptimizeProgressState {
    return INITIAL_OPTIMIZE_PROGRESS;
}

/**
 * Whether a determinate bar can be shown — true once the stream has reported a
 * positive `maxIterations`. Before that (or on the older buffered path), callers
 * show an indeterminate indicator.
 */
export function isDeterminate(state: OptimizeProgressState): boolean {
    return state.maxIterations > 0;
}

/**
 * Fraction complete in `[0, 1]` for a determinate bar; `0` when indeterminate.
 *
 * Progress is measured in completed iterations out of `maxIterations`, with the
 * within-iteration phases nudging the bar so it never looks frozen during a
 * slow rewrite/score:
 * - `scoring_original` → `0` (the loop hasn't entered an iteration yet),
 * - `optimizing` iteration `i` → `(i - 1) / N` (iteration `i` just started),
 * - `scoring` iteration `i` → `(i - 0.5) / N` (candidate produced, scoring now),
 * - `iteration_done` iteration `i` → `i / N` (iteration `i` fully complete —
 *   the bar jumps to that iteration's completion).
 *
 * The result is always clamped to `[0, 1]`.
 */
export function progressFraction(state: OptimizeProgressState): number {
    if (!isDeterminate(state)) {
        return 0;
    }
    const total = state.maxIterations;
    let completed: number;
    switch (state.phase) {
        case "optimizing":
            completed = state.iteration - 1;
            break;
        case "scoring":
            completed = state.iteration - 0.5;
            break;
        case "iteration_done":
            completed = state.iteration;
            break;
        case "scoring_original":
        default:
            completed = 0;
            break;
    }
    return Math.min(1, Math.max(0, completed / total));
}

/**
 * Human-readable progress label for the "Run optimization" UI:
 * - `scoring_original` → `"Scoring your current CV…"`,
 * - `optimizing` (determinate) → `"Optimizing — iteration 2/5…"`,
 * - `scoring` (determinate) → `"Scoring candidate 2/5…"`,
 * - `iteration_done` (determinate) → `"Finished iteration 2/5…"`,
 * - any phase without a known iteration count → a count-free variant,
 * - indeterminate (no events yet) → `"Optimizing your CV…"`.
 */
export function describeOptimizeProgress(state: OptimizeProgressState): string {
    const counter =
        isDeterminate(state) && state.iteration > 0
            ? `${state.iteration}/${state.maxIterations}`
            : null;

    switch (state.phase) {
        case "scoring_original":
            return "Scoring your current CV…";
        case "optimizing":
            return counter ? `Optimizing — iteration ${counter}…` : "Optimizing…";
        case "scoring":
            return counter ? `Scoring candidate ${counter}…` : "Scoring candidate…";
        case "iteration_done":
            return counter ? `Finished iteration ${counter}…` : "Finished an iteration…";
        default:
            return "Optimizing your CV…";
    }
}

/**
 * Optional running-best summary for the UI (e.g. shown beside the bar), or
 * `null` until an iteration has produced a best score. Example:
 * `"Best so far: 82.0"`.
 */
export function describeBestScore(state: OptimizeProgressState): string | null {
    if (state.bestScore === null) {
        return null;
    }
    return `Best so far: ${state.bestScore.toFixed(1)}`;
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
