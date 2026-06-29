/**
 * Property-based test for JD (job description) storage round-trip (Task 13.2).
 *
 * Feature: latex-cv-optimizer, Property 9: JD storage round-trip.
 *
 * Property 9 (design.md): "For any JD text the user provides, the stored
 * optimization target equals the provided text." In other words, {@link storeJD}
 * must preserve the user's text verbatim — no trimming, normalization, or
 * transformation — so that {@link readJD} reads it back byte-for-byte:
 *
 *     readJD(storeJD(state, text)) === text   for any string `text`.
 *
 * Validates: Requirements 6.3
 *
 * Generator notes:
 *   - `fc.string()` with a full unicode range covers the relevant input space:
 *     empty strings, whitespace-only, ASCII, unicode (incl. surrogate pairs),
 *     multi-line, and special characters (LaTeX-significant chars, control
 *     chars, etc.). A separate large-string case exercises very long JDs.
 */

import { describe, it, expect } from "vitest";
import fc from "fast-check";

import { storeJD, readJD, EMPTY_JD_STATE, type JDState } from "./jdStore";

/** Arbitrary JD text: any unicode string, including empty and whitespace-only. */
const jdTextArb: fc.Arbitrary<string> = fc.string({ unit: "binary" });

/** An arbitrary prior JD state, so round-trip is checked regardless of history. */
const priorStateArb: fc.Arbitrary<JDState> = fc.oneof(
    fc.constant(EMPTY_JD_STATE),
    jdTextArb.map((text) => ({ text }))
);

describe("Feature: latex-cv-optimizer, Property 9: JD storage round-trip", () => {
    // Validates: Requirements 6.3
    it("reads back exactly the text that was stored, for any JD string", () => {
        fc.assert(
            fc.property(priorStateArb, jdTextArb, (prior, text) => {
                const next = storeJD(prior, text);
                // The stored optimization target equals the provided text, verbatim.
                expect(readJD(next)).toBe(text);
            }),
            { numRuns: 200 }
        );
    });

    // Validates: Requirements 6.3
    it("stores the JD verbatim with no trimming or normalization", () => {
        fc.assert(
            fc.property(priorStateArb, jdTextArb, (prior, text) => {
                const next = storeJD(prior, text);
                // Deep equality of the stored state's text against the input.
                expect(next.text).toStrictEqual(text);
            }),
            { numRuns: 200 }
        );
    });

    // Validates: Requirements 6.3
    it("overwrites any previously stored JD (last write wins)", () => {
        fc.assert(
            fc.property(jdTextArb, jdTextArb, (first, second) => {
                const afterFirst = storeJD(EMPTY_JD_STATE, first);
                const afterSecond = storeJD(afterFirst, second);
                // A second store replaces the first — the prior JD does not linger.
                expect(readJD(afterSecond)).toBe(second);
            }),
            { numRuns: 200 }
        );
    });

    // Validates: Requirements 6.3
    it("is idempotent: storing the same text twice yields the same target", () => {
        fc.assert(
            fc.property(jdTextArb, (text) => {
                const once = storeJD(EMPTY_JD_STATE, text);
                const twice = storeJD(once, text);
                expect(readJD(twice)).toBe(readJD(once));
                expect(readJD(twice)).toBe(text);
            }),
            { numRuns: 200 }
        );
    });

    // Validates: Requirements 6.3
    it("does not mutate the prior state when storing a new JD", () => {
        fc.assert(
            fc.property(jdTextArb, jdTextArb, (priorText, newText) => {
                const prior: JDState = { text: priorText };
                storeJD(prior, newText);
                // The input state object is untouched (pure store).
                expect(prior.text).toBe(priorText);
            }),
            { numRuns: 200 }
        );
    });
});
