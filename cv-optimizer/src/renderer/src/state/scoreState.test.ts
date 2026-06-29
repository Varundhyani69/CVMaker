/**
 * Unit tests for the pure ATS-score state reconciliation (Task 11.1).
 *
 * Feature: latex-cv-optimizer. Requirements: 9.1.
 *
 * These example/edge-case tests pin down the Req 9.1 behavior the CV_Builder's
 * "Validate" action relies on: a successful score RECORDS the returned
 * `ats_score` (and a parsed breakdown); an in-flight re-score retains the last
 * recorded score so it stays visible; a scorer failure surfaces a message while
 * keeping the previous good score. They also exercise the defensive parsing of
 * the scorer's `evaluation` payload (capping per-category scores, degrading a
 * malformed payload to `null`).
 */

import { describe, it, expect } from "vitest";

import type { ScoreResult } from "../../../shared/ipc";
import {
    CATEGORY_MAXES,
    INITIAL_SCORE_STATE,
    extractScoreBreakdown,
    reduceScoreError,
    reduceScoreSuccess,
    reduceScoring,
    type ScoreState,
} from "./scoreState";

/** A representative, well-formed `EvaluationData` payload from `/score`. */
const evaluation = {
    scores: {
        open_source: { score: 20, max: 35 },
        self_projects: { score: 25, max: 30 },
        production: { score: 10, max: 25 },
        technical_skills: { score: 8, max: 10 },
    },
    bonus_points: { total: 5 },
    deductions: { total: 3 },
    key_strengths: ["Strong OSS contributions", "  ", "Clear impact metrics"],
    areas_for_improvement: ["Add production experience"],
};

const success = (ats_score: number, evaluationPayload: unknown = evaluation): ScoreResult => ({
    evaluation: evaluationPayload,
    ats_score,
});

describe("reduceScoring", () => {
    it("enters the scoring phase and clears any prior error", () => {
        const prior: ScoreState = {
            status: "error",
            atsScore: 42,
            breakdown: null,
            error: "boom",
        };
        const next = reduceScoring(prior);
        expect(next.status).toBe("scoring");
        expect(next.error).toBeNull();
    });

    it("retains the last recorded ATS_Score and breakdown while re-scoring", () => {
        const prior = reduceScoreSuccess(success(63));
        const next = reduceScoring(prior);
        expect(next.atsScore).toBe(63);
        expect(next.breakdown).toBe(prior.breakdown);
    });
});

describe("reduceScoreSuccess", () => {
    it("records the returned ats_score and a parsed breakdown (Req 9.1)", () => {
        const next = reduceScoreSuccess(success(63));
        expect(next.status).toBe("scored");
        expect(next.atsScore).toBe(63);
        expect(next.error).toBeNull();
        expect(next.breakdown).not.toBeNull();
        expect(next.breakdown?.bonus).toBe(5);
        expect(next.breakdown?.deductions).toBe(3);
    });

    it("records the score even when the evaluation payload is unparseable", () => {
        const next = reduceScoreSuccess(success(50, "not an object"));
        expect(next.status).toBe("scored");
        expect(next.atsScore).toBe(50);
        expect(next.breakdown).toBeNull();
    });
});

describe("reduceScoreError", () => {
    it("surfaces the failure message but keeps the last good score visible", () => {
        const scored = reduceScoreSuccess(success(63));
        const next = reduceScoreError(scored, "Scorer unavailable");
        expect(next.status).toBe("error");
        expect(next.atsScore).toBe(63);
        expect(next.breakdown).toBe(scored.breakdown);
        expect(next.error).toBe("Scorer unavailable");
    });

    it("falls back to a default message for an empty error", () => {
        const next = reduceScoreError(INITIAL_SCORE_STATE, "   ");
        expect(next.error).toBe("Scoring failed.");
        expect(next.atsScore).toBeNull();
    });
});

describe("extractScoreBreakdown", () => {
    it("parses categories in rubric order with their fixed maximums", () => {
        const breakdown = extractScoreBreakdown(evaluation);
        expect(breakdown?.categories.map((c) => c.key)).toEqual([
            "open_source",
            "self_projects",
            "production",
            "technical_skills",
        ]);
        expect(breakdown?.categories.map((c) => c.max)).toEqual([
            CATEGORY_MAXES.open_source,
            CATEGORY_MAXES.self_projects,
            CATEGORY_MAXES.production,
            CATEGORY_MAXES.technical_skills,
        ]);
    });

    it("caps a category score at its rubric maximum and floors at 0", () => {
        const breakdown = extractScoreBreakdown({
            scores: {
                open_source: { score: 999, max: 35 },
                self_projects: { score: -5, max: 30 },
                production: { score: 10, max: 25 },
                technical_skills: { score: 8, max: 10 },
            },
        });
        const byKey = Object.fromEntries(
            (breakdown?.categories ?? []).map((c) => [c.key, c.score])
        );
        expect(byKey.open_source).toBe(35);
        expect(byKey.self_projects).toBe(0);
    });

    it("drops blank strings from key strengths / areas for improvement", () => {
        const breakdown = extractScoreBreakdown(evaluation);
        expect(breakdown?.keyStrengths).toEqual([
            "Strong OSS contributions",
            "Clear impact metrics",
        ]);
        expect(breakdown?.areasForImprovement).toEqual(["Add production experience"]);
    });

    it("returns null for a payload with no recognizable scores object", () => {
        expect(extractScoreBreakdown({ bonus_points: { total: 1 } })).toBeNull();
        expect(extractScoreBreakdown("nope")).toBeNull();
        expect(extractScoreBreakdown(null)).toBeNull();
    });

    it("degrades missing bonus/deductions to 0 without throwing", () => {
        const breakdown = extractScoreBreakdown({
            scores: { open_source: { score: 10, max: 35 } },
        });
        expect(breakdown?.bonus).toBe(0);
        expect(breakdown?.deductions).toBe(0);
    });
});
