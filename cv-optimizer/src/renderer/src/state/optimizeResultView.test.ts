/**
 * Unit tests for the pure optimize-result view-model (Task 14.1).
 *
 * Feature: latex-cv-optimizer. Requirements: 8.4, 9.2, 9.3, 9.4.
 *
 * These example/edge-case tests pin the presentation decisions the JD_Optimizer
 * results view relies on: the improvement comparison (Req 9.2/9.3), the
 * "no honest improvement found" outcome when the original is retained (Req 9.4),
 * the scorer-failure outcome (Req 8.6 / task 14.2 seam), and the stop-reason
 * labels shown alongside the final score (Req 8.4).
 */

import { describe, it, expect } from "vitest";

import type { JSONResume } from "../../../shared/cv-document";
import type { OptimizeResult } from "../../../shared/ipc";
import { deriveOptimizeResultView, formatScore } from "./optimizeResultView";

const RESUME: JSONResume = { basics: { name: "Ada Lovelace" } };

function makeResult(overrides: Partial<OptimizeResult>): OptimizeResult {
    return {
        original_score: 70,
        final_cv_document: RESUME,
        final_score: 70,
        history: [],
        regressed: false,
        stop_reason: "plateau",
        message: "",
        ...overrides,
    };
}

describe("formatScore", () => {
    it("trims a trailing .0 from whole scores", () => {
        expect(formatScore(78)).toBe("78");
        expect(formatScore(78.0)).toBe("78");
    });

    it("keeps a single decimal place", () => {
        expect(formatScore(78.5)).toBe("78.5");
        expect(formatScore(78.46)).toBe("78.5");
    });

    it("renders a dash for non-finite scores", () => {
        expect(formatScore(Number.NaN)).toBe("—");
    });
});

describe("deriveOptimizeResultView — improvement (Req 9.2/9.3)", () => {
    const view = deriveOptimizeResultView(
        makeResult({
            original_score: 70,
            final_score: 78.5,
            history: [
                { iteration: 1, score: 74 },
                { iteration: 2, score: 78.5 },
                { iteration: 3, score: 78.7 },
            ],
            stop_reason: "plateau",
            message: "Optimization stopped (plateau); improved ATS score by 8.5 points.",
        })
    );

    it("flags an improvement and computes the delta", () => {
        expect(view.improved).toBe(true);
        expect(view.outcome).toBe("improved");
        expect(view.delta).toBeCloseTo(8.5);
        expect(view.regressed).toBe(false);
    });

    it("confirms the non-regression guarantee holds (Req 9.3)", () => {
        expect(view.nonRegressionHolds).toBe(true);
    });

    it("produces an improvement headline and comparison detail", () => {
        expect(view.comparisonHeadline).toContain("+8.5");
        expect(view.comparisonDetail).toContain("70");
        expect(view.comparisonDetail).toContain("78.5");
    });

    it("labels the plateau stop reason and tracks the best history score", () => {
        expect(view.stopReasonLabel).toBe("Score plateaued");
        expect(view.bestHistoryScore).toBe(78.7);
    });
});

describe("deriveOptimizeResultView — no honest improvement (Req 9.4)", () => {
    const view = deriveOptimizeResultView(
        makeResult({
            original_score: 82,
            final_score: 82,
            regressed: true,
            history: [{ iteration: 1, score: 80 }],
            stop_reason: "plateau",
            message: "no honest improvement found",
        })
    );

    it("reports no improvement and keeps non-regression intact", () => {
        expect(view.outcome).toBe("no_improvement");
        expect(view.improved).toBe(false);
        expect(view.regressed).toBe(true);
        expect(view.nonRegressionHolds).toBe(true);
        expect(view.delta).toBe(0);
    });

    it("headlines that no honest improvement was found", () => {
        expect(view.comparisonHeadline).toBe("No honest improvement found");
        expect(view.comparisonDetail).toContain("82");
    });
});

describe("deriveOptimizeResultView — scorer failure (Req 8.6)", () => {
    const view = deriveOptimizeResultView(
        makeResult({
            original_score: 65,
            final_score: 65,
            stop_reason: "scorer_failure",
            history: [{ iteration: 1, score: 65 }],
            message: "Scoring failed on iteration 2; returning the last successfully scored CV.",
        })
    );

    it("marks the scorer-failure outcome", () => {
        expect(view.isScorerFailure).toBe(true);
        expect(view.outcome).toBe("scorer_failure");
        expect(view.stopReasonLabel).toBe("Scoring failed");
    });

    it("frames the result as the last successfully scored CV, not an improvement", () => {
        expect(view.comparisonHeadline).toContain("scoring failed");
        expect(view.comparisonDetail).toContain("last one that was successfully scored");
        // The returned score is reframed and the comparison framing is suppressed.
        expect(view.finalScoreLabel).toBe("Last successfully scored (quality)");
        expect(view.showComparison).toBe(false);
        expect(view.improved).toBe(false);
    });

    it("surfaces the failure message for presentation", () => {
        expect(view.scorerFailureMessage).toBe(
            "Scoring failed on iteration 2; returning the last successfully scored CV."
        );
    });

    it("defaults the failure message when the loop supplied none", () => {
        const noMessage = deriveOptimizeResultView(
            makeResult({ stop_reason: "scorer_failure", message: "" })
        );
        expect(noMessage.scorerFailureMessage).toBe(
            "Scoring failed during an optimization iteration."
        );
    });

    it("still exposes the pre-failure iteration history", () => {
        expect(view.history).toEqual([{ iteration: 1, score: 65 }]);
        expect(view.bestHistoryScore).toBe(65);
    });
});

describe("deriveOptimizeResultView — max iterations + unchanged score", () => {
    const view = deriveOptimizeResultView(
        makeResult({
            original_score: 70,
            final_score: 70,
            regressed: false,
            history: [{ iteration: 1, score: 70 }],
            stop_reason: "max_iterations",
        })
    );

    it("labels the max-iterations stop reason", () => {
        expect(view.stopReasonLabel).toBe("Reached the iteration limit");
    });

    it("falls back to a no-change headline when final equals original", () => {
        expect(view.outcome).toBe("no_improvement");
        expect(view.improved).toBe(false);
        expect(view.comparisonHeadline).toBe("No change in score");
    });
});
