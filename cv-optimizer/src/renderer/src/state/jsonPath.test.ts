/**
 * Unit tests for the pure JSON-path field editor (Task 10.2).
 *
 * Feature: latex-cv-optimizer. Requirements: 3.2.
 *
 * These example/edge-case tests pin down the behavior the CV_Builder relies on:
 * an edit changes ONLY the value at the given path, leaves all other fields
 * unchanged, preserves the identity of untouched branches (structural sharing),
 * and never mutates its input. The universal version of "only the edited path
 * changes" is covered by Property 4 (task 10.3).
 */

import { describe, it, expect } from "vitest";
import { setAtPath, getAtPath, parsePath } from "./jsonPath";

describe("parsePath", () => {
    it("returns array paths segment-for-segment, coercing numeric strings", () => {
        expect(parsePath(["resume", "projects", 0, "name"])).toEqual([
            "resume",
            "projects",
            0,
            "name",
        ]);
        expect(parsePath(["resume", "projects", "0", "name"])).toEqual([
            "resume",
            "projects",
            0,
            "name",
        ]);
    });

    it("parses dotted string paths", () => {
        expect(parsePath("resume.basics.email")).toEqual(["resume", "basics", "email"]);
    });

    it("parses bracket and dotted index notation equivalently", () => {
        expect(parsePath("resume.projects[0].name")).toEqual(["resume", "projects", 0, "name"]);
        expect(parsePath("resume.projects.0.name")).toEqual(["resume", "projects", 0, "name"]);
    });

    it("returns an empty path for the empty string", () => {
        expect(parsePath("")).toEqual([]);
    });
});

describe("getAtPath", () => {
    const doc = { resume: { basics: { name: "Jane", email: "j@x.io" }, projects: [{ name: "P1" }] } };

    it("reads nested object and array values", () => {
        expect(getAtPath(doc, "resume.basics.email")).toBe("j@x.io");
        expect(getAtPath(doc, ["resume", "projects", 0, "name"])).toBe("P1");
    });

    it("returns undefined for missing paths", () => {
        expect(getAtPath(doc, "resume.basics.phone")).toBeUndefined();
        expect(getAtPath(doc, ["resume", "projects", 5, "name"])).toBeUndefined();
    });
});

describe("setAtPath", () => {
    it("sets a nested value and returns it at exactly that path", () => {
        const doc = { resume: { basics: { name: "Jane", email: "old@x.io" } } };
        const next = setAtPath(doc, "resume.basics.email", "new@x.io");
        expect(getAtPath(next, "resume.basics.email")).toBe("new@x.io");
    });

    it("leaves all other fields unchanged", () => {
        const doc = {
            resume: { basics: { name: "Jane", email: "old@x.io", phone: "123" } },
            meta: { id: "abc" },
        };
        const next = setAtPath(doc, "resume.basics.email", "new@x.io");
        expect(getAtPath(next, "resume.basics.name")).toBe("Jane");
        expect(getAtPath(next, "resume.basics.phone")).toBe("123");
        expect(getAtPath(next, "meta.id")).toBe("abc");
    });

    it("does not mutate the input document", () => {
        const doc = { resume: { basics: { name: "Jane", email: "old@x.io" } } };
        const snapshot = JSON.parse(JSON.stringify(doc));
        setAtPath(doc, "resume.basics.email", "new@x.io");
        expect(doc).toEqual(snapshot);
    });

    it("preserves the identity of untouched branches (structural sharing)", () => {
        const doc = {
            resume: { basics: { name: "Jane" } },
            sections: [{ id: "header", order: 0 }],
            meta: { id: "abc" },
        };
        const next = setAtPath(doc, "resume.basics.name", "John");
        // Cloned along the edited path:
        expect(next).not.toBe(doc);
        expect(next.resume).not.toBe(doc.resume);
        expect(next.resume.basics).not.toBe(doc.resume.basics);
        // Untouched branches keep their original references:
        expect(next.sections).toBe(doc.sections);
        expect(next.meta).toBe(doc.meta);
    });

    it("edits an array element by index, leaving siblings unchanged", () => {
        const doc = { resume: { projects: [{ name: "P1" }, { name: "P2" }] } };
        const next = setAtPath(doc, ["resume", "projects", 1, "name"], "Renamed");
        expect(getAtPath(next, ["resume", "projects", 1, "name"])).toBe("Renamed");
        expect(getAtPath(next, ["resume", "projects", 0, "name"])).toBe("P1");
        // Untouched array element keeps its identity.
        expect(next.resume.projects[0]).toBe(doc.resume.projects[0]);
        expect(Array.isArray(next.resume.projects)).toBe(true);
    });

    it("creates missing intermediate containers (object vs array by segment type)", () => {
        const doc: { resume: Record<string, unknown> } = { resume: {} };
        const withEmail = setAtPath(doc, "resume.basics.email", "j@x.io");
        expect(getAtPath(withEmail, "resume.basics.email")).toBe("j@x.io");

        const withProject = setAtPath(doc, ["resume", "projects", 0, "name"], "P1");
        expect(getAtPath(withProject, ["resume", "projects", 0, "name"])).toBe("P1");
        expect(Array.isArray(getAtPath(withProject, "resume.projects"))).toBe(true);
    });

    it("supports null as a cleared value", () => {
        const doc = { resume: { basics: { name: "Jane", email: "j@x.io" } } };
        const next = setAtPath(doc, "resume.basics.email", null);
        expect(getAtPath(next, "resume.basics.email")).toBeNull();
        expect(getAtPath(next, "resume.basics.name")).toBe("Jane");
    });

    it("replaces the whole root when given an empty path", () => {
        const doc = { a: 1 };
        expect(setAtPath(doc, "", { b: 2 })).toEqual({ b: 2 });
    });
});
