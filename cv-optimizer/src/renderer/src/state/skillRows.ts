/**
 * Pure view-model for the flexible Skills editor (Feature 1).
 *
 * Feature: latex-cv-optimizer. Requirements: 4.2 (Skills section).
 *
 * The Skills section's FORMAT is rigid (one labelled row → one comma-separated
 * line in the template), but its ROWS are fully dynamic: the user may add a row
 * with any label, rename a row, remove a row, reorder rows, and edit each row's
 * comma-separated values. This module captures that as a small, dependency-free,
 * PURE reducer over an ordered list of {@link SkillRow}s plus loss-less
 * conversion to/from the persisted `JSONResume.skills` (`Skill[]`).
 *
 * The persisted shape is `Skill[]` where `name` is the (arbitrary) row label and
 * `keywords` is the split values list — exactly what `template.ts` → `renderSkills`
 * reads. Unlike {@link buildSkillsSection}, the conversion here is positional and
 * KEEPS blank/duplicate labels so a row stays editable while the user is mid-typing
 * a label; the LaTeX_Renderer filters blank rows/values at render time.
 *
 * `defaultRows()` seeds a brand-new (skill-less) document from
 * {@link DEFAULT_SKILL_CATEGORIES} rather than the legacy fixed eight.
 *
 * @module renderer/state/skillRows
 */

import {
    DEFAULT_SKILL_CATEGORIES,
    type Skill,
} from "../../../shared/cv-document";

/** One editable Skills row: an arbitrary label and its ordered values. */
export interface SkillRow {
    /** The row label (maps to `Skill.name`); may be blank while being typed. */
    label: string;
    /** The row's individual skill values (maps to `Skill.keywords`). */
    values: string[];
}

/**
 * Convert the persisted `Skill[]` into editable rows, positionally (one row per
 * skill, original order preserved). A missing `name` becomes a blank label and a
 * missing `keywords` becomes an empty list. Never aliases the input arrays.
 */
export function toRows(skills: readonly Skill[] | null | undefined): SkillRow[] {
    if (!skills) {
        return [];
    }
    return skills.map((skill) => ({
        label: skill?.name ?? "",
        values: skill?.keywords ? [...skill.keywords] : [],
    }));
}

/**
 * Convert editable rows back into the persisted `Skill[]`, positionally. Blank
 * labels and empty value lists are KEPT (so an in-progress row round-trips); the
 * renderer drops blank rows/values. Never aliases the input arrays.
 */
export function toSkills(rows: readonly SkillRow[]): Skill[] {
    return rows.map((row) => ({ name: row.label, keywords: [...row.values] }));
}

/** The default rows for a new document: {@link DEFAULT_SKILL_CATEGORIES}, empty. */
export function defaultRows(): SkillRow[] {
    return DEFAULT_SKILL_CATEGORIES.map((label) => ({ label, values: [] }));
}

/** Append a new row with the given label (default blank) and no values. */
export function addRow(rows: readonly SkillRow[], label = ""): SkillRow[] {
    return [...rows, { label, values: [] }];
}

/** Remove the row at `index` (out-of-range index returns a copy unchanged). */
export function removeRow(rows: readonly SkillRow[], index: number): SkillRow[] {
    return rows.filter((_, i) => i !== index);
}

/** Rename the row at `index` (out-of-range index returns a copy unchanged). */
export function renameRow(rows: readonly SkillRow[], index: number, label: string): SkillRow[] {
    return rows.map((row, i) => (i === index ? { ...row, label } : row));
}

/** Replace the values of the row at `index`. */
export function setValues(
    rows: readonly SkillRow[],
    index: number,
    values: string[]
): SkillRow[] {
    return rows.map((row, i) => (i === index ? { ...row, values: [...values] } : row));
}

/**
 * Move the row at `index` to `targetIndex` (both clamped to the list bounds).
 * Returns a copy; an out-of-range source index returns a copy unchanged.
 */
export function moveRow(rows: readonly SkillRow[], index: number, targetIndex: number): SkillRow[] {
    if (index < 0 || index >= rows.length) {
        return [...rows];
    }
    const next = [...rows];
    const to = Math.max(0, Math.min(targetIndex, next.length - 1));
    const [moved] = next.splice(index, 1);
    next.splice(to, 0, moved);
    return next;
}
