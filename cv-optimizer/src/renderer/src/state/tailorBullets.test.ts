/**
 * Unit tests for applying JD-tailored bullets back into a resume.
 *
 * Feature: latex-cv-optimizer (bullet tailoring). Verifies only-approved
 * entries are applied, by kind+index, without mutating the input.
 */

import { describe, it, expect } from "vitest";

import type { JSONResume } from "../../../shared/cv-document";
import type { TailoredEntry } from "../../../shared/ipc";
import { applyTailoredEntries } from "./tailorBullets";

const baseResume = (): JSONResume => ({
    projects: [
        { name: "RetailPOS", highlights: ["Built billing system.", "Added dashboards."] },
        { name: "Scripify", highlights: ["Integrated an LLM."] },
    ],
    work: [{ position: "Intern", highlights: ["Did stuff."] }],
});

describe("applyTailoredEntries", () => {
    it("replaces the highlights of an approved project entry", () => {
        const resume = baseResume();
        const approved: TailoredEntry[] = [
            {
                kind: "project",
                index: 1,
                name: "Scripify",
                original: ["Integrated an LLM."],
                tailored: ["Drove AI-native development by integrating an LLM."],
            },
        ];
        const next = applyTailoredEntries(resume, approved);
        expect(next.projects?.[1].highlights).toEqual([
            "Drove AI-native development by integrating an LLM.",
        ]);
        // Other entries untouched.
        expect(next.projects?.[0].highlights).toEqual(["Built billing system.", "Added dashboards."]);
        expect(next.work?.[0].highlights).toEqual(["Did stuff."]);
    });

    it("applies work entries by index", () => {
        const next = applyTailoredEntries(baseResume(), [
            { kind: "work", index: 0, name: "Intern", original: ["Did stuff."], tailored: ["Shipped features."] },
        ]);
        expect(next.work?.[0].highlights).toEqual(["Shipped features."]);
    });

    it("does not mutate the input resume", () => {
        const resume = baseResume();
        const frozen = JSON.stringify(resume);
        applyTailoredEntries(resume, [
            { kind: "project", index: 0, name: "RetailPOS", original: [], tailored: ["X"] },
        ]);
        expect(JSON.stringify(resume)).toBe(frozen);
    });

    it("skips entries whose index no longer maps to a real item", () => {
        const next = applyTailoredEntries(baseResume(), [
            { kind: "project", index: 99, name: "Ghost", original: [], tailored: ["X"] },
        ]);
        expect(next.projects?.length).toBe(2);
    });

    it("returns the same resume for an empty approval list", () => {
        const resume = baseResume();
        expect(applyTailoredEntries(resume, [])).toBe(resume);
    });
});
