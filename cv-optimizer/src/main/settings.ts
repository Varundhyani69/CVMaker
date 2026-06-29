/**
 * App settings store — persists a small JSON settings file (Electron main).
 *
 * Feature: latex-cv-optimizer (session-storage enhancement).
 * Requirements: lets the user "decide where to store sessions" — the CV_Library
 *   location is configurable and persisted across runs.
 *
 * Responsibilities: read/write a tiny `settings.json` living under the Electron
 * `userData` directory. It currently holds the configurable CV_Library location
 * (`libraryDir`). When unset, {@link getLibraryDir} falls back to
 * `userData/saved-cvs` (matching {@link defaultLibraryDir} in cvLibrary.ts).
 *
 * Like cvLibrary's `defaultLibraryDir`, the Electron import is GUARDED behind a
 * dynamic require so this module stays importable in plain Node test runners
 * (where `electron`/`userData` is unavailable). In that case it falls back to
 * `<cwd>/settings.json` and `<cwd>/saved-cvs`. Tests can also inject an explicit
 * base directory via {@link setUserDataDirForTesting} to avoid touching the real
 * user profile.
 *
 * @module main/settings
 */

import * as fs from "node:fs";
import * as path from "node:path";

/** The persisted settings shape. Kept intentionally small and forward-compatible. */
export interface Settings {
    /** Absolute path of the user-chosen CV_Library directory (when set). */
    libraryDir?: string;
}

/**
 * Optional override for the `userData` base directory, used by tests to point
 * the settings file (and default library) at a temp directory. `undefined`
 * restores the normal Electron/cwd resolution.
 */
let _userDataOverride: string | undefined;

/**
 * Override the resolved `userData` directory (test seam). Pass `undefined` to
 * clear the override and restore the normal Electron→cwd resolution.
 */
export function setUserDataDirForTesting(dir: string | undefined): void {
    _userDataOverride = dir;
}

/**
 * Resolve the `userData` base directory WITHOUT importing Electron at module
 * load time. Prefers an injected test override, then Electron's `userData`,
 * then `<cwd>` as a last resort. The Electron lookup is a guarded dynamic
 * require so this module stays importable under plain Node test runners.
 */
function resolveUserDataDir(): string {
    if (_userDataOverride) {
        return _userDataOverride;
    }
    try {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const electron = require("electron") as
            | { app?: { getPath?: (name: string) => string } }
            | undefined;
        const userData = electron?.app?.getPath?.("userData");
        if (userData) {
            return userData;
        }
    } catch {
        // Electron not available (e.g. unit tests / CLI) — fall through.
    }
    return process.cwd();
}

/** Absolute path to the on-disk `settings.json`. */
function settingsFilePath(): string {
    return path.join(resolveUserDataDir(), "settings.json");
}

/**
 * Read the persisted {@link Settings}. Returns an empty object when the file is
 * absent or unparseable (so a corrupt/missing file never throws here — callers
 * simply fall back to defaults).
 */
export function getSettings(): Settings {
    try {
        const raw = fs.readFileSync(settingsFilePath(), "utf-8");
        const parsed = JSON.parse(raw) as unknown;
        if (parsed && typeof parsed === "object") {
            return parsed as Settings;
        }
    } catch {
        // Missing or malformed settings file — treat as empty.
    }
    return {};
}

/**
 * The configured CV_Library directory, or the default `userData/saved-cvs`
 * (falling back to `<cwd>/saved-cvs`) when none has been set. This is the single
 * source of truth the IPC handlers use to bind the {@link CVLibrary}.
 */
export function getLibraryDir(): string {
    const settings = getSettings();
    if (typeof settings.libraryDir === "string" && settings.libraryDir.trim()) {
        return settings.libraryDir;
    }
    return path.join(resolveUserDataDir(), "saved-cvs");
}

/**
 * Persist `dir` as the CV_Library location and return its resolved absolute
 * path. The directory is created if missing (so saved sessions land somewhere
 * real), and the settings file's parent directory is created as needed.
 *
 * @param dir - The chosen library directory (relative paths are resolved).
 * @returns The resolved absolute directory that was persisted.
 */
export function setLibraryDir(dir: string): string {
    const resolved = path.resolve(dir);
    fs.mkdirSync(resolved, { recursive: true });

    const settings = getSettings();
    settings.libraryDir = resolved;

    const file = settingsFilePath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(settings, null, 2), "utf-8");

    return resolved;
}
