/**
 * Unit tests for the pure optimize-loop progress view-model
 * (optimization progress feedback).
 *
 * Feature: latex-cv-optimizer. Requirements: 8.1, 8.4, 8.5.
 *
 * These example/edge-case tests pin down the behavior the JD_Optimizer relies
 * on: a started optimization is active but indeterminate until the first
 * streamed progress event arrives; each event folds into a determinate
 * iteration/max state with the requirement's example labels ("Scoring your
 * current CV…", "Optimizing — iteration 2/5…", "Scoring candidate 2/5…"); the
 * running best is carried forward across phases; clearing hides the UI; and the
 * helpers (determinate flag, fraction, elapsed formatting) stay within bounds.
 */

import { describe, it, expect } from "vitest";

import type { OptimizeProgressPayload } from "../../../shared/ipc";
import {
    INITIAL_OPTIMIZE_PROGRESS,
    describeBestScore,
    describeOptimizeProgress,
    formatElapsed,
    isDeterminate,
    progressFraction,
    reduceOptimizeCleared,
    reduceOptimizeProgress,
    reduceOptimizeStart,
} from "./optimizeProgressState";

function ev(payload: OptimizeProgressPayload): OptimizeProgressPayload {
    return payload;
}

describe("optimizeProgressState", () => {
    it("starts active but indeterminate before any progress event", () => {
        const state = reduceOptimizeStart();
        expect(state.active).toBe(true);
        expect(state.phase).toBeNull();
        expect(state.maxIterations).toBe(0);
        expect(state.bestScore).toBeNull();
        expect(isDeterminate(state)).toBe(false);
        expect(progressFraction(state)).toBe(0);
        // Falls back to a generic label while indeterminate.
        expect(describeOptimizeProgress(state)).toBe("Optimizing your CV…");
        expect(describeBestScore(state)).toBeNull();
    });

    it("labels the original-scoring phase and keeps fraction at 0", () => {
        const state = reduceOptimizeProgress(
            reduceOptimizeStart(),
            ev({ phase: "scoring_original" })
        );
        expect(state.phase).toBe("scoring_original");
        expect(describeOptimizeProgress(state)).toBe("Scoring your current CV…");
        // No max_iterations reported yet → still indeterminate.
        expect(isDeterminate(state)).toBe(false);
        expect(progressFraction(state)).toBe(0);
    });

    it("folds an optimizing event into a determinate iteration/max state", () => {
        const state = reduceOptimizeProgress(
            reduceOptimizeStart(),
            ev({ phase: "optimizing", iteration: 2, max_iterations: 5 })
        );
        expect(state).toEqual({
            active: true,
            phase: "optimizing",
            iteration: 2,
            maxIterations: 5,
            bestScore: null,
            lastScore: null,
        });
        expect(isDeterminate(state)).toBe(true);
        // (iteration - 1) / max → 1/5.
        expect(progressFraction(state)).toBeCloseTo(0.2, 5);
        expect(describeOptimizeProgress(state)).toBe("Optimizing — iteration 2/5…");
    });

    it("labels the candidate-scoring phase with the iteration counter", () => {
        const state = reduceOptimizeProgress(
            reduceOptimizeStart(),
            ev({ phase: "scoring", iteration: 2, max_iterations: 5 })
        );
        expect(describeOptimizeProgress(state)).toBe("Scoring candidate 2/5…");
        // (iteration - 0.5) / max → 1.5/5 = 0.3.
        expect(progressFraction(state)).toBeCloseTo(0.3, 5);
    });

    it("advances and carries the running best across a full iteration", () => {
        let state = reduceOptimizeStart();
        state = reduceOptimizeProgress(state, ev({ phase: "scoring_original" }));
        state = reduceOptimizeProgress(
            state,
            ev({ phase: "optimizing", iteration: 1, max_iterations: 5 })
        );
        state = reduceOptimizeProgress(
            state,
            ev({ phase: "scoring", iteration: 1, max_iterations: 5 })
        );
        state = reduceOptimizeProgress(
            state,
            ev({
                phase: "iteration_done",
                iteration: 1,
                max_iterations: 5,
                best_score: 80,
                last_score: 80,
            })
        );
        expect(state.phase).toBe("iteration_done");
        expect(state.bestScore).toBe(80);
        expect(state.lastScore).toBe(80);
        // iteration / max → 1/5.
        expect(progressFraction(state)).toBeCloseTo(0.2, 5);
        expect(describeOptimizeProgress(state)).toBe("Finished iteration 1/5…");
        expect(describeBestScore(state)).toBe("Best so far: 80.0");

        // A subsequent optimizing event for iteration 2 carries the best forward.
        state = reduceOptimizeProgress(
            state,
            ev({ phase: "optimizing", iteration: 2, max_iterations: 5 })
        );
        expect(state.bestScore).toBe(80);
        expect(describeBestScore(state)).toBe("Best so far: 80.0");
    });

    it("clamps a negative/garbage iteration and never exceeds the cap", () => {
        const negative = reduceOptimizeProgress(
            reduceOptimizeStart(),
            ev({ phase: "optimizing", iteration: -4, max_iterations: 5 })
        );
        expect(negative.iteration).toBe(0);
        expect(progressFraction(negative)).toBe(0);

        const overflow = reduceOptimizeProgress(
            reduceOptimizeStart(),
            ev({ phase: "iteration_done", iteration: 99, max_iterations: 5, best_score: 90 })
        );
        expect(progressFraction(overflow)).toBe(1);
    });

    it("clearing returns to the hidden idle state", () => {
        const cleared = reduceOptimizeCleared();
        expect(cleared).toEqual(INITIAL_OPTIMIZE_PROGRESS);
        expect(cleared.active).toBe(false);
        expect(isDeterminate(cleared)).toBe(false);
    });

    it("formats elapsed seconds as a compact timer", () => {
        expect(formatElapsed(0)).toBe("0s");
        expect(formatElapsed(42)).toBe("42s");
        expect(formatElapsed(60)).toBe("1m 00s");
        expect(formatElapsed(125)).toBe("2m 05s");
        // Negative input is clamped.
        expect(formatElapsed(-10)).toBe("0s");
    });
});
