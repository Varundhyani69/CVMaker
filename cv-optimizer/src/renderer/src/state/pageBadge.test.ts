/**
 * Unit tests for the one-page badge model (Feature 5).
 *
 * Feature: latex-cv-optimizer. Requirements: one-page guardrail.
 */

import { describe, it, expect } from "vitest";

import { pageBadge } from "./pageBadge";

describe("pageBadge", () => {
    it("returns null when the page count is unknown", () => {
        expect(pageBadge(null)).toBeNull();
        expect(pageBadge(undefined)).toBeNull();
    });

    it("returns null for invalid or sub-one counts", () => {
        expect(pageBadge(0)).toBeNull();
        expect(pageBadge(-1)).toBeNull();
        expect(pageBadge(Number.NaN)).toBeNull();
        expect(pageBadge(Number.POSITIVE_INFINITY)).toBeNull();
    });

    it("shows a green one-page badge for exactly one page", () => {
        expect(pageBadge(1)).toEqual({ tone: "ok", label: "1 page" });
    });

    it("shows an amber overflow warning for more than one page", () => {
        expect(pageBadge(2)).toEqual({ tone: "warn", label: "2 pages — exceeds one page" });
        expect(pageBadge(5)).toEqual({ tone: "warn", label: "5 pages — exceeds one page" });
    });
});
