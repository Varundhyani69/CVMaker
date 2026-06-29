/**
 * Property-based test for CV_Library listing.
 *
 * Feature: latex-cv-optimizer
 * Property 2: Library listing reflects saved documents.
 *
 * For any set of distinct CV_Documents written to the CV_Library, listing the
 * library returns exactly that set of documents (by id), with no omissions or
 * extras. Each returned entry's `name` matches the written document's
 * `meta.name`.
 *
 * Validates: Requirements 2.3
 */

import { afterAll, describe, it, expect } from "vitest";
import fc from "fast-check";
import { promises as fs } from "fs";
import * as os from "os";
import * as path from "path";

import { CVLibrary } from "./cvLibrary";
import { emptyCVDocument } from "../../shared/cv-document";

/**
 * One temp root for the whole suite; each generated example gets its own fresh
 * subdirectory under it (so every CVLibrary starts empty and examples never
 * interfere). The entire root is removed in `afterAll`.
 */
const TEMP_ROOT = path.join(
    os.tmpdir(),
    `cv-library-listing-${process.pid}-${Date.now()}`
);

/** Monotonic counter giving each generated example a unique subdirectory. */
let exampleCounter = 0;

afterAll(async () => {
    await fs.rm(TEMP_ROOT, { recursive: true, force: true });
});

/**
 * Document-id generator: lowercase letters + digits + hyphen, non-empty. This
 * keeps ids safe as `<id>.json` filenames and avoids case-insensitive filename
 * collisions on case-insensitive filesystems (e.g. Windows). `fc.uniqueArray`
 * on these ids yields a SET of DISTINCT documents.
 */
const idArb = fc
    .stringMatching(/^[a-z0-9-]+$/)
    .filter((s) => s.length > 0 && s.length <= 24);

/** Display-name generator: any string (covers empty and unicode names). */
const nameArb = fc.string();

/**
 * A batch of documents with DISTINCT ids and an arbitrary name per id. Count
 * varies 0..6 to exercise the empty library and several-document cases.
 */
const docBatchArb = fc
    .uniqueArray(idArb, { minLength: 0, maxLength: 6 })
    .chain((ids) =>
        fc
            .array(nameArb, { minLength: ids.length, maxLength: ids.length })
            .map((names) => ids.map((id, i) => ({ id, name: names[i] })))
    );

describe("Feature: latex-cv-optimizer, Property 2: Library listing reflects saved documents", () => {
    it("Validates: Requirements 2.3 — list() returns exactly the set of written document ids (no omissions, no extras), with matching names", async () => {
        await fc.assert(
            fc.asyncProperty(docBatchArb, async (specs) => {
                const baseDir = path.join(
                    TEMP_ROOT,
                    `ex-${exampleCounter++}`
                );
                const library = new CVLibrary({ baseDir });

                // Build and write each distinct document.
                const nameById = new Map<string, string>();
                for (const { id, name } of specs) {
                    nameById.set(id, name);
                    await library.write(emptyCVDocument({ id, name }));
                }

                const entries = await library.list();

                // Exact set equality of ids: no omissions, no extras.
                const writtenIds = [...nameById.keys()].sort();
                const listedIds = entries.map((e) => e.id).sort();
                expect(listedIds).toEqual(writtenIds);

                // No duplicate ids in the listing.
                expect(new Set(listedIds).size).toBe(listedIds.length);

                // Each listed entry's name matches the written document's name.
                for (const entry of entries) {
                    expect(entry.name).toBe(nameById.get(entry.id));
                }
            }),
            { numRuns: 100 }
        );
    });
});
