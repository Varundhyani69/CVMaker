/**
 * Authoritative in-memory CV_Document state hook (Task 10.1).
 *
 * Feature: latex-cv-optimizer. Requirements: 3.1.
 *
 * The CV_Builder is the single owner of the live, in-memory {@link CVDocument}.
 * This hook holds that authoritative state and exposes a minimal, extensible
 * update surface that later CV_Builder tasks build upon:
 *
 *   - 10.2 (field editing by JSON path) adds {@link CVDocumentController.editField},
 *          a path-based updater built on top of {@link CVDocumentController.update}.
 *   - 10.4 (section editors) will use {@link CVDocumentController.updateResume}.
 *   - 10.6 (add/remove/reorder) will use {@link CVDocumentController.setSections}.
 *   - 10.9 (live preview) will read {@link CVDocumentController.document} to drive
 *          the debounced `render` IPC call.
 *
 * Every updater produces a NEW document object (immutable update) so React and
 * downstream effects can rely on referential change detection, and refreshes
 * `meta.updatedAt` so the library reflects the latest edit time.
 *
 * @module renderer/state/useCVDocument
 */

import { useCallback, useMemo, useState } from "react";

import {
    addSection as addSectionPure,
    createEmptyCVDocument,
    moveSection as moveSectionPure,
    removeSection as removeSectionPure,
    reorderSections as reorderSectionsPure,
    type CVDocument,
    type CVSection,
    type JSONResume,
} from "../../../shared/cv-document";
import { setAtPath, type PathInput } from "./jsonPath";

/** A function that derives the next value from the previous one (or a plain value). */
type Updater<T> = T | ((previous: T) => T);

/** Resolve an {@link Updater} against the previous value. */
function resolve<T>(updater: Updater<T>, previous: T): T {
    return typeof updater === "function" ? (updater as (p: T) => T)(previous) : updater;
}

/**
 * The controller returned by {@link useCVDocument}: the authoritative document
 * plus immutable update helpers. Kept intentionally small; richer editing
 * (path-based edits, section editors, reordering) layers on top in later tasks.
 */
export interface CVDocumentController {
    /** The authoritative, live in-memory CV_Document. */
    document: CVDocument;
    /**
     * Replace the whole document (e.g. when loading a saved CV from the
     * CV_Library). Bumps `meta.updatedAt` unless the caller opts out by passing
     * a document that already carries the desired timestamp via {@link load}.
     */
    setDocument: (next: Updater<CVDocument>) => void;
    /**
     * Load a document verbatim (no timestamp bump) — used when opening a saved
     * CV so its persisted `meta` is preserved exactly.
     */
    load: (next: CVDocument) => void;
    /** Update the `resume` payload immutably, refreshing `meta.updatedAt`. */
    updateResume: (next: Updater<JSONResume>) => void;
    /** Replace the ordered `sections` render plan immutably. */
    setSections: (next: Updater<CVSection[]>) => void;
    /**
     * Patch a single section (by id) immutably — used by the custom entry-list
     * editor to update a section's `title` and `items` without touching others.
     * A no-op if no section has the given id.
     */
    updateSection: (id: string, updater: (section: CVSection) => CVSection) => void;
    /**
     * Add a section to the ordered render plan (Req 5.1). Appends the section
     * last and keeps `order` contiguous/unique. Built on the pure `addSection`.
     */
    addSection: (section: CVSection) => void;
    /**
     * Remove the section with the given `id` from the render plan (Req 5.2),
     * keeping `order` contiguous/unique. Built on the pure `removeSection`.
     */
    removeSection: (id: string) => void;
    /**
     * Reorder the sections to match the supplied id permutation (Req 5.3). The
     * renderer then emits sections in this order (Req 5.4). Built on the pure
     * `reorderSections`.
     */
    reorderSections: (orderedIds: readonly string[]) => void;
    /**
     * Move the section with `id` to `targetIndex` in the ordered render plan
     * (Req 5.3) — backs the "move up"/"move down" controls. Built on the pure
     * `moveSection`.
     */
    moveSection: (id: string, targetIndex: number) => void;
    /**
     * Edit a single field by JSON path (e.g. `resume.basics.email` or the array
     * form `["resume", "projects", 0, "name"]`), changing ONLY the value at that
     * exact path and leaving all other fields unchanged (Req 3.2). Refreshes
     * `meta.updatedAt`. This is the generalized field-editing entry point the
     * section editors (10.4) build on; it delegates to the pure {@link setAtPath}.
     */
    editField: (path: PathInput, value: unknown) => void;
    /** Low-level immutable update of the whole document, refreshing `updatedAt`. */
    update: (next: Updater<CVDocument>) => void;
}

