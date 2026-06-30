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

        it("applies captured section headings, preserving the user's own labels", () => {
            const resume: JSONResume = {
                basics: { name: "Varun" },
                work: [{ position: "Intern", name: "Acme" }],
            };
            // The user's CV titled their work section "OTHER EXPERIENCES".
            const doc = buildImportedDocument(resume, { work: "OTHER EXPERIENCES" });

            // The work-backed default section is `experience`; its heading now
            // reflects the source instead of the built-in "EXPERIENCE" default.
            const experience = doc.sections.find((s) => s.kind === "experience");
            expect(experience?.title).toBe("OTHER EXPERIENCES");
        });

        it("maps each canonical key onto its section kind", () => {
            const doc = buildImportedDocument(
                { basics: { name: "Y" } },
                {
                    skills: "TECH STACK",
                    projects: "SELECTED WORK",
                    certificates: "LICENSES",
                    awards: "HONORS",
                    education: "ACADEMICS",
                }
            );
            const titleFor = (kind: string): string | undefined =>
                doc.sections.find((s) => s.kind === kind)?.title;
            expect(titleFor("skills")).toBe("TECH STACK");
            expect(titleFor("projects")).toBe("SELECTED WORK");
            expect(titleFor("certifications")).toBe("LICENSES");
            expect(titleFor("achievements")).toBe("HONORS");
            expect(titleFor("education")).toBe("ACADEMICS");
        });

        it("ignores unknown/empty section-title maps", () => {
            const resume: JSONResume = { basics: { name: "Z" } };
            const withEmpty = buildImportedDocument(resume, {});
            const withUnknown = buildImportedDocument(resume, { bogus: "X", work: "   " });
            const defaults = createEmptyCVDocument("Z");
            // No titles applied → sections keep their default (undefined) titles.
            expect(withEmpty.sections.map((s) => s.title)).toEqual(
                defaults.sections.map((s) => s.title)
            );
            expect(withUnknown.sections.find((s) => s.kind === "experience")?.title).toBeUndefined();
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
