/**
 * PDF-import state hook for the CV_Builder.
 *
 * Feature: latex-cv-optimizer. Requirements: 3.1, 6.1, 6.5.
 *
 * Brings the JD_Optimizer's "Import from PDF" flow to the Manual CV_Builder: the
 * user picks a current-CV PDF, the local Agent_Service extracts + structures it
 * into a {@link JSONResume}, and the result is loaded into the builder's
 * authoritative CV_Document (so the form fields populate and the live preview
 * re-renders). It mirrors {@link module:renderer/state/useJDOptimizer}'s
 * extraction lifecycle — `openPdfDialog` → `extract` with `onExtractProgress`
 * streaming + an elapsed-seconds timer — but is intentionally tiny and reusable:
 * it returns only the import state plus an `importFromPdf(onLoaded)` action and
 * leaves WHERE the document goes to the caller (the builder hands it to
 * `controller.load`).
 *
 * The PURE helpers it builds on ({@link resolveImportedName},
 * {@link buildImportedDocument}, {@link describeImportError}) are exported and
 * unit-tested directly (see `usePdfImport.test.ts`); the hook only wires them to
 * React state, the IPC bridge, and the progress timer.
 *
 * @module renderer/state/usePdfImport
 */

import { useCallback, useMemo, useRef, useState } from "react";

import {
    createEmptyCVDocument,
    type CVDocument,
    type JSONResume,
    type SectionKind,
} from "../../../shared/cv-document";
import {
    INITIAL_EXTRACT_PROGRESS,
    reduceExtractProgress,
    reduceExtractStart,
    type ExtractProgressState,
} from "./extractProgressState";

/** Fallback display name when the extracted resume has no `basics.name`. */
export const DEFAULT_IMPORTED_NAME = "Imported CV";

/** Friendly message surfaced when PDF extraction yields no valid CV (Req 6.5). */
export const IMPORT_FAILED_MESSAGE =
    "Could not import a CV from the selected PDF. Try a different file.";

/** Message shown when the PDF-import IPC bridge is unavailable. */
export const IMPORT_UNAVAILABLE_MESSAGE = "PDF import is unavailable.";

/**
 * Derive the library display name for an imported document (Req 6.1). Uses the
 * extracted `basics.name` (trimmed) when present, else {@link DEFAULT_IMPORTED_NAME}.
 * Pure.
 */
export function resolveImportedName(resume: JSONResume | null | undefined): string {
    const name = resume?.basics?.name?.trim();
    return name && name.length > 0 ? name : DEFAULT_IMPORTED_NAME;
}

/**
 * Wrap an extracted {@link JSONResume} into a fresh, render-ready CV_Document
 * (Req 3.1). Built as `{ ...createEmptyCVDocument(name), resume }` so ALL the
 * default sections render with the imported content. Pure aside from the
 * generated id/timestamp in `createEmptyCVDocument`.
 *
 * When `sectionTitles` is provided (the user's ORIGINAL headings captured during
 * extraction, keyed by canonical section key), the matching sections' headings
 * are overridden so the built CV preserves the user's own wording — e.g. work
 * content keeps its "OTHER EXPERIENCES" heading instead of the built-in
 * "EXPERIENCE" default. Unknown/absent keys are ignored.
 */
export function buildImportedDocument(
    resume: JSONResume,
    sectionTitles?: Record<string, string> | null
): CVDocument {
    const base = { ...createEmptyCVDocument(resolveImportedName(resume)), resume };
    if (!sectionTitles || Object.keys(sectionTitles).length === 0) {
        return base;
    }

    // Canonical extract key → the section kind(s) it maps to. Both work headings
    // collapse onto `resume.work`; the default sections carry the `experience`
    // kind for it, so applying the captured heading there preserves the user's
    // own label. Mirrors SECTION_KEY_TO_KINDS in heuristic_extract.py.
    const KEY_TO_KINDS: Record<string, SectionKind[]> = {
        skills: ["skills"],
        projects: ["projects"],
        work: ["experience", "other"],
        certificates: ["certifications"],
        awards: ["achievements"],
        education: ["education"],
    };

    const applied = new Set<string>();
    const sections = base.sections.map((section) => {
        for (const [key, kinds] of Object.entries(KEY_TO_KINDS)) {
            if (applied.has(key)) {
                continue;
            }
            const heading = sectionTitles[key]?.trim();
            if (heading && kinds.includes(section.kind)) {
                applied.add(key);
                return { ...section, title: heading };
            }
        }
        return section;
    });

    return { ...base, sections };
}

