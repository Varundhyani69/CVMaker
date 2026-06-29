/**
 * Electron main-process entry (Task 6.1).
 *
 * Feature: latex-cv-optimizer.
 * Requirements: 1.1 (Electron desktop app shell with a secure renderer bridge).
 * Design: design.md → "Architecture" — the main process owns the window
 *         lifecycle, registers the IPC surface, and (task 6.2) will supervise the
 *         Python Agent_Service.
 *
 * Security posture (Req 1.1): the renderer runs with `contextIsolation: true`,
 * `nodeIntegration: false`, and `sandbox: true`. The renderer reaches the main
 * process ONLY through the typed `window.api` bridge exposed by the preload
 * (`src/preload/index.ts`); it has no direct Node or Electron access.
 *
 * @module main/index
 */

import { join } from "node:path";

import { app, BrowserWindow, shell } from "electron";

import { IpcEvents } from "../shared/ipc";
import { AgentStartupError, AgentSupervisor } from "./agent/agentSupervisor";
import { registerIpcHandlers, unregisterIpcHandlers } from "./ipc";

/** Whether a renderer dev-server URL was injected by electron-vite (dev mode). */
const rendererDevUrl = process.env.ELECTRON_RENDERER_URL;

/** The single Agent_Service supervisor for this app run (task 6.2). */
let agentSupervisor: AgentSupervisor | null = null;

/**
 * The most recent Agent_Service startup failure, if any. Held so it can be
 * (re)delivered to a renderer that finishes loading after the failure occurred
 * (Req 1.7).
 */
let pendingStartupError: AgentStartupError | null = null;

/** Create the main application window with a hardened webPreferences. */
function createWindow(): BrowserWindow {
    const window = new BrowserWindow({
        width: 1400,
        height: 900,
        show: false,
        title: "LaTeX CV Optimizer",
        webPreferences: {
            preload: join(__dirname, "../preload/index.js"),
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
        },
    });

    window.on("ready-to-show", () => window.show());

    // If the agent already failed before the renderer loaded, deliver it once
    // the renderer is ready to receive the push event (Req 1.7).
    window.webContents.on("did-finish-load", () => {
        if (pendingStartupError) {
            window.webContents.send(
                IpcEvents.agentStartupError,
                pendingStartupError.toPayload()
            );
        }
    });

    // Open external links in the user's browser, never inside the app window.
    window.webContents.setWindowOpenHandler(({ url }) => {
        void shell.openExternal(url);
        return { action: "deny" };
    });

    if (rendererDevUrl) {
        void window.loadURL(rendererDevUrl);
    } else {
        void window.loadFile(join(__dirname, "../renderer/index.html"));
    }

    return window;
}

app.whenReady().then(() => {
    registerIpcHandlers();
    const window = createWindow();

    // Start the local Agent_Service and publish its connection to the IPC
    // handlers (Req 1.2). On failure, forward a structured error to the
    // renderer so the UI can explain the startup failure (Req 1.7).
    startAgentService(window);

    app.on("activate", () => {
        // macOS: re-create a window when the dock icon is clicked and none are open.
        if (BrowserWindow.getAllWindows().length === 0) {
            createWindow();
        }
    });
});

/**
 * Spawn and supervise the Agent_Service, forwarding an {@link AgentStartupError}
 * to the renderer on failure (Req 1.2, 1.7). Resolution of the repo root,
 * Python interpreter, and timeouts is handled inside {@link AgentSupervisor}.
 */
function startAgentService(window: BrowserWindow): void {
    agentSupervisor = new AgentSupervisor({ logger: (line) => console.log(line) });
    agentSupervisor.start().catch((err: unknown) => {
        const startupError =
            err instanceof AgentStartupError
                ? err
                : new AgentStartupError("spawn_error", (err as Error).message ?? String(err));
        pendingStartupError = startupError;
        console.error(`[agent] startup failed: ${startupError.message}`);
        if (!window.isDestroyed() && window.webContents) {
            // Send now if the renderer is already loaded; otherwise the
            // did-finish-load handler will deliver the pending error.
            if (!window.webContents.isLoading()) {
                window.webContents.send(
                    IpcEvents.agentStartupError,
                    startupError.toPayload()
                );
            }
        }
    });
}

app.on("window-all-closed", () => {
    // Quit on all platforms except macOS, where apps typically stay resident.
    if (process.platform !== "darwin") {
        app.quit();
    }
});

app.on("will-quit", () => {
    unregisterIpcHandlers();
    // Terminate the Python child process so no orphan survives (design.md
    // "shutdown"; task 6.2).
    agentSupervisor?.stop();
    agentSupervisor = null;
});
