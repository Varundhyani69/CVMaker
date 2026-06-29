/**
 * LaTeX_Renderer adapter for the `render` / `export` IPC channels (Electron main).
 *
 * Feature: latex-cv-optimizer.
 * Requirements:
 *   1.1 — app shell wiring (secure renderer⇄main bridge).
 *   1.6 — IF XeLaTeX is unavailable, surface a message naming the missing engine.
 *   3.3 — render the updated CV_Document through the CV_Template for the preview.
 *   3.4 — produce a PDF of the current CV_Document on export.
 *   3.5 — IF the compile fails, surface the captured log so the CV_Builder can
 *         show it and RETAIN the last successfully rendered preview.
 * Design: design.md → "LaTeX_Renderer (Electron main)".
 *
 * This adapter wires the `render` channel to the pure template renderer
 * ({@link renderCVDocumentToLatex}, task 7.3) and the XeLaTeX compile step
 * ({@link renderCVDocumentToPdf}, task 7.5). A compile failure is NOT thrown back
 * across IPC (where only the message would survive); instead it resolves to a
 * {@link RenderResult} with `compiled: false` and the captured `log`, so the
 * renderer can display the error while keeping the last-good preview (Req 3.5).
 *
 * @module main/latex/renderer
 */

import { promises as fs } from "node:fs";

import { dialog, type BrowserWindow } from "electron";

import type { CVDocument } from "../../shared/cv-document";
import type { ExportResult, RenderResult } from "../../shared/ipc";
import {
    CompileError,
    MissingXeLaTeXError,
    renderCVDocumentToPdf,
} from "./compile";
import { renderCVDocumentToLatex } from "./template";

/**
 * Render a CV_Document for the `render` IPC channel (Req 3.3).
 *
 * Always produces the `.tex` source via the pure {@link renderCVDocumentToLatex}
 * and attempts a XeLaTeX compile to a PDF. On success the PDF bytes are returned
 * base64-encoded for transport. On a compile failure ({@link CompileError}) or a
 * missing engine ({@link MissingXeLaTeXError}) it resolves with `compiled: false`
 * and the captured log/message rather than rejecting, so the CV_Builder can show
 * the error and retain the last successfully rendered preview (Req 3.5, 1.6).
 */
export async function renderCVDocument(doc: CVDocument): Promise<RenderResult> {
    const latex = renderCVDocumentToLatex(doc);

    try {
        const out = await renderCVDocumentToPdf(doc, { skipDetect: false });
        return {
            latex,
            pdfPath: out.pdfPath ?? undefined,
            pdfBase64: Buffer.from(out.pdfBytes).toString("base64"),
            log: out.log,
            compiled: true,
            pageCount: out.pageCount ?? undefined,
        };
    } catch (error) {
        if (error instanceof CompileError) {
            return { latex, compiled: false, log: error.log };
        }
        if (error instanceof MissingXeLaTeXError) {
            return { latex, compiled: false, log: error.message };
        }
        // Unknown failures (programming errors, unexpected I/O) still reject.
        throw error;
    }
}

/**
 * Export a CV_Document to a user-chosen PDF location (Req 3.4).
 *
 * Renders + compiles the document, then opens a native save dialog and writes
 * the produced PDF bytes to the selected path. If the user cancels the dialog
 * the function resolves with `{ saved: false }`. A compile failure rejects (the
 * captured log travels as the error message) so the renderer can surface it and
 * keep the last-good preview (Req 3.5).
 *
 * @param doc - The CV_Document to render and export.
 * @param window - The requesting window, used to make the save dialog modal.
 */
export async function exportCVDocumentToPdf(
    doc: CVDocument,
    window: BrowserWindow | null
): Promise<ExportResult> {
    const { pdfBytes } = await renderCVDocumentToPdf(doc, { skipDetect: false });

    const suggestedName = suggestPdfFileName(doc);
    const result = window
        ? await dialog.showSaveDialog(window, saveDialogOptions(suggestedName))
        : await dialog.showSaveDialog(saveDialogOptions(suggestedName));

    if (result.canceled || !result.filePath) {
        return { saved: false };
    }

    await fs.writeFile(result.filePath, new Uint8Array(pdfBytes));
    return { saved: true, path: result.filePath };
}

/** Shared save-dialog options for the PDF export. */
function saveDialogOptions(defaultName: string): Electron.SaveDialogOptions {
    return {
        title: "Export CV as PDF",
        defaultPath: defaultName,
        filters: [{ name: "PDF Document", extensions: ["pdf"] }],
    };
}

/** Derive a friendly default file name from the document's name/title. */
function suggestPdfFileName(doc: CVDocument): string {
    const base =
        doc.resume.basics?.name?.trim() ||
        doc.meta?.name?.trim() ||
        "cv";
    const safe = base.replace(/[^\w.-]+/g, "_").replace(/^_+|_+$/g, "") || "cv";
    return `${safe}.pdf`;
}
