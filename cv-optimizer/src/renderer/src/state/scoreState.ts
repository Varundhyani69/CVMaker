/**
 * Pure ATS-score state reconciliation for CV_Builder validation (Task 11.1).
 *
 * Feature: latex-cv-optimizer. Requirements: 9.1.
 *
 * Req 9.1: when the CV_Builder produces a CV_Document for validation, the app
 * scores it with the Scorer (Agent_Service `/score`) and RECORDS the resulting
 * ATS_Score. This module owns the small state machine behind the "Validate"
 * action and the defensive parsing of the scorer's `evaluation` payload into a
 * readable breakdown — kept as SMALL PURE functions (mirroring `previewState`)
 * so they can be unit-tested without React or the IPC bridge, and so the
 * score-calling logic stays cleanly accessible for the Task 11.2 integration
 * test.
 *
 * The `evaluation` returned by `/score` is `unknown` at the IPC boundary (its
 * shape is owned by the Agent_Service). {@link extractScoreBreakdown} narrows it
 * defensively: a malformed/partial payload degrades to `null` rather than
 * throwing, so the UI can still show the authoritative numeric `ats_score`.
 *
 * @module renderer/state/scoreState
 */

import type { ScoreResult } from "../../../shared/ipc";

/**
 * Fixed per-category rubric maximums, mirroring the Agent_Service's
 * `scoring.py` (`CATEGORY_MAXES`) and `evaluator.py`. Each category's raw score
 * is displayed capped at its rubric maximum, matching how `compute_ats_score`
 * aggregates the final ATS_Score.
 */
export const CATEGORY_MAXES = {
    open_source: 35,
    self_projects: 30,
    production: 25,
    technical_skills: 10,
} as const;

/** A category key from {@link CATEGORY_MAXES}. */
export type ScoreCategoryKey = keyof typeof CATEGORY_MAXES;

/** Human-readable labels for each scored category, in display order. */
const CATEGORY_LABELS: Record<ScoreCategoryKey, string> = {
    open_source: "Open Source",
    self_projects: "Self Projects",
    production: "Production",
    technical_skills: "Technical Skills",
};

/** One category line of the score breakdown. */
export interface ScoreCategoryLine {
    /** The category key (e.g. `open_source`). */
    key: ScoreCategoryKey;
    /** A human-readable label (e.g. "Open Source"). */
    label: string;
    /** The category's score, capped at its rubric maximum. */
    score: number;
    /** The category's fixed rubric maximum. */
    max: number;
}

/**
 * A readable breakdown of the scorer's evaluation, derived defensively from the
 * `/score` `evaluation` payload. Optional surface to complement the numeric
 * ATS_Score; `null` when the payload could not be parsed.
 */
export interface ScoreBreakdown {
    /** Per-category capped scores, in {@link CATEGORY_MAXES} order. */
    categories: ScoreCategoryLine[];
    /** Total bonus points added to the ATS_Score. */
    bonus: number;
    /** Total deductions subtracted from the ATS_Score (stored as positive). */
    deductions: number;
    /** Up to five recorded key strengths. */
    keyStrengths: string[];
    /** Up to five recorded areas for improvement. */
    areasForImprovement: string[];
}

/** The phase of the validate→score action. */
export type ScoreStatus = "idle" | "scoring" | "scored" | "error";

/** The reconciled validation state the CV_Builder renders from. */
export interface ScoreState {
    /** Current phase of the validate action. */
    status: ScoreStatus;
    /**
     * The last RECORDED ATS_Score (Req 9.1), or `null` before the first
     * successful score. Retained while a re-score is in flight and across a
     * subsequent scorer failure so the last good score stays visible.
     */
    atsScore: number | null;
    /** The last parsed breakdown, or `null` when unavailable. */
    breakdown: ScoreBreakdown | null;
    /** The scorer-failure message to display, or `null` when not in error. */
    error: string | null;
}

/** The initial validation state: nothing scored yet. */
export const INITIAL_SCORE_STATE: ScoreState = {
    status: "idle",
    atsScore: null,
    breakdown: null,
    error: null,
};

