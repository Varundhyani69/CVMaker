/**
 * Unit tests for the flexible Skills editor view-model (Feature 1).
 *
 * Feature: latex-cv-optimizer. Requirements: 4.2.
 *
 * Pins down the pure row reducer and the positional `Skill[]` round-trip,
 * including the dynamic behaviours the editor relies on: blank/duplicate labels
 * survive conversion (so a row stays editable mid-type), and add/remove/rename/
 * reorder never mutate their inputs.
 */

import { describe, it, expect } from "vitest";

import { DEFAULT_SKILL_CATEGORIES } from "../../../shared/cv-document";
import {
    addRow,
    defaultRows,
    moveRow,
    removeRow,
    renameRow,
    setValues,
    toRows,
    toSkills,
    type SkillRow,
} from "./skillRows";

describe("toRows / toSkills round-trip", () => {
    it("round-trips arbitrary rows positionally, keeping blanks and duplicates", () => {
        const rows: SkillRow[] = [
            { label: "Languages", values: ["Python", "TypeScript"] },
            { label: "", values: [] }, // mid-typing a new row
            { label: "Languages", values: ["C++"] }, // duplicate label kept
        ];
        expect(toRows(toSkills(rows))).toEqual(rows);
    });

    it("treats null/undefined skills as no rows", () => {
        expect(toRows(null)).toEqual([]);
        expect(toRows(undefined)).toEqual([]);
    });

    it("defaults missing name/keywords to blank label and empty values", () => {
        expect(toRows([{ name: null, keywords: null }, {}])).toEqual([
            { label: "", values: [] },
            { label: "", values: [] },
        ]);
    });

    it("does not alias the input keyword arrays", () => {
        const keywords = ["Python"];
        const rows = toRows([{ name: "Languages", keywords }]);
        rows[0].values.push("Mutated");
        expect(keywords).toEqual(["Python"]);
    });
});

describe("defaultRows", () => {
    it("seeds from DEFAULT_SKILL_CATEGORIES with empty values (not the fixed 8)", () => {
        expect(defaultRows()).toEqual(
            DEFAULT_SKILL_CATEGORIES.map((label) => ({ label, values: [] }))
        );
    });
});

describe("row operations are pure", () => {
    const base: SkillRow[] = [
        { label: "Languages", values: ["Python"] },
        { label: "Frontend", values: ["React"] },
    ];

    it("addRow appends a new blank-valued row with the given label", () => {
        const next = addRow(base, "Backend");
        expect(next).toHaveLength(3);
        expect(next[2]).toEqual({ label: "Backend", values: [] });
        expect(base).toHaveLength(2); // input untouched
    });

    it("addRow defaults to a blank label", () => {
        expect(addRow([])[0]).toEqual({ label: "", values: [] });
    });

    it("removeRow drops exactly the indexed row", () => {
        expect(removeRow(base, 0)).toEqual([{ label: "Frontend", values: ["React"] }]);
        expect(base).toHaveLength(2);
    });

    it("renameRow changes only the indexed label", () => {
        const next = renameRow(base, 1, "UI");
        expect(next[1].label).toBe("UI");
        expect(next[0]).toBe(base[0]); // untouched rows keep identity
    });

    it("setValues replaces only the indexed values", () => {
        const next = setValues(base, 0, ["Go", "Rust"]);
        expect(next[0]).toEqual({ label: "Languages", values: ["Go", "Rust"] });
        expect(base[0].values).toEqual(["Python"]);
    });

    it("moveRow relocates and clamps the target index", () => {
        expect(moveRow(base, 0, 1).map((r) => r.label)).toEqual(["Frontend", "Languages"]);
        expect(moveRow(base, 1, 99).map((r) => r.label)).toEqual(["Languages", "Frontend"]);
        expect(moveRow(base, 5, 0)).toEqual(base); // out-of-range source is a no-op copy
    });
});