/**
 * Create and own the authoritative in-memory CV_Document for the CV_Builder.
 *
 * @param initial - Optional starting document; defaults to a fresh, empty,
 *                  render-ready CV_Document (`createEmptyCVDocument`).
 */
export function useCVDocument(initial?: CVDocument): CVDocumentController {
    const [document, setDocumentState] = useState<CVDocument>(
        () => initial ?? createEmptyCVDocument("Untitled CV")
    );

    /** Immutable update that always refreshes the edit timestamp. */
    const update = useCallback((next: Updater<CVDocument>) => {
        setDocumentState((previous) => {
            const resolved = resolve(next, previous);
            return {
                ...resolved,
                meta: { ...resolved.meta, updatedAt: new Date().toISOString() },
            };
        });
    }, []);

    const updateResume = useCallback(
        (next: Updater<JSONResume>) => {
            update((previous) => ({
                ...previous,
                resume: resolve(next, previous.resume),
            }));
        },
        [update]
    );

    const setSections = useCallback(
        (next: Updater<CVSection[]>) => {
            update((previous) => ({
                ...previous,
                sections: resolve(next, previous.sections),
            }));
        },
        [update]
    );

    const load = useCallback((next: CVDocument) => {
        setDocumentState(next);
    }, []);

    /**
     * Patch a single section by id (Req 5.1). Maps over the sections array,
     * replacing the matching section with `updater(section)` and leaving the rest
     * untouched; commits through {@link setSections} (which refreshes `updatedAt`).
     */
    const updateSection = useCallback(
        (id: string, updater: (section: CVSection) => CVSection) => {
            setSections((previous) =>
                previous.map((section) => (section.id === id ? updater(section) : section))
            );
        },
        [setSections]
    );

    /**
     * Apply a path-based field edit immutably (Req 3.2). Delegates to the pure
     * {@link setAtPath} so only the value at `path` changes; everything else
     * (including untouched branches' identities) is preserved. `update` refreshes
     * `meta.updatedAt`.
     */
    const editField = useCallback(
        (path: PathInput, value: unknown) => {
            update((previous) => setAtPath(previous, path, value));
        },
        [update]
    );

    /**
     * Add a section to the render plan (Req 5.1). Delegates to the pure
     * {@link addSectionPure}, which appends the section last and keeps `order`
     * contiguous/unique, then commits the result through {@link setSections}.
     */
    const addSection = useCallback(
        (section: CVSection) => {
            setSections((previous) => addSectionPure(previous, section));
        },
        [setSections]
    );

    /**
     * Remove the section with the given `id` from the render plan (Req 5.2).
     * Delegates to the pure {@link removeSectionPure}, which keeps the remaining
     * sections' `order` contiguous/unique.
     */
    const removeSection = useCallback(
        (id: string) => {
            setSections((previous) => removeSectionPure(previous, id));
        },
        [setSections]
    );

    /**
     * Reorder the sections to match the supplied id permutation (Req 5.3) so the
     * LaTeX_Renderer emits them in the new order (Req 5.4). Delegates to the pure
     * {@link reorderSectionsPure}.
     */
    const reorderSections = useCallback(
        (orderedIds: readonly string[]) => {
            setSections((previous) => reorderSectionsPure(previous, orderedIds));
        },
        [setSections]
    );

    /**
     * Move the section with `id` to `targetIndex` in the render plan (Req 5.3) —
     * backs the "move up"/"move down" controls. Delegates to the pure
     * {@link moveSectionPure}.
     */
    const moveSection = useCallback(
        (id: string, targetIndex: number) => {
            setSections((previous) => moveSectionPure(previous, id, targetIndex));
        },
        [setSections]
    );

    return useMemo(
        () => ({
            document,
            setDocument: update,
            load,
            updateResume,
            setSections,
            updateSection,
            addSection,
            removeSection,
            reorderSections,
            moveSection,
            editField,
            update,
        }),
        [
            document,
            update,
            load,
            updateResume,
            setSections,
            updateSection,
            addSection,
            removeSection,
            reorderSections,
            moveSection,
            editField,
        ]
    );
}
