/**
 * Pure presentation view-model for an optimize run result (Task 14.1).
 *
 * Feature: latex-cv-optimizer.
 * Requirements:
 *   8.4 — when a Score_Plateau is reached, present the final optimized
 *         CV_Document with its ATS_Score (and the stop reason).
 *   9.2 — compare the final ATS_Score to the original input CV_Document's score.
 *   9.3 — confirm the final ATS_Score is >= the original ATS_Score.
 *   9.4 — IF the final score is lower than the original, present the ORIGINAL
 *         CV_Document and report that no honest improvement was found.
 *
 * The JD_Optimizer results view ({@link module:renderer/components/OptimizeResults})
 * needs to turn the raw {@link OptimizeResult} (mirrors the Agent_Service
 * `/optimize` response) into the human-readable comparison, stop-reason label,
 * and outcome banner it renders. That derivation is captured here as a SMALL
 * PURE function so it can be unit-tested without React, timers, or the IPC
 * bridge — the same pattern as {@link module:renderer/state/previewState}.
 *
 * @module renderer/state/optimizeResultView
 */

import type { OptimizeResult } from "../../../shared/ipc";

/** The three honest outcomes of an optimize run, used to pick a banner style. */
export type OptimizeOutcome =
    /** A candidate strictly beat the original (Req 9.2/9.3). */
    | "improved"
    /** No candidate beat the original; the original is retained (Req 9.4). */
    | "no_improvement"
    /** The Scorer failed during the run (Req 8.6; full handling in task 14.2). */
    | "scorer_failure";

/** The derived, render-ready view of an {@link OptimizeResult}. */
export interface OptimizeResultView {
    /** The original input CV_Document's ATS_Score. */
    originalScore: number;
    /** The final (returned) CV_Document's ATS_Score. */
    finalScore: number;
    /** `finalScore - originalScore`; never negative by the non-regression rule. */
    delta: number;
    /** True when a candidate strictly improved on the original (Req 9.2/9.3). */
    improved: boolean;
    /** True when no honest improvement was found and the original was kept (Req 9.4). */
    regressed: boolean;
    /**
     * Whether the non-regression guarantee holds (`finalScore >= originalScore`,
     * Req 9.3). Always expected to be `true`; surfaced so the UI can flag a
     * contract violation rather than silently present a regressed score.
     */
    nonRegressionHolds: boolean;
    /** Which outcome banner to show. */
    outcome: OptimizeOutcome;
    /** The raw stop reason from the loop. */
    stopReason: OptimizeResult["stop_reason"];
    /** Human-readable label for {@link OptimizeResultView.stopReason}. */
    stopReasonLabel: string;
    /** Short outcome headline (e.g. "Improved by +6.5 points"). */
    comparisonHeadline: string;
    /** Supporting comparison detail (e.g. "Original 72 -> final 78.5"). */
    comparisonDetail: string;
    /**
     * Label for the prominent final-score card. On a Scorer failure (Req 8.6)
     * the returned `final_score` is the LAST successfully recorded score, so it
     * is reframed accordingly rather than presented as a completed "final" score.
     */
    finalScoreLabel: string;
    /**
     * Whether to present the original→final comparison framing (the "Change"
     * card and the non-regression note). False on a Scorer failure (Req 8.6),
     * where the run was interrupted and framing the partial result as an
     * "improvement" over the original would be misleading.
     */
    showComparison: boolean;
    /**
     * Whether the run halted on a Scorer failure (Req 8.6). Drives the
     * "last successfully scored document + failure message" presentation.
     */
    isScorerFailure: boolean;
    /**
     * On a Scorer failure (Req 8.6), the failure detail to display — the loop's
     * own `message` when present, otherwise a clear default. `null` when the run
     * did not fail scoring.
     */
    scorerFailureMessage: string | null;
    /** The per-iteration score history (iteration 1..n). */
    history: OptimizeResult["history"];
    /** The best score seen across iterations, or `null` when no iteration ran. */
    bestHistoryScore: number | null;
    /** The loop's own summary message. */
    message: string;
}