/**
 * Best-effort friendly message for an import failure (Req 6.5). The Agent_Service
 * signals an empty/failed extraction with a 409 `extraction_failed`; any reject
 * here means we could not produce a CV. Pure.
 */
export function describeImportError(error: unknown): string {
    void error;
    return IMPORT_FAILED_MESSAGE;
}

/** The PDF-import controller returned by {@link usePdfImport}. */
export interface PdfImportController {
    /** Whether an import (PDF extraction) is currently in flight. */
    importing: boolean;
    /** Determinate per-section progress folded from the `/extract-stream` events. */
    progress: ExtractProgressState;
    /** Seconds elapsed since the current import started (`0` when idle). */
    elapsedSeconds: number;
    /** Set when the most recent import failed (Req 6.5); else `null`. */
    error: string | null;
    /** Name of the most recently imported CV (for the success banner); else `null`. */
    importedName: string | null;
    /**
     * Pick a PDF, extract + structure it, and hand the built CV_Document to
     * `onLoaded` on success (Req 6.1). No-op if the user cancels the file dialog.
     * Surfaces extraction failures via {@link PdfImportController.error} (Req 6.5).
     */
    importFromPdf: (onLoaded: (doc: CVDocument) => void) => Promise<void>;
}

/** Own the CV_Builder's PDF-import lifecycle (Req 6.1, 6.5). */
export function usePdfImport(): PdfImportController {
    const [importing, setImporting] = useState(false);
    const [progress, setProgress] = useState<ExtractProgressState>(INITIAL_EXTRACT_PROGRESS);
    const [elapsedSeconds, setElapsedSeconds] = useState(0);
    const [error, setError] = useState<string | null>(null);
    const [importedName, setImportedName] = useState<string | null>(null);

    // Interval handle for the elapsed-seconds timer shown during extraction.
    const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

    const stopTimer = useCallback(() => {
        if (timerRef.current !== null) {
            clearInterval(timerRef.current);
            timerRef.current = null;
        }
    }, []);

    const importFromPdf = useCallback(
        async (onLoaded: (doc: CVDocument) => void) => {
            if (!window.api?.openPdfDialog || !window.api?.extract) {
                setError(IMPORT_UNAVAILABLE_MESSAGE);
                return;
            }
            const pdfPath = await window.api.openPdfDialog();
            if (!pdfPath) {
                // User cancelled the file dialog — leave the current state untouched.
                return;
            }

            // Clear any prior result/error and begin determinate-progress tracking
            // plus an elapsed-seconds timer for the long, local-LLM extraction.
            setError(null);
            setImportedName(null);
            setImporting(true);
            setProgress(reduceExtractStart());
            setElapsedSeconds(0);
            const startedAt = Date.now();
            stopTimer();
            timerRef.current = setInterval(() => {
                setElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000));
            }, 1000);

            let unsubscribeProgress: (() => void) | undefined;
            if (window.api.onExtractProgress) {
                unsubscribeProgress = window.api.onExtractProgress((payload) => {
                    setProgress((previous) => reduceExtractProgress(previous, payload));
                });
            }

            try {
                const result = await window.api.extract(pdfPath);
                const resume = result?.cv_document;
                if (!resume) {
                    setError(IMPORT_FAILED_MESSAGE);
                    return;
                }
                const doc = buildImportedDocument(resume, result?.section_titles);
                setImportedName(doc.meta.name);
                onLoaded(doc);
            } catch (caught) {
                // Surface the extraction failure with a clear message (Req 6.5).
                setError(describeImportError(caught));
            } finally {
                unsubscribeProgress?.();
                stopTimer();
                setImporting(false);
                setProgress(INITIAL_EXTRACT_PROGRESS);
            }
        },
        [stopTimer]
    );

    return useMemo(
        () => ({ importing, progress, elapsedSeconds, error, importedName, importFromPdf }),
        [importing, progress, elapsedSeconds, error, importedName, importFromPdf]
    );
}
