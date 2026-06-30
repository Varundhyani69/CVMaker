/**
 * Main-process IPC handlers (Electron main, Task 6.1).
 *
 * Feature: latex-cv-optimizer.
 * Requirements: 1.1 (secure renderer⇄main bridge over a named IPC surface).
 * Design: design.md → "Architecture" / "Request flows".
 *
 * Registers one `ipcMain.handle` per channel in {@link IpcChannels}:
 *   - `render`            → LaTeX_Renderer ({@link renderCVDocument})
 *   - `library.list/read/write` → {@link CVLibrary}
 *   - `score/extract/recommend/optimize` → Agent_Service via {@link getAgentClient}
 *
 * Every handler is registered exactly once and is idempotent across calls
 * (existing handlers are removed first) so hot-reload in dev does not double
 * register. Errors thrown by a handler reject the renderer's `invoke` promise,
 * which the renderer surfaces to the user.
 *
 * @module main/ipc
 */

import { BrowserWindow, dialog, ipcMain } from "electron";

import type { CVDocument } from "../shared/cv-document";
import {
    IpcChannels,
    IpcEvents,
    type ComfortLevel,
    type ExportResult,
    type OptimizeConfig,
} from "../shared/ipc";
import { getAgentClient } from "./agent/agentClient";
import { exportCVDocumentToPdf, renderCVDocument } from "./latex/renderer";
import { CVLibrary } from "./library/cvLibrary";
import { getLibraryDir, setLibraryDir } from "./settings";

/**
 * Build a {@link CVLibrary} bound to the CURRENTLY configured library directory
 * ({@link getLibraryDir}). Constructed per-operation so a directory change (via
 * the settings channels) takes effect immediately without restarting the app.
 */
function currentLibrary(): CVLibrary {
    return new CVLibrary({ baseDir: getLibraryDir() });
}

/**
 * Register all renderer-facing IPC handlers. Safe to call more than once: each
 * channel is removed before being (re)registered.
 */
export function registerIpcHandlers(): void {
    // ── render ────────────────────────────────────────────────────────────────
    handle(IpcChannels.render, (_event, doc: CVDocument) => renderCVDocument(doc));

    // ── export (render → save-as PDF, Req 3.4) ──────────────────────────────────
    handle(
        IpcChannels.export,
        (event, doc: CVDocument): Promise<ExportResult> =>
            exportCVDocumentToPdf(doc, BrowserWindow.fromWebContents(event.sender))
    );

    // ── CV_Library ──────────────────────────────────────────────────────────────
    handle(IpcChannels.libraryList, () => currentLibrary().list());
    handle(IpcChannels.libraryRead, (_event, idOrPath: string) =>
        currentLibrary().read(idOrPath)
    );
    handle(IpcChannels.libraryWrite, (_event, doc: CVDocument) => currentLibrary().write(doc));
    handle(IpcChannels.libraryDelete, (_event, idOrPath: string) =>
        currentLibrary().delete(idOrPath)
    );

    // ── Session-storage settings (where the CV_Library lives) ────────────────────
    handle(IpcChannels.settingsGetLibraryDir, (): string => getLibraryDir());
    handle(IpcChannels.settingsSetLibraryDir, (_event, dir: string): string =>
        setLibraryDir(dir)
    );
    handle(
        IpcChannels.settingsChooseLibraryDir,
        async (event): Promise<string | null> => {
            const window = BrowserWindow.fromWebContents(event.sender);
            const options: Electron.OpenDialogOptions = {
                title: "Choose where to store saved CVs",
                properties: ["openDirectory", "createDirectory"],
            };
            const result = window
                ? await dialog.showOpenDialog(window, options)
                : await dialog.showOpenDialog(options);
            if (result.canceled || result.filePaths.length === 0) {
                return null;
            }
            return setLibraryDir(result.filePaths[0]);
        }
    );

    // ── Agent_Service (HTTP, loopback) ───────────────────────────────────────────
    handle(IpcChannels.score, (_event, doc: CVDocument) => getAgentClient().score(doc));
    // Extraction streams per-section progress: forward each progress line to the
    // requesting renderer (IpcEvents.extractProgress) while the invoke still
    // resolves with the final ExtractResult once the stream completes. The
    // buffered /extract endpoint is left intact on the client for other callers.
    handle(IpcChannels.extract, (event, pdfPath: string) =>
        getAgentClient().extractStream(pdfPath, (payload) => {
            if (!event.sender.isDestroyed()) {
                event.sender.send(IpcEvents.extractProgress, payload);
            }
        })
    );
    handle(IpcChannels.recommend, (_event, doc: CVDocument, jd: string) =>
        getAgentClient().recommend(doc, jd)
    );
    handle(IpcChannels.tailorBullets, (_event, doc: CVDocument, jd: string) =>
        getAgentClient().tailorBullets(doc, jd)
    );
    handle(
        IpcChannels.optimize,
        (
            event,
            doc: CVDocument,
            jd: string,
            comfort: Record<string, ComfortLevel>,
            config?: OptimizeConfig
        ) =>
            // The optimize loop streams per-iteration progress: forward each
            // progress line to the requesting renderer (IpcEvents.optimizeProgress)
            // while the invoke still resolves with the final OptimizeResult once
            // the stream completes. The buffered /optimize endpoint is left intact
            // on the client for other callers.
            getAgentClient().optimizeStream(doc, jd, comfort, config, (payload) => {
                if (!event.sender.isDestroyed()) {
                    event.sender.send(IpcEvents.optimizeProgress, payload);
                }
            })
    );

    // ── Open-PDF dialog (JD_Optimizer CV ingestion, Req 6.1) ─────────────────────
    handle(IpcChannels.openPdf, async (event): Promise<string | null> => {
        const window = BrowserWindow.fromWebContents(event.sender);
        const options: Electron.OpenDialogOptions = {
            title: "Select a CV PDF to import",
            properties: ["openFile"],
            filters: [{ name: "PDF Document", extensions: ["pdf"] }],
        };
        const result = window
            ? await dialog.showOpenDialog(window, options)
            : await dialog.showOpenDialog(options);
        if (result.canceled || result.filePaths.length === 0) {
            return null;
        }
        return result.filePaths[0];
    });
}

/** Remove any existing handler for `channel`, then register `listener`. */
function handle(
    channel: string,
    listener: (event: Electron.IpcMainInvokeEvent, ...args: any[]) => unknown
): void {
    ipcMain.removeHandler(channel);
    ipcMain.handle(channel, listener);
}

/** Remove every handler registered by {@link registerIpcHandlers}. */
export function unregisterIpcHandlers(): void {
    for (const channel of Object.values(IpcChannels)) {
        ipcMain.removeHandler(channel);
    }
}
