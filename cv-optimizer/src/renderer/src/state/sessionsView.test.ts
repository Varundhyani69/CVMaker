/**
 * Unit tests for the Sessions list view-model (Feature 4).
 *
 * Feature: latex-cv-optimizer. Requirements: 2.x.
 *
 * Pins newest-first ordering, current-document marking, untitled fallback, and
 * timestamp formatting.
 */

import { describe, it, expect } from "vitest";

import type { LibraryEntry } from "../../../shared/ipc";
import { formatUpdatedAt, toSessionListItems } from "./sessionsView";

const entry = (over: Partial<LibraryEntry>): LibraryEntry => ({
    id: "id",
    name: "Name",
    path: "/p",
    ...over,
});

describe("toSessionListItems", () => {
    it("sorts newest-first by updatedAt", () => {
        const items = toSessionListItems(
            [
                entry({ id: "old", updatedAt: "2024-01-01T00:00:00.000Z" }),
                entry({ id: "new", updatedAt: "2025-01-01T00:00:00.000Z" }),
                entry({ id: "mid", updatedAt: "2024-06-01T00:00:00.000Z" }),
            ],
            null
        );
        expect(items.map((i) => i.id)).toEqual(["new", "mid", "old"]);
    });

    it("places entries without a timestamp last, ties broken by name", () => {
        const items = toSessionListItems(
            [
                entry({ id: "b", name: "Beta" }),
                entry({ id: "a", name: "Alpha" }),
                entry({ id: "dated", updatedAt: "2025-01-01T00:00:00.000Z" }),
            ],
            null
        );
        expect(items.map((i) => i.id)).toEqual(["dated", "a", "b"]);
    });

    it("marks the current document", () => {
        const items = toSessionListItems([entry({ id: "x" }), entry({ id: "y" })], "y");
        expect(items.find((i) => i.id === "y")?.isCurrent).toBe(true);
        expect(items.find((i) => i.id === "x")?.isCurrent).toBe(false);
    });

    it("falls back to (untitled) for blank names and does not mutate input", () => {
        const input = [entry({ id: "x", name: "   " })];
        const items = toSessionListItems(input, null);
        expect(items[0].name).toBe("(untitled)");
        expect(input).toHaveLength(1);
    });
});

describe("formatUpdatedAt", () => {
    it("returns a dash when missing", () => {
        expect(formatUpdatedAt(undefined)).toBe("—");
    });

    it("returns the raw value when unparseable", () => {
        expect(formatUpdatedAt("not-a-date")).toBe("not-a-date");
    });

    it("formats a valid ISO timestamp to a non-empty string", () => {
        expect(formatUpdatedAt("2025-01-01T00:00:00.000Z").length).toBeGreaterThan(0);
    });
});
