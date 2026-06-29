/**
 * Unit tests for the add-section palette view-model (Feature 2).
 *
 * Feature: latex-cv-optimizer. Requirements: 5.1.
 *
 * Confirms presets are always offered, absent built-ins are re-addable while
 * present ones are hidden, and each option builds a fresh, visible section.
 */

import { describe, it, expect } from "vitest";

import {
    SECTION_PRESETS,
    defaultSections,
    type CVSection,
} from "../../../shared/cv-document";
import { addableSectionOptions } from "./addableSections";

describe("addableSectionOptions", () => {
    it("always offers every addable preset", () => {
        const options = addableSectionOptions(defaultSections());
        for (const preset of SECTION_PRESETS) {
            expect(options.some((o) => o.id === `preset:${preset.id}` && o.group === "preset")).toBe(
                true
            );
        }
    });

    it("hides built-ins that are already present", () => {
        // defaultSections() includes projects, certifications, achievements, education.
        const options = addableSectionOptions(defaultSections());
        const builtinIds = options.filter((o) => o.group === "builtin").map((o) => o.id);
        expect(builtinIds).not.toContain("builtin:projects");
        expect(builtinIds).not.toContain("builtin:education");
    });

    it("offers a removed built-in for re-adding", () => {
        const sections = defaultSections().filter((s) => s.kind !== "projects");
        const options = addableSectionOptions(sections);
        const projects = options.find((o) => o.id === "builtin:projects");
        expect(projects).toBeDefined();
        expect(projects?.group).toBe("builtin");
        const built = projects?.build();
        expect(built?.kind).toBe("projects");
        expect(built?.visible).toBe(true);
    });

    it("builds fresh sections with unique ids on each call", () => {
        const custom = addableSectionOptions([]).find((o) => o.id === "preset:custom");
        expect(custom).toBeDefined();
        const a = custom?.build();
        const b = custom?.build();
        expect(a?.id).not.toBe(b?.id);
        expect(a?.kind).toBe("custom");
    });

    it("never offers header as a re-addable built-in", () => {
        const sections: CVSection[] = []; // nothing present
        const options = addableSectionOptions(sections);
        expect(options.some((o) => o.id === "builtin:header")).toBe(false);
    });
});
