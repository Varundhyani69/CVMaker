import { resolve } from "node:path";

import react from "@vitejs/plugin-react";
import { defineConfig, externalizeDepsPlugin } from "electron-vite";

/**
 * electron-vite build config (Task 6.1).
 *
 * Three bundles:
 *   - main    → out/main/index.js      (Node/CommonJS, Electron main process)
 *   - preload → out/preload/index.js   (sandbox-compatible contextBridge preload)
 *   - renderer→ out/renderer/          (React, DOM) served from src/renderer
 *
 * `externalizeDepsPlugin` keeps node/electron `dependencies` external to the
 * main/preload bundles (so e.g. zod is required at runtime, not inlined).
 */
export default defineConfig({
    main: {
        plugins: [externalizeDepsPlugin()],
        build: {
            rollupOptions: {
                input: { index: resolve(__dirname, "src/main/index.ts") },
            },
        },
    },
    preload: {
        plugins: [externalizeDepsPlugin()],
        build: {
            rollupOptions: {
                input: { index: resolve(__dirname, "src/preload/index.ts") },
            },
        },
    },
    renderer: {
        root: resolve(__dirname, "src/renderer"),
        build: {
            rollupOptions: {
                input: { index: resolve(__dirname, "src/renderer/index.html") },
            },
        },
        plugins: [react()],
    },
});
