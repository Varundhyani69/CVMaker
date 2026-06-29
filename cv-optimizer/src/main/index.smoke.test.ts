/**
 * Smoke test for the Electron + React boot (Task 6.4).
 *
 * Feature: latex-cv-optimizer. Requirements: 1.1 — "THE Optimizer_App SHALL run
 * as an Electron desktop application with a React frontend" with a *secure*
 * renderer bridge (contextIsolation, no nodeIntegration).
 *
 * A full Electron window launch is too heavy for CI, so this smoke test asserts
 * the secure *boot configuration* instead, the part Req 1.1 actually constrains:
 *
 *   1. The main process, on `app.whenReady`, creates a BrowserWindow whose
 *      `webPreferences` are hardened: `contextIsolation: true`,
 *      `nodeIntegration: false`, `sandbox: true`, and a `preload` that points at
 *      the built preload script (`../preload/index.js`).
 *   2. The window loads the renderer (the React entry) — `loadFile` of
 *      `renderer/index.html` in production (no dev-server URL injected).
 *   3. The preload exposes the typed `window.api` bridge via `contextBridge`
 *      with exactly the expected surface (render, library{list,read,write},
 *      score, extract, recommend, optimize, onAgentStartupError), and each
 *      method is a thin `ipcRenderer.invoke` over the shared channel names.
 *
 * Electron's `app`/`BrowserWindow`/`contextBridge`/`ipcRenderer`, plus the
 * Agent_Service supervisor and IPC handler registration, are mocked so no real
 * Electron instance, Python subprocess, or window is spawned.
 *
 * @module main/index.smoke.test
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { IpcChannels } from "../shared/ipc";

/* ────────────────────────────────────────────────────────────────────────────
 * Shared capture state (hoisted so the vi.mock factories can record into it).
 * ──────────────────────────────────────────────────────────────────────────── */

interface CapturedWindow {
    options: Record<string, unknown>;
    loadURL: ReturnType<typeof vi.fn>;
    loadFile: ReturnType<typeof vi.fn>;
}

const captured = vi.hoisted(() => ({
    windows: [] as CapturedWindow[],
    /** `contextBridge.exposeInMainWorld` calls: [key, value]. */
    exposed: [] as Array<{ key: string; value: Record<string, unknown> }>,
    /** `ipcRenderer.invoke` calls: [channel, ...args]. */
    invokes: [] as unknown[][],
    /** Whenever readiness handlers are registered by the main module. */
    whenReadyCallbacks: [] as Array<() => void>,
}));

vi.mock("electron", () => {
    class FakeWebContents {
        on = vi.fn();
        send = vi.fn();
        isLoading = vi.fn(() => false);
        setWindowOpenHandler = vi.fn();
    }

    class FakeBrowserWindow {
        static getAllWindows = vi.fn(() => [] as unknown[]);
        webContents = new FakeWebContents();
        on = vi.fn();
        show = vi.fn();
        isDestroyed = vi.fn(() => false);
        loadURL = vi.fn();
        loadFile = vi.fn();

        constructor(options: Record<string, unknown>) {
            captured.windows.push({
                options,
                loadURL: this.loadURL,
                loadFile: this.loadFile,
            });
        }
    }

    const app = {
        whenReady: vi.fn(() => Promise.resolve()),
        on: vi.fn(),
        quit: vi.fn(),
    };

    const contextBridge = {
        exposeInMainWorld: vi.fn((key: string, value: Record<string, unknown>) => {
            captured.exposed.push({ key, value });
        }),
    };

    const ipcRenderer = {
        invoke: vi.fn((...args: unknown[]) => {
            captured.invokes.push(args);
            return Promise.resolve();
        }),
        on: vi.fn(),
        removeListener: vi.fn(),
    };

    const shell = { openExternal: vi.fn() };

    return { app, BrowserWindow: FakeBrowserWindow, contextBridge, ipcRenderer, shell };
});

// Keep the boot lightweight: never spawn the real Agent_Service or register the
// real IPC handlers (they're exercised by their own tests).
vi.mock("./agent/agentSupervisor", () => {
    class AgentStartupError extends Error {
        constructor(
            public readonly reason: string,
            message: string
        ) {
            super(message);
            this.name = "AgentStartupError";
        }

        toPayload(): Record<string, unknown> {
            return {
                name: "AgentStartupError",
                reason: this.reason,
                message: this.message,
                exitCode: null,
                details: this.message,
            };
        }
    }

    class AgentSupervisor {
        start = vi.fn(() => Promise.resolve());
        stop = vi.fn();
    }

    return { AgentStartupError, AgentSupervisor };
});

