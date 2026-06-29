/// <reference types="vite/client" />

/**
 * Renderer-only ambient types (Task 6.1).
 *
 * Augments the browser `Window` with the typed `api` bridge exposed by the
 * preload (`src/preload/index.ts`) via contextBridge. Kept in the renderer
 * (DOM) compilation scope so the `Window` interface is in lib scope; the base
 * Node/main tsconfig deliberately excludes `src/renderer`.
 */

import type { CvApi } from "../../shared/ipc";

declare global {
    interface Window {
        /** The secure IPC bridge injected by the preload (Req 1.1). */
        api: CvApi;
    }
}

export { };
