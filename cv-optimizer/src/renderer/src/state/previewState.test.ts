/**
 * Unit tests for the pure preview-state reconciliation (Task 10.9).
 *
 * Feature: latex-cv-optimizer. Requirements: 3.3, 3.5.
 *
 * These example/edge-case tests pin down the Req 3.5 behavior the live preview
 * relies on: a successful render replaces the shown PDF and clears the error; a
 * failed render KEEPS the last successfully rendered PDF and surfaces the
 * captured compilation log as the error.
 */

import { describe, it, expect } from "vitest";

import type { RenderResult } from "../../../shared/ipc";
import {
    INITIAL_PREVIEW_STATE,
    reducePreview,
    reducePreviewError,
} from "./previewState";

const ok = (pdfBase64: string): RenderResult => ({
    latex: "\\documentclass{article}",
    pdfBase64,
    compiled: true,
});

const failed = (log?: string): RenderResult => ({
    latex: "\\documentclass{article}",
    compiled: false,
    log,
});

describe("reducePreview", () => {
    it("adopts the new PDF and clears any error on a successful compile", () => {
        const next = reducePreview(INITIAL_PREVIEW_STATE, ok("AAAA"));
        expect(next).toEqual({ pdfBase64: "AAAA", error: null });
    });

    it("replaces a prior preview and clears a prior error on success", () => {
        const prior = { pdfBase64: "OLD", error: "boom" };
        const next = reducePreview(prior, ok("NEW"));
        expect(next).toEqual({ pdfBase64: "NEW", error: null });
    });

    it("retains the last-good PDF and shows the captured log on failure (Req 3.5)", () => {
        const prior = { pdfBase64: "GOOD", error: null };
        const next = reducePreview(prior, failed("! Undefined control sequence."));
        expect(next.pdfBase64).toBe("GOOD");
        expect(next.error).toBe("! Undefined control sequence.");
    });

    it("retains null (no preview yet) on an initial failure", () => {
        const next = reducePreview(INITIAL_PREVIEW_STATE, failed("missing engine"));
        expect(next.pdfBase64).toBeNull();
        expect(next.error).toBe("missing engine");
    });

    it("falls back to a default message when a failure carries no log", () => {
        const next = reducePreview({ pdfBase64: "GOOD", error: null }, failed());
        expect(next.pdfBase64).toBe("GOOD");
        expect(next.error).toBe("LaTeX compilation failed.");
    });

    it("treats a compiled result without PDF bytes as a failure (keeps last-good)", () => {
        const prior = { pdfBase64: "GOOD", error: null };
        const next = reducePreview(prior, { latex: "x", compiled: true, log: "no pdf" });
        expect(next.pdfBase64).toBe("GOOD");
        expect(next.error).toBe("no pdf");
    });
});

describe("reducePreviewError", () => {
    it("retains the last-good PDF and shows the error message", () => {
        const prior = { pdfBase64: "GOOD", error: null };
        const next = reducePreviewError(prior, "IPC failed");
        expect(next).toEqual({ pdfBase64: "GOOD", error: "IPC failed" });
    });

    it("uses a default message for an empty error", () => {
        const next = reducePreviewError(INITIAL_PREVIEW_STATE, "   ");
        expect(next.error).toBe("LaTeX compilation failed.");
    });
});
