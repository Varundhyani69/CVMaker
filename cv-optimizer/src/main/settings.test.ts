/**
 * Unit tests for the app settings store (session-storage location).
 *
 * Feature: latex-cv-optimizer (session-storage enhancement).
 *
 * Covers default resolution, set→get round-trip, persistence to settings.json,
 * and directory creation — all against an injected temp `userData` base so the
 * real user profile is never touched. Offline; no Electron / dialog.
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as fs from "node:fs";
import { promises as fsp } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import {
    getLibraryDir,
    getSettings,
    setLibraryDir,
    setUserDataDirForTesting,
} from "./settings";

describe("settings store (session-storage location)", () => {
    let tmpUserData: string;

    beforeEach(async () => {
        tmpUserData = await fsp.mkdtemp(path.join(os.tmpdir(), "cv-settings-"));
        setUserDataDirForTesting(tmpUserData);
    });

    afterEach(async () => {
        setUserDataDirForTesting(undefined);
        await fsp.rm(tmpUserData, { recursive: true, force: true });
    });

    it("defaults the library dir to <userData>/saved-cvs when unset", () => {
        expect(getSettings()).toEqual({});
        expect(getLibraryDir()).toBe(path.join(tmpUserData, "saved-cvs"));
    });

    it("setLibraryDir persists, creates the dir, and round-trips via getLibraryDir", () => {
        const target = path.join(tmpUserData, "my-cvs");

        const resolved = setLibraryDir(target);

        expect(resolved).toBe(path.resolve(target));
        // Directory was created.
        expect(fs.existsSync(target)).toBe(true);
        // Persisted to settings.json.
        const settingsFile = path.join(tmpUserData, "settings.json");
        expect(fs.existsSync(settingsFile)).toBe(true);
        expect(getSettings().libraryDir).toBe(path.resolve(target));
        // Round-trips.
        expect(getLibraryDir()).toBe(path.resolve(target));
    });

    it("a later setLibraryDir overrides the earlier value", () => {
        const first = path.join(tmpUserData, "first");
        const second = path.join(tmpUserData, "second");

        setLibraryDir(first);
        expect(getLibraryDir()).toBe(path.resolve(first));

        setLibraryDir(second);
        expect(getLibraryDir()).toBe(path.resolve(second));
    });

    it("ignores a malformed settings.json and falls back to the default", async () => {
        await fsp.writeFile(path.join(tmpUserData, "settings.json"), "{ not json", "utf-8");
        expect(getSettings()).toEqual({});
        expect(getLibraryDir()).toBe(path.join(tmpUserData, "saved-cvs"));
    });
});
