/**
 * Unit tests for the custom-section entry-list reducer (Feature 3).
 *
 * Feature: latex-cv-optimizer. Requirements: 5.1, 5.4.
 *
 * Exercises entry add/remove/update/reorder and per-entry bullet operations,
 * including string→entry promotion and input immutability.
 */

import { describe, it, expect } from "vitest";

import type { SectionEntry } from "../../../shared/cv-document";
import {
    addBullet,
    addEntry,
    emptyEntry,
    moveBullet,
    moveEntry,
    removeBullet,
    removeEntry,
    updateBullet,
    updateEntry,
    type SectionItem,
} from "./sectionItems";

describe("entry operations", () => {
    it("addEntry appends a fresh empty entry without mutating the input", () => {
        const items: SectionItem[] = [];
        const next = addEntry(items);
        expect(next).toEqual([emptyEntry()]);
        expect(items).toHaveLength(0);
    });

    it("removeEntry drops exactly the indexed item", () => {
        const items: SectionItem[] = [{ heading: "A" }, { heading: "B" }];
        expect(removeEntry(items, 0)).toEqual([{ heading: "B" }]);
    });

    it("updateEntry patches the indexed entry", () => {
        const items: SectionItem[] = [{ heading: "A" }];
        expect(updateEntry(items, 0, { date: "2024" })).toEqual([{ heading: "A", date: "2024" }]);
        expect(items[0]).toEqual({ heading: "A" }); // untouched
    });

    it("updateEntry promotes a plain string item to a structured entry", () => {
        const items: SectionItem[] = ["legacy bullet"];
        expect(updateEntry(items, 0, { subheading: "Org" })).toEqual([
            { heading: "legacy bullet", subheading: "Org" },
        ]);
    });

    it("moveEntry relocates and clamps; out-of-range source is a no-op copy", () => {
        const items: SectionItem[] = [{ heading: "A" }, { heading: "B" }, { heading: "C" }];
        expect(moveEntry(items, 2, 0)).toEqual([{ heading: "C" }, { heading: "A" }, { heading: "B" }]);
        expect(moveEntry(items, 0, 99)).toEqual([{ heading: "B" }, { heading: "C" }, { heading: "A" }]);
        expect(moveEntry(items, 7, 0)).toEqual(items);
    });
});

describe("bullet operations", () => {
    const base: SectionItem[] = [{ heading: "Role", bullets: ["one", "two"] }];

    it("addBullet appends a blank bullet to the indexed entry", () => {
        expect((addBullet(base, 0)[0] as SectionEntry).bullets).toEqual(["one", "two", ""]);
    });

    it("updateBullet edits only the targeted bullet", () => {
        expect((updateBullet(base, 0, 1, "TWO")[0] as SectionEntry).bullets).toEqual(["one", "TWO"]);
        expect((base[0] as SectionEntry).bullets).toEqual(["one", "two"]);
    });

    it("removeBullet drops the targeted bullet", () => {
        expect((removeBullet(base, 0, 0)[0] as SectionEntry).bullets).toEqual(["two"]);
    });

    it("moveBullet reorders bullets within the entry", () => {
        expect((moveBullet(base, 0, 1, 0)[0] as SectionEntry).bullets).toEqual(["two", "one"]);
        expect(moveBullet(base, 0, 9, 0)).toEqual(base); // out-of-range bullet is a no-op
    });

    it("treats a plain string entry as having no bullets", () => {
        const items: SectionItem[] = ["plain"];
        expect((addBullet(items, 0)[0] as SectionEntry).bullets).toEqual([""]);
    });
});
