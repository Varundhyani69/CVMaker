/**
 * Structural helpers for array-backed CV sections (Task 10.4).
 *
 * Feature: latex-cv-optimizer. Requirements: 4.3–4.7.
 *
 * Section editors edit two kinds of things:
 *   1. Scalar fields — applied path-precisely with the controller's `editField`
 *      so only the edited field changes (Req 3.2). The section calls `editField`
 *      directly (e.g. `editField(["resume", "projects", 0, "name"], value)`).
 *   2. Structural array changes — adding/removing an entry, or adding/removing a
 *      bullet inside an entry — which reshape an array and so go through
 *      `updateResume`. Those operations live here as small, typed, PURE-update
 *      helpers shared by every array section (Projects, Certifications,
 *      Achievements, Other Experiences, Education).
 *
 * @module renderer/components/sections/arrayHelpers
 */

import type { JSONResume } from "../../../../shared/cv-document";
import type { CVDocumentController } from "../../state/useCVDocument";

/**
 * The keys of {@link JSONResume} whose values are arrays of entries (every
 * section except `basics`). Used to keep the structural helpers type-safe.
 */
export type ArrayResumeKey = {
    [K in keyof JSONResume]-?: NonNullable<JSONResume[K]> extends readonly unknown[] ? K : never;
}[keyof JSONResume];

/** An entry that may carry a `highlights` bullet list (Project / Work / …). */
interface WithHighlights {
    highlights?: string[] | null;
}

/** Read an array-typed resume section as a concrete array (never null). */
function readArray<T>(resume: JSONResume, key: ArrayResumeKey): T[] {
    return ((resume[key] as T[] | null | undefined) ?? []).slice();
}

/**
 * Convert an emptied optional string field to `null`, otherwise pass it through.
 * Keeps the persisted JSON clean (unset optionals are `null`, matching the
 * Python side) and consistent with the Header fields in the FormPane.
 */
export function orNull(value: string): string | null {
    return value === "" ? null : value;
}

/**
 * Append a new entry to the `key` array of the resume (e.g. a blank project).
 * Other sections are untouched. Goes through `updateResume` (structural change).
 */
export function appendEntry<T>(
    controller: CVDocumentController,
    key: ArrayResumeKey,
    entry: T
): void {
    controller.updateResume((resume) => {
        const next = readArray<T>(resume, key);
        next.push(entry);
        return { ...resume, [key]: next } as JSONResume;
    });
}

/** Remove the entry at `index` from the `key` array of the resume. */
export function removeEntry(
    controller: CVDocumentController,
    key: ArrayResumeKey,
    index: number
): void {
    controller.updateResume((resume) => {
        const next = readArray<unknown>(resume, key).filter((_, i) => i !== index);
        return { ...resume, [key]: next } as JSONResume;
    });
}

/** Append a blank bullet to entry `index`'s `highlights` list. */
export function appendHighlight(
    controller: CVDocumentController,
    key: ArrayResumeKey,
    index: number
): void {
    controller.updateResume((resume) => {
        const next = readArray<WithHighlights>(resume, key);
        const entry = { ...(next[index] ?? {}) };
        entry.highlights = [...(entry.highlights ?? []), ""];
        next[index] = entry;
        return { ...resume, [key]: next } as JSONResume;
    });
}

/** Remove bullet `bulletIndex` from entry `index`'s `highlights` list. */
export function removeHighlight(
    controller: CVDocumentController,
    key: ArrayResumeKey,
    index: number,
    bulletIndex: number
): void {
    controller.updateResume((resume) => {
        const next = readArray<WithHighlights>(resume, key);
        const entry = { ...(next[index] ?? {}) };
        entry.highlights = (entry.highlights ?? []).filter((_, i) => i !== bulletIndex);
        next[index] = entry;
        return { ...resume, [key]: next } as JSONResume;
    });
}