/** Stop-reason → human label. */
const STOP_REASON_LABELS: Record<OptimizeResult["stop_reason"], string> = {
    plateau: "Score plateaued",
    max_iterations: "Reached the iteration limit",
    scorer_failure: "Scoring failed",
};

/**
 * Format an ATS score for display: rounded to at most one decimal place with a
 * trailing `.0` trimmed (e.g. `78` not `78.0`, `78.5` kept). Pure.
 */
export function formatScore(score: number): string {
    if (!Number.isFinite(score)) {
        return "—";
    }
    const rounded = Math.round(score * 10) / 10;
    return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/**
 * Derive the render-ready {@link OptimizeResultView} from a raw
 * {@link OptimizeResult} (Req 8.4, 9.2–9.4). Pure: depends only on its input.
 *
 * The outcome is chosen so the UI always tells the honest story:
 *   - `scorer_failure` → the run halted on a Scorer error (Req 8.6 / task 14.2);
 *   - `regressed` (no candidate beat the original) → the original is the result
 *     and "no honest improvement found" is reported (Req 9.4);
 *   - otherwise an improvement (or, defensively, an unchanged score) is shown
 *     with the non-regression comparison (Req 9.2/9.3).
 *
 * @param result - The optimize loop result from `window.api.optimize`.
 * @returns The derived view used by the results presentation.
 */
export function deriveOptimizeResultView(result: OptimizeResult): OptimizeResultView {
    const delta = result.final_score - result.original_score;
    const isScorerFailure = result.stop_reason === "scorer_failure";
    const improved = !isScorerFailure && !result.regressed && delta > 0;

    const outcome: OptimizeOutcome = isScorerFailure
        ? "scorer_failure"
        : improved
            ? "improved"
            : "no_improvement";

    const bestHistoryScore =
        result.history.length > 0
            ? result.history.reduce((max, entry) => Math.max(max, entry.score), -Infinity)
            : null;

    let comparisonHeadline: string;
    let comparisonDetail: string;
    if (isScorerFailure) {
        // Req 8.6: the run was interrupted; the CV below is the last one that
        // scored successfully. Don't frame it as a completed improvement.
        comparisonHeadline = "Optimization stopped — scoring failed";
        comparisonDetail =
            "The CV below is the last one that was successfully scored " +
            `(ATS score ${formatScore(result.final_score)}).`;
    } else if (improved) {
        comparisonHeadline = `Improved by +${formatScore(delta)} point${delta === 1 ? "" : "s"}`;
        comparisonDetail = `Original ${formatScore(result.original_score)} \u2192 final ${formatScore(
            result.final_score
        )}`;
    } else if (result.regressed) {
        // Req 9.4: no candidate beat the original; the original is the result.
        comparisonHeadline = "No honest improvement found";
        comparisonDetail = `Your original CV already scored best (${formatScore(
            result.original_score
        )}), so it was kept unchanged.`;
    } else {
        // Defensive: final equals original but not flagged as regressed.
        comparisonHeadline = "No change in score";
        comparisonDetail = `Score held at ${formatScore(result.final_score)}.`;
    }

    return {
        originalScore: result.original_score,
        finalScore: result.final_score,
        delta,
        improved,
        regressed: result.regressed,
        nonRegressionHolds: result.final_score >= result.original_score,
        outcome,
        stopReason: result.stop_reason,
        stopReasonLabel: STOP_REASON_LABELS[result.stop_reason] ?? result.stop_reason,
        comparisonHeadline,
        comparisonDetail,
        finalScoreLabel: isScorerFailure
            ? "Last successfully scored (quality)"
            : "Final resume-quality score",
        showComparison: !isScorerFailure,
        isScorerFailure,
        scorerFailureMessage: isScorerFailure
            ? result.message ||
            "Scoring failed during an optimization iteration."
            : null,
        history: result.history,
        bestHistoryScore,
        message: result.message,
    };
}
