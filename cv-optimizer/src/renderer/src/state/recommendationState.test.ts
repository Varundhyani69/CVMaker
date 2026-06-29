/**
 * Unit tests for the pure Skill_Recommendation + Comfort_Level reconciliation
 * (Task 13.3).
 *
 * Feature: latex-cv-optimizer. Requirements: 7.1, 7.2.
 *
 * These example/edge-case tests pin down the Req 7.1/7.2 behavior the
 * JD_Optimizer relies on: a successful `/recommend-skills` result is displayed
 * with each recommendation's `comfort` left ungated (Req 7.1); the user can
 * assign a Comfort_Level to a single recommendation without disturbing the
 * others (Req 7.2); and the `{ skill: Comfort_Level }` comfort map handed to
 * `/optimize` (task 14.1) includes only the recommendations the user has
 * actually gated.
 */

import { describe, it, expect } from "vitest";

import type { RecommendResult, SkillRecommendation } from "../../../shared/ipc";
import {
    COMFORT_OPTIONS,
    INITIAL_RECOMMEND_STATE,
    buildComfortMap,
    reduceRecommendError,
    reduceRecommendLoading,
    reduceRecommendSuccess,
    setRecommendationComfort,
} from "./recommendationState";

/** Build a Skill_Recommendation with sensible defaults for tests. */
function rec(
    skill: string,
    overrides: Partial<SkillRecommendation> = {}
): SkillRecommendation {
    return {
        skill,
        source: "jd",
        rationale: `${skill} appears in the JD`,
        comfort: null,
        targetSection: "skills",
        ...overrides,
    };
}

const result = (recommendations: SkillRecommendation[]): RecommendResult => ({
    recommendations,
});

describe("COMFORT_OPTIONS", () => {
    it("offers the three Req 7.2 Comfort_Levels in display order", () => {
        expect(COMFORT_OPTIONS.map((o) => o.value)).toEqual([
            "i_know_this",
            "somewhat",
            "dont_add",
        ]);
    });
});

describe("reduceRecommendLoading", () => {
    it("enters the loading phase with a clean slate", () => {
        const next = reduceRecommendLoading();
        expect(next.status).toBe("loading");
        expect(next.recommendations).toEqual([]);
        expect(next.error).toBeNull();
    });
});

describe("reduceRecommendSuccess", () => {
    it("displays the returned recommendations ungated (Req 7.1)", () => {
        const next = reduceRecommendSuccess(result([rec("Rust"), rec("Kubernetes")]));
        expect(next.status).toBe("loaded");
        expect(next.recommendations.map((r) => r.skill)).toEqual(["Rust", "Kubernetes"]);
        expect(next.recommendations.every((r) => r.comfort === null)).toBe(true);
        expect(next.error).toBeNull();
    });

    it("preserves a comfort the service already supplied", () => {
        const next = reduceRecommendSuccess(result([rec("Go", { comfort: "i_know_this" })]));
        expect(next.recommendations[0].comfort).toBe("i_know_this");
    });

    it("tolerates a missing recommendations array", () => {
        const next = reduceRecommendSuccess({} as RecommendResult);
        expect(next.status).toBe("loaded");
        expect(next.recommendations).toEqual([]);
    });
});

describe("reduceRecommendError", () => {
    it("surfaces the failure message", () => {
        const next = reduceRecommendError("Service unavailable");
        expect(next.status).toBe("error");
        expect(next.recommendations).toEqual([]);
        expect(next.error).toBe("Service unavailable");
    });

    it("falls back to a default message for an empty error", () => {
        const next = reduceRecommendError("   ");
        expect(next.error).toBe("Could not get skill recommendations.");
    });
});

describe("setRecommendationComfort", () => {
    it("assigns a Comfort_Level to only the matching recommendation (Req 7.2)", () => {
        const recommendations = [rec("Rust"), rec("Kubernetes")];
        const next = setRecommendationComfort(recommendations, "Kubernetes", "somewhat");
        expect(next.find((r) => r.skill === "Kubernetes")?.comfort).toBe("somewhat");
        expect(next.find((r) => r.skill === "Rust")?.comfort).toBeNull();
    });

    it("does not mutate the input list", () => {
        const recommendations = [rec("Rust")];
        const next = setRecommendationComfort(recommendations, "Rust", "dont_add");
        expect(recommendations[0].comfort).toBeNull();
        expect(next).not.toBe(recommendations);
    });

    it("is a no-op when no recommendation matches the skill", () => {
        const recommendations = [rec("Rust")];
        const next = setRecommendationComfort(recommendations, "Java", "i_know_this");
        expect(next.map((r) => r.comfort)).toEqual([null]);
    });
});

describe("buildComfortMap", () => {
    it("includes only gated recommendations (Req 7.2)", () => {
        const recommendations = [
            rec("Rust", { comfort: "i_know_this" }),
            rec("Kubernetes"),
            rec("Go", { comfort: "dont_add" }),
        ];
        expect(buildComfortMap(recommendations)).toEqual({
            Rust: "i_know_this",
            Go: "dont_add",
        });
    });

    it("returns an empty map when nothing is gated", () => {
        expect(buildComfortMap([rec("Rust"), rec("Go")])).toEqual({});
    });

    it("lets the last gated occurrence of a duplicate skill win", () => {
        const recommendations = [
            rec("Rust", { comfort: "i_know_this" }),
            rec("Rust", { comfort: "somewhat" }),
        ];
        expect(buildComfortMap(recommendations)).toEqual({ Rust: "somewhat" });
    });
});

describe("INITIAL_RECOMMEND_STATE", () => {
    it("starts idle with nothing requested", () => {
        expect(INITIAL_RECOMMEND_STATE).toEqual({
            status: "idle",
            recommendations: [],
            error: null,
        });
    });
});
