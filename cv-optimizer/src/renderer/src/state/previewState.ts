/**
 * Pure preview-state reconciliation for the live PDF preview (Task 10.9).
 *
 * Feature: latex-cv-optimizer. Requirements: 3.3, 3.5.
 *
 * The right-pane preview shows the PDF produced by the LaTeX_Renderer over the
 * debounced `render(CV_Document)` IPC (Req 3.3). When a compile fails the
 * CV_Builder must show the compilation error AND retain the last successfully
 * rendered preview (Req 3.5). This module captures that decision as a SMALL PURE
 * function so it can be unit-tested without React, timers, or the IPC bridge.
 *
 * @module renderer/state/previewState
 */

import type { RenderResult } from "../../../shared/ipc";

/** The reconciled preview state the right pane renders from. */
export interface PreviewState {
    /**
     * The last SUCCESSFULLY rendered PDF as base64, or `null` before the first
     * successful render. Retained across subsequent compile failures (Req 3.5).
     */
    pdfBase64: string | null;
    /**
     * The captured compilation error/log to display, or `null` when the latest
     * render succeeded. Non-null while showing the retained last-good preview.
     */
    error: string | null;
}

/** The initial preview state: nothing rendered yet, no error. */
export const INITIAL_PREVIEW_STATE: PreviewState = {
    pdfBase64: null,
    error: null,
};

/** Fallback message when a failed render carries no captured log. */
const DEFAULT_COMPILE_ERROR = "LaTeX compilation failed.";

/**
 * Fold a {@link RenderResult} into the previous {@link PreviewState} (Req 3.5).
 *
 * - On a successful compile that produced PDF bytes: adopt the new PDF and clear
 *   any error.
 * - On a failed compile (`compiled === false`, or missing `pdfBase64`): KEEP the
 *   previous `pdfBase64` (the last-good preview) and surface the captured `log`
 *   as the error to display.
 *
 * @param previous - The current preview state.
 * @param result - The latest render IPC result.
 * @returns The next preview state.
 */
export function reducePreview(previous: PreviewState, result: RenderResult): PreviewState {
    if (result.compiled && result.pdfBase64) {
        return { pdfBase64: result.pdfBase64, error: null };
    }
    return {
        pdfBase64: previous.pdfBase64,
        error: result.log?.trim() || DEFAULT_COMPILE_ERROR,
    };
}

/**
 * Reconcile a render FAILURE that surfaced as a rejected IPC promise (an
 * unexpected error rather than a structured compile failure). Retains the
 * last-good preview and shows the error message (Req 3.5).
 *
 * @param previous - The current preview state.
 * @param message - The error message to display.
 */
export function reducePreviewError(previous: PreviewState, message: string): PreviewState {
    return {
        pdfBase64: previous.pdfBase64,
        error: message.trim() || DEFAULT_COMPILE_ERROR,
    };
}