vi.mock("./ipc", () => ({
    registerIpcHandlers: vi.fn(),
    unregisterIpcHandlers: vi.fn(),
}));

/** Flush microtasks so `app.whenReady().then(...)` runs after module import. */
async function flushMicrotasks(): Promise<void> {
    await Promise.resolve();
    await Promise.resolve();
}

describe("Electron + React boot smoke (Req 1.1)", () => {
    beforeEach(() => {
        captured.windows.length = 0;
        captured.exposed.length = 0;
        captured.invokes.length = 0;
        delete process.env.ELECTRON_RENDERER_URL;
        vi.resetModules();
    });

    afterEach(() => {
        vi.clearAllMocks();
    });

    describe("main process window creation", () => {
        it("creates a BrowserWindow with a hardened, secure webPreferences", async () => {
            await import("./index");
            await flushMicrotasks();

            expect(captured.windows).toHaveLength(1);
            const webPreferences = captured.windows[0].options.webPreferences as Record<
                string,
                unknown
            >;

            expect(webPreferences.contextIsolation).toBe(true);
            expect(webPreferences.nodeIntegration).toBe(false);
            expect(webPreferences.sandbox).toBe(true);
        });

        it("points the preload at the built preload bridge script", async () => {
            await import("./index");
            await flushMicrotasks();

            const webPreferences = captured.windows[0].options.webPreferences as Record<
                string,
                unknown
            >;
            const preloadPath = String(webPreferences.preload);

            expect(preloadPath).toMatch(/[\\/]preload[\\/]index\.js$/);
        });

        it("loads the React renderer entry (index.html) when no dev URL is set", async () => {
            await import("./index");
            await flushMicrotasks();

            const window = captured.windows[0];
            expect(window.loadURL).not.toHaveBeenCalled();
            expect(window.loadFile).toHaveBeenCalledTimes(1);
            expect(String(window.loadFile.mock.calls[0][0])).toMatch(
                /[\\/]renderer[\\/]index\.html$/
            );
        });

        it("loads the renderer dev-server URL when electron-vite injects one", async () => {
            process.env.ELECTRON_RENDERER_URL = "http://localhost:5173";
            await import("./index");
            await flushMicrotasks();

            const window = captured.windows[0];
            expect(window.loadURL).toHaveBeenCalledWith("http://localhost:5173");
            expect(window.loadFile).not.toHaveBeenCalled();
        });
    });

    describe("preload contextBridge surface", () => {
        it("exposes a single `api` bridge via contextBridge.exposeInMainWorld", async () => {
            await import("../preload/index");

            expect(captured.exposed).toHaveLength(1);
            expect(captured.exposed[0].key).toBe("api");
        });

        it("exposes the full expected bridge method surface", async () => {
            await import("../preload/index");
            const api = captured.exposed[0].value;

            expect(typeof api.render).toBe("function");
            expect(typeof api.score).toBe("function");
            expect(typeof api.extract).toBe("function");
            expect(typeof api.recommend).toBe("function");
            expect(typeof api.optimize).toBe("function");
            expect(typeof api.onAgentStartupError).toBe("function");

            const library = api.library as Record<string, unknown>;
            expect(typeof library.list).toBe("function");
            expect(typeof library.read).toBe("function");
            expect(typeof library.write).toBe("function");
        });

        it("routes each bridge method through ipcRenderer.invoke on its shared channel", async () => {
            await import("../preload/index");
            const api = captured.exposed[0].value as {
                render: (doc: unknown) => unknown;
                score: (doc: unknown) => unknown;
                extract: (p: string) => unknown;
                recommend: (doc: unknown, jd: string) => unknown;
                optimize: (doc: unknown, jd: string, comfort: unknown) => unknown;
                library: {
                    list: () => unknown;
                    read: (id: string) => unknown;
                    write: (doc: unknown) => unknown;
                };
            };

            const doc = { meta: {}, resume: {}, sections: [] };
            api.render(doc);
            api.score(doc);
            api.extract("/tmp/cv.pdf");
            api.recommend(doc, "jd text");
            api.optimize(doc, "jd text", {});
            api.library.list();
            api.library.read("id-1");
            api.library.write(doc);

            const channelsInvoked = captured.invokes.map((args) => args[0]);
            expect(channelsInvoked).toEqual([
                IpcChannels.render,
                IpcChannels.score,
                IpcChannels.extract,
                IpcChannels.recommend,
                IpcChannels.optimize,
                IpcChannels.libraryList,
                IpcChannels.libraryRead,
                IpcChannels.libraryWrite,
            ]);
        });
    });
});
