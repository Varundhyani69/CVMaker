/**
 * Unit tests for the pure JD optimization-target store (Task 13.1).
 *
 * Feature: latex-cv-optimizer. Requirements: 6.3 (store the JD verbatim as the
 * optimization target), 6.4 (gate optimization when no JD is present).
 *
 * These example/edge-case tests pin down the store/read round-trip and the
 * gating predicate. Task 13.2 adds the dedicated round-trip PROPERTY test
 * (Property 9) across arbitrary strings; these tests intentionally stay small
 * and example-based so they do not duplicate that effort.
 */

import { describe, it, expect } from "vitest";

import { EMPTY_JD_STATE, hasJD, readJD, storeJD } from "./jdStore";

describe("storeJD / readJD", () => {
    it("round-trips the stored JD text verbatim (Req 6.3)", () => {
        const examples = [
            "Senior Backend Engineer",
            "  leading/trailing whitespace preserved  ",
            "multi\nline\njob\ndescription",
            "unicode ✓ and symbols: $ & % # _ { }",
            "",
        ];
        for (const text of examples) {
            expect(readJD(storeJD(EMPTY_JD_STATE, text))).toBe(text);
        }
    });

    it("replaces the prior target without mutating the previous state", () => {
        const first = storeJD(EMPTY_JD_STATE, "first JD");
        const second = storeJD(first, "second JD");
        expect(readJD(second)).toBe("second JD");
        // The previous state object is untouched (pure update).
        expect(readJD(first)).toBe("first JD");
        expect(EMPTY_JD_STATE.text).toBe("");
    });
});

describe("hasJD", () => {
    it("treats empty or whitespace-only targets as no JD (Req 6.4 gate)", () => {
        expect(hasJD(EMPTY_JD_STATE)).toBe(false);
        expect(hasJD(storeJD(EMPTY_JD_STATE, ""))).toBe(false);
        expect(hasJD(storeJD(EMPTY_JD_STATE, "   \n\t  "))).toBe(false);
    });

    it("treats any non-whitespace content as a present JD", () => {
        expect(hasJD(storeJD(EMPTY_JD_STATE, "JD"))).toBe(true);
        expect(hasJD(storeJD(EMPTY_JD_STATE, "  padded  "))).toBe(true);
    });
});
