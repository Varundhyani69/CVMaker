/**
 * Unit tests for the pure PDF-import helpers used by the CV_Builder.
 *
 * Feature: latex-cv-optimizer. Requirements: 3.1, 6.1, 6.5.
 *
 * These example/edge-case tests pin down the pure logic the `usePdfImport` hook
 * builds on: deriving the imported document's display name from the extracted
 * resume (falling back to a default), wrapping an extracted resume into a fresh,
 * render-ready CV_Document that keeps ALL default sections, and mapping any
 * extraction reject to a clear failure message.
 */

import { describe, it, expect } from "vitest";

import { createEmptyCVDocument, type JSONResume } from "../../../shared/cv-document";
import {
    DEFAULT_IMPORTED_NAME,
    IMPORT_FAILED_MESSAGE,
    buildImportedDocument,
    describeImportError,
    resolveImportedName,
} from "./usePdfImport";

describe("usePdfImport pure helpers", () => {
    describe("resolveImportedName", () => {
        it("uses the trimmed basics.name when present", () => {
            const resume: JSONResume = { basics: { name: "  Ada Lovelace  " } };
            expect(resolveImportedName(resume)).toBe("Ada Lovelace");
        });

        it("falls back to the default when name is missing/blank/null", () => {
            expect(resolveImportedName(null)).toBe(DEFAULT_IMPORTED_NAME);
            expect(resolveImportedName(undefined)).toBe(DEFAULT_IMPORTED_NAME);
            expect(resolveImportedName({})).toBe(DEFAULT_IMPORTED_NAME);
            expect(resolveImportedName({ basics: { name: "   " } })).toBe(DEFAULT_IMPORTED_NAME);
        });
    });

    describe("buildImportedDocument", () => {
        it("wraps the extracted resume into a render-ready document keeping default sections", () => {
            const resume: JSONResume = { basics: { name: "Grace Hopper" } };
            const doc = buildImportedDocument(resume);

            // The imported resume is carried verbatim.
            expect(doc.resume).toBe(resume);
            // The library name comes from the resume.
            expect(doc.meta.name).toBe("Grace Hopper");
            // ALL default sections are present so the builder/preview render fully.
            const defaults = createEmptyCVDocument("Grace Hopper");
            expect(doc.sections.map((s) => s.kind)).toEqual(defaults.sections.map((s) => s.kind));
            expect(doc.sections.length).toBeGreaterThan(0);
        });

        it("names the document with the default when the resume has no name", () => {
            const doc = buildImportedDocument({});
            expect(doc.meta.name).toBe(DEFAULT_IMPORTED_NAME);
        });

        it("produces a fresh meta id/timestamp on each call", () => {
            const a = buildImportedDocument({ basics: { name: "X" } });
            const b = buildImportedDocument({ basics: { name: "X" } });
            expect(a.meta.id).not.toBe(b.meta.id);
        });
    });

    describe("describeImportError", () => {
        it("maps any failure to the clear import-failed message", () => {
            expect(describeImportError(new Error("409 extraction_failed"))).toBe(
                IMPORT_FAILED_MESSAGE
            );
            expect(describeImportError("boom")).toBe(IMPORT_FAILED_MESSAGE);
            expect(describeImportError(undefined)).toBe(IMPORT_FAILED_MESSAGE);
        });
    });
});
