/**
 * Unit tests for the pure PDF-extraction progress view-model
 * (PDF-import progress feedback).
 *
 * Feature: latex-cv-optimizer. Requirements: 6.1, 6.5.
 *
 * These example/edge-case tests pin down the behavior the JD_Optimizer relies
 * on: a started import is active but indeterminate until the first streamed
 * progress event arrives; each event folds into a determinate `completed/total`
 * state with a "Extracting <stage>… c/t" label; clearing hides the UI; and the
 * helpers (determinate flag, fraction, elapsed formatting) stay within bounds.
 */

import { describe, it, expect } from "vitest";

import type { ExtractProgressPayload } from "../../../shared/ipc";
import {
    INITIAL_EXTRACT_PROGRESS,
    describeExtractProgress,
    formatElapsed,
    isDeterminate,
    progressFraction,
    reduceExtractCleared,
    reduceExtractProgress,
    reduceExtractStart,
} from "./extractProgressState";

function progress(
    stage: string,
    completed: number,
    total = 6
): ExtractProgressPayload {
    return { stage, completed, total };
}

describe("extractProgressState", () => {
    it("starts active but indeterminate before any progress event", () => {
        const state = reduceExtractStart();
        expect(state.active).toBe(true);
        expect(state.stage).toBeNull();
        expect(state.total).toBe(0);
        expect(isDeterminate(state)).toBe(false);
        expect(progressFraction(state)).toBe(0);
        // Falls back to a generic label while indeterminate.
        expect(describeExtractProgress(state)).toBe("Extracting your CV…");
    });

    it("folds a progress event into a determinate completed/total state", () => {
        const state = reduceExtractProgress(reduceExtractStart(), progress("skills", 3, 6));
        expect(state).toEqual({ active: true, stage: "skills", completed: 3, total: 6 });
        expect(isDeterminate(state)).toBe(true);
        expect(progressFraction(state)).toBeCloseTo(0.5, 5);
        // Matches the requirement's example label wording.
        expect(describeExtractProgress(state)).toBe("Extracting Skills… 3/6");
    });

    it("advances across sequential section events", () => {
        let state = reduceExtractStart();
        const sections = ["basics", "work", "education", "skills", "projects", "awards"];
        sections.forEach((stage, index) => {
            state = reduceExtractProgress(state, progress(stage, index, 6));
        });
        // Last event was awards at index 5 of 6.
        expect(state.stage).toBe("awards");
        expect(state.completed).toBe(5);
        expect(state.total).toBe(6);
        expect(describeExtractProgress(state)).toBe("Extracting Awards… 5/6");
    });

    it("clamps garbage/negative counts and never exceeds total", () => {
        const negative = reduceExtractProgress(reduceExtractStart(), progress("work", -4, 6));
        expect(negative.completed).toBe(0);

        const overflow = reduceExtractProgress(reduceExtractStart(), progress("work", 99, 6));
        expect(overflow.completed).toBe(6);
        expect(progressFraction(overflow)).toBe(1);
    });

    it("clearing returns to the hidden idle state", () => {
        const cleared = reduceExtractCleared();
        expect(cleared).toEqual(INITIAL_EXTRACT_PROGRESS);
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