/** Fallback message when a scorer failure carries no detail. */
const DEFAULT_SCORE_ERROR = "Scoring failed.";

/** Narrow an unknown value to a finite number, or return `null`. */
function asFiniteNumber(value: unknown): number | null {
    return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Narrow an unknown value to a plain record. */
function asRecord(value: unknown): Record<string, unknown> | null {
    return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
}

/** Narrow an unknown value to a list of non-empty trimmed strings. */
function asStringList(value: unknown): string[] {
    if (!Array.isArray(value)) {
        return [];
    }
    return value
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.trim())
        .filter((item) => item.length > 0);
}

/**
 * Defensively parse the scorer's `evaluation` payload into a readable
 * {@link ScoreBreakdown}.
 *
 * The payload shape (owned by the Agent_Service `EvaluationData`) is:
 * `{ scores: { <category>: { score, max } }, bonus_points: { total },
 *    deductions: { total }, key_strengths: string[], areas_for_improvement: string[] }`.
 *
 * Each category score is capped at its fixed rubric maximum (mirroring
 * `compute_ats_score`). Missing/invalid fields degrade to `0` / `[]`; if the
 * payload has no recognizable `scores` object at all, returns `null` so the
 * caller can fall back to showing only the numeric ATS_Score.
 *
 * @param evaluation - The `/score` `evaluation` payload (`unknown` at the IPC boundary).
 * @returns A parsed breakdown, or `null` when the payload is unrecognizable.
 */
export function extractScoreBreakdown(evaluation: unknown): ScoreBreakdown | null {
    const root = asRecord(evaluation);
    if (!root) {
        return null;
    }

    const scores = asRecord(root.scores);
    if (!scores) {
        return null;
    }

    const categories: ScoreCategoryLine[] = (Object.keys(CATEGORY_MAXES) as ScoreCategoryKey[]).map(
        (key) => {
            const max = CATEGORY_MAXES[key];
            const category = asRecord(scores[key]);
            const rawScore = category ? asFiniteNumber(category.score) ?? 0 : 0;
            // Cap at the rubric maximum and floor at 0, matching aggregation.
            const score = Math.max(0, Math.min(rawScore, max));
            return { key, label: CATEGORY_LABELS[key], score, max };
        }
    );

    const bonusRecord = asRecord(root.bonus_points);
    const deductionsRecord = asRecord(root.deductions);

    return {
        categories,
        bonus: bonusRecord ? asFiniteNumber(bonusRecord.total) ?? 0 : 0,
        deductions: deductionsRecord ? asFiniteNumber(deductionsRecord.total) ?? 0 : 0,
        keyStrengths: asStringList(root.key_strengths),
        areasForImprovement: asStringList(root.areas_for_improvement),
    };
}

/**
 * Move the state into the "scoring" phase while a `/score` call is in flight.
 * Retains the last recorded ATS_Score and breakdown (so they stay visible) and
 * clears any prior error.
 *
 * @param previous - The current validation state.
 */
export function reduceScoring(previous: ScoreState): ScoreState {
    return {
        status: "scoring",
        atsScore: previous.atsScore,
        breakdown: previous.breakdown,
        error: null,
    };
}

/**
 * Fold a successful {@link ScoreResult} into the validation state (Req 9.1):
 * record the returned `ats_score` and the parsed breakdown, clearing any error.
 *
 * @param result - The `/score` result.
 */
export function reduceScoreSuccess(result: ScoreResult): ScoreState {
    return {
        status: "scored",
        atsScore: result.ats_score,
        breakdown: extractScoreBreakdown(result.evaluation),
        error: null,
    };
}

/**
 * Fold a scorer failure into the validation state. Retains the last recorded
 * ATS_Score/breakdown so the previous good score stays visible while showing the
 * failure message.
 *
 * @param previous - The current validation state.
 * @param message - The failure message to display.
 */
export function reduceScoreError(previous: ScoreState, message: string): ScoreState {
    return {
        status: "error",
        atsScore: previous.atsScore,
        breakdown: previous.breakdown,
        error: message.trim() || DEFAULT_SCORE_ERROR,
    };
}
