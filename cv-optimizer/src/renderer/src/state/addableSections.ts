/**
 * Pure view-model for the "Add section" palette (Feature 2).
 *
 * Feature: latex-cv-optimizer. Requirements: 5.1 (add a section).
 *
 * The CV_Builder's add-section control offers two groups of options:
 *   1. The addable {@link SECTION_PRESETS} (Experience, Training, Extra-Curricular,
 *      Other Experience, Custom) — always available, since these are additive and
 *      may legitimately appear more than once.
 *   2. The built-in template sections NOT currently present in the document
 *      (e.g. re-add Projects after removing it) — offered only while absent so we
 *      never produce duplicate singleton built-ins.
 *
 * Each option exposes a `build()` factory yielding a fresh {@link CVSection}
 * (new id, `visible: true`, `order: 0`); the controller renumbers `order` on
 * insertion via the pure `addSection`. This module is dependency-free and pure
 * so the menu's contents are unit-testable without React.
 *
 * @module renderer/state/addableSections
 */

import {
    SECTION_PRESETS,
    type CVSection,
    type SectionKind,
} from "../../../shared/cv-document";

/** A selectable entry in the add-section palette. */
export interface AddSectionOption {
    /** Stable option id (menu keying). */
    id: string;
    /** Human-readable menu label. */
    label: string;
    /** `"preset"` (always available) or `"builtin"` (re-add a removed built-in). */
    group: "preset" | "builtin";
    /** Build a fresh section instance (new id, visible, order 0). */
    build(): CVSection;
}

/**
 * Dependency-free RFC-4122-style v4 id. The renderer never imports `crypto`/DOM
 * lib typings into the shared scope, so we mint ids the same way the shared
 * model does. Ids only need to be unique within one document.
 */
function makeId(): string {
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        const v = c === "x" ? r : (r & 0x3) | 0x8;
        return v.toString(16);
    });
}

/**
 * The re-addable built-in template sections and their menu labels. `experience`
 * is intentionally omitted here because it is already covered by a preset; the
 * `header` block is a singleton the document always keeps, so it is excluded too.
 */
const BUILTIN_ADDABLE: ReadonlyArray<{ kind: SectionKind; label: string; title?: string }> = [
    { kind: "skills", label: "Skills" },
    { kind: "projects", label: "Projects" },
    { kind: "certifications", label: "Certifications" },
    { kind: "achievements", label: "Achievements" },
    { kind: "other", label: "Other Experiences" },
    { kind: "education", label: "Education" },
];

/** Build a fresh built-in section of `kind` (order renumbered on insert). */
function buildBuiltin(kind: SectionKind, title?: string): CVSection {
    return { id: makeId(), kind, order: 0, visible: true, title };
}

/**
 * Compute the add-section palette for the current `sections` (Req 5.1).
 *
 * Returns every {@link SECTION_PRESETS} entry (group `"preset"`) followed by the
 * built-in sections not already present in the document (group `"builtin"`).
 * Pure: reads `sections` only to detect which built-in kinds exist; each
 * `build()` mints a fresh section.
 */
export function addableSectionOptions(sections: readonly CVSection[]): AddSectionOption[] {
    const presentKinds = new Set(sections.map((section) => section.kind));

    const presetOptions: AddSectionOption[] = SECTION_PRESETS.map((preset) => ({
        id: `preset:${preset.id}`,
        label: preset.label,
        group: "preset",
        build: () => preset.build(),
    }));

    const builtinOptions: AddSectionOption[] = BUILTIN_ADDABLE.filter(
        (entry) => !presentKinds.has(entry.kind)
    ).map((entry) => ({
        id: `builtin:${entry.kind}`,
        label: entry.label,
        group: "builtin",
        build: () => buildBuiltin(entry.kind, entry.title),
    }));

    return [...presetOptions, ...builtinOptions];
}
