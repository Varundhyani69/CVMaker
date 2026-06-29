/**
 * Unit tests for CVLibrary.delete (session deletion).
 *
 * Feature: latex-cv-optimizer (session-management enhancement).
 *
 * Verifies: write → delete → the deleted session no longer appears in list(),
 * and deleting a missing/already-deleted session is a safe no-op (no throw).
 * Offline; uses a temp directory, no Electron / dialog.
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { promises as fs } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { CVLibrary } from "./cvLibrary";
import { defaultSections, type CVDocument } from "../../shared/cv-document";

function makeDoc(id: string, name: string): CVDocument {
    return {
        resume: { basics: { name } },
        sections: defaultSections(),
        meta: { id, name, updatedAt: new Date(0).toISOString() },
    };
}

describe("CVLibrary.delete (session deletion)", () => {
    let baseDir: string;

    beforeEach(async () => {
        baseDir = await fs.mkdtemp(path.join(os.tmpdir(), "cvlib-delete-"));
    });

    afterEach(async () => {
        await fs.rm(baseDir, { recursive: true, force: true });
    });

    it("write then delete removes the session from list()", async () => {
        const library = new CVLibrary({ baseDir });

        await library.write(makeDoc("keep-me", "Keep"));
        await library.write(makeDoc("delete-me", "Delete"));

        let ids = (await library.list()).map((e) => e.id).sort();
        expect(ids).toEqual(["delete-me", "keep-me"]);

        await library.delete("delete-me");

        ids = (await library.list()).map((e) => e.id);
        expect(ids).toEqual(["keep-me"]);
    });

    it("deleting an already-gone session does not throw", async () => {
        const library = new CVLibrary({ baseDir });
        await expect(library.delete("never-existed")).resolves.toBeUndefined();
    });

    it("deletes by explicit file path as well as by id", async () => {
        const library = new CVLibrary({ baseDir });
        const { path: filePath } = await library.write(makeDoc("by-path", "ByPath"));

        await library.delete(filePath);

        expect((await library.list())).toEqual([]);
    });
});
