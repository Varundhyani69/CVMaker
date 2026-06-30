/**
 * Secure preload bridge (Task 6.1).
 *
 * Feature: latex-cv-optimizer.
 * Requirements: 1.1 (secure renderer bridge: contextIsolation true, no
 *               nodeIntegration). Runs with the window's `contextIsolation: true`
 *               and `sandbox: true`, so the renderer never gets direct Node/
 *               Electron access — only the typed {@link CvApi} below.
 * Design: design.md → "Architecture" — IPC over `contextBridge`.
 *
 * Each method is a thin `ipcRenderer.invoke` over a channel in
 * {@link IpcChannels}; the channel names and payload types are shared with the
 * main-process handlers via `src/shared/ipc.ts`, so the two sides cannot drift.
 *
 * @module preload/index
 */

import { contextBridge, ipcRenderer } from "electron";

import type { CVDocument } from "../shared/cv-document";
import {
    IpcChannels,
    IpcEvents,
    type AgentStartupErrorPayload,
    type ComfortLevel,
    type CvApi,
    type ExtractProgressPayload,
    type OptimizeConfig,
    type OptimizeProgressPayload,
} from "../shared/ipc";

/** The concrete bridge implementation exposed to the renderer as `window.api`. */
const api: CvApi = {
    render: (doc: CVDocument) => ipcRenderer.invoke(IpcChannels.render, doc),
    export: (doc: CVDocument) => ipcRenderer.invoke(IpcChannels.export, doc),
    library: {
        list: () => ipcRenderer.invoke(IpcChannels.libraryList),
        read: (idOrPath: string) => ipcRenderer.invoke(IpcChannels.libraryRead, idOrPath),
        write: (doc: CVDocument) => ipcRenderer.invoke(IpcChannels.libraryWrite, doc),
        delete: (idOrPath: string) => ipcRenderer.invoke(IpcChannels.libraryDelete, idOrPath),
    },
    settings: {
        getLibraryDir: () => ipcRenderer.invoke(IpcChannels.settingsGetLibraryDir),
        setLibraryDir: (dir: string) =>
            ipcRenderer.invoke(IpcChannels.settingsSetLibraryDir, dir),
        chooseLibraryDir: () => ipcRenderer.invoke(IpcChannels.settingsChooseLibraryDir),
    },
    score: (doc: CVDocument) => ipcRenderer.invoke(IpcChannels.score, doc),
    extract: (pdfPath: string) => ipcRenderer.invoke(IpcChannels.extract, pdfPath),
    recommend: (doc: CVDocument, jd: string) =>
        ipcRenderer.invoke(IpcChannels.recommend, doc, jd),
    tailorBullets: (doc: CVDocument, jd: string) =>
        ipcRenderer.invoke(IpcChannels.tailorBullets, doc, jd),
    optimize: (
        doc: CVDocument,
        jd: string,
        comfort: Record<string, ComfortLevel>,
        config?: OptimizeConfig
    ) => ipcRenderer.invoke(IpcChannels.optimize, doc, jd, comfort, config),
    openPdfDialog: () => ipcRenderer.invoke(IpcChannels.openPdf),
    onAgentStartupError: (callback: (payload: AgentStartupErrorPayload) => void) => {
        const listener = (_event: unknown, payload: AgentStartupErrorPayload): void =>
            callback(payload);
        ipcRenderer.on(IpcEvents.agentStartupError, listener);
        return () => ipcRenderer.removeListener(IpcEvents.agentStartupError, listener);
    },
    onExtractProgress: (callback: (payload: ExtractProgressPayload) => void) => {
        const listener = (_event: unknown, payload: ExtractProgressPayload): void =>
            callback(payload);
        ipcRenderer.on(IpcEvents.extractProgress, listener);
        return () => ipcRenderer.removeListener(IpcEvents.extractProgress, listener);
    },
    onOptimizeProgress: (callback: (payload: OptimizeProgressPayload) => void) => {
        const listener = (_event: unknown, payload: OptimizeProgressPayload): void =>
            callback(payload);
        ipcRenderer.on(IpcEvents.optimizeProgress, listener);
        return () => ipcRenderer.removeListener(IpcEvents.optimizeProgress, listener);
    },
};

// Expose the bridge. `contextBridge` deep-clones across the isolated boundary,
// so the renderer receives a frozen, function-only API with no prototype access.
contextBridge.exposeInMainWorld("api", api);
