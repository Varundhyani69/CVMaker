/**
 * Property-based test for CV_Library persistence round-trip.
 *
 * Feature: latex-cv-optimizer, Property 1: CV_Document persistence round-trip
 *
 * For any valid CV_Document, writing it to the CV_Library and then reading it
 * back yields an equal CV_Document, and the persisted `resume` field validates
 * against the JSONResume schema.
 *
 * Validates: Requirements 2.1, 2.2, 2.4, 6.2
 *
 * NOTE: `CVLibrary.write` re-stamps `meta.updatedAt`, so the read-back document
 * is compared against the RETURNED stamped document (`write` returns
 * `{ document, path }`), not the original input.
 */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import fc from "fast-check";
import { promises as fs } from "fs";
import * as os from "os";
import * as path from "path";

import { CVLibrary } from "./cvLibrary";
import { parseJSONResume } from "../../shared/cvDocumentSchema";
import {
    defaultSections,
    SKILL_CATEGORIES,
    type CVDocument,
    type CVSection,
} from "../../shared/cv-document";

/* ────────────────────────────────────────────────────────────────────────────
 * Generators — produce VALID CV_Documents.
 *
 * To keep the round-trip exact, generators only ever EMIT KEYS THAT ARE PRESENT
 * with real values (via `requiredKeys`), never `undefined`. JSON.stringify drops
 * `undefined`, so omitting absent keys (rather than setting them undefined) keeps
 * the on-disk JSON and the in-memory stamped document structurally identical.
 * ──────────────────────────────────────────────────────────────────────────── */

/** Arbitrary text value (kept short to keep disk I/O fast across 100 runs). */
const strArb = fc.string({ maxLength: 40 });
/** Arbitrary list of short strings (e.g. keywords / highlights / technologies). */
const strArrArb = fc.array(strArb, { maxLength: 5 });

/** Profile: `url` is REQUIRED when a profile is present (schema contract). */
const profileArb = fc.record(
    { network: strArb, username: strArb, url: strArb },
    { requiredKeys: ["url"] }
);

const locationArb = fc.record(
    {
        address: strArb,
        postalCode: strArb,
        city: strArb,
        countryCode: strArb,
        region: strArb,
    },
    { requiredKeys: [] }
);

/** Basics: `name` is REQUIRED when basics is present (schema contract). */
const basicsArb = fc.record(
    {
        name: strArb,
        email: strArb,
        phone: strArb,
        url: strArb,
        summary: strArb,
        location: locationArb,
        profiles: fc.array(profileArb, { maxLength: 3 }),
    },
    { requiredKeys: ["name"] }
);

/** A Skills entry: a fixed category label (Req 4.2) plus its keywords. */
const skillArb = fc.record(
    { name: fc.constantFrom(...SKILL_CATEGORIES), keywords: strArrArb },
    { requiredKeys: ["name", "keywords"] }
);

const projectArb = fc.record(
    {
        name: strArb,
        startDate: strArb,
        endDate: strArb,
        description: strArb,
        highlights: strArrArb,
        url: strArb,
        technologies: strArrArb,
        skills: strArrArb,
    },
    { requiredKeys: [] }
);

const educationArb = fc.record(
    {
        institution: strArb,
        url: strArb,
        area: strArb,
        studyType: strArb,
        startDate: strArb,
        endDate: strArb,
        score: strArb,
        courses: strArrArb,
    },
    { requiredKeys: [] }
);

const awardArb = fc.record(
    { title: strArb, date: strArb, awarder: strArb, summary: strArb },
    { requiredKeys: [] }
);

const certificateArb = fc.record(
    { name: strArb, date: strArb, issuer: strArb, url: strArb },
    { requiredKeys: [] }
);

/** A varied but schema-valid JSONResume. All sections optional. */
const resumeArb = fc.record(
    {
        basics: basicsArb,
        skills: fc.array(skillArb, { maxLength: SKILL_CATEGORIES.length }),
        projects: fc.array(projectArb, { maxLength: 4 }),
        education: fc.array(educationArb, { maxLength: 3 }),
        awards: fc.array(awardArb, { maxLength: 3 }),
        certificates: fc.array(certificateArb, { maxLength: 3 }),
    },
    { requiredKeys: [] }
);

/**
 * A render plan: a random PERMUTATION of the built-in sections with random
 * visibility, re-numbered so `order` is contiguous/unique (0..n-1).
 */
const baseSections = defaultSections();
const sectionsArb: fc.Arbitrary<CVSection[]> = fc
    .shuffledSubarray(baseSections, {
        minLength: baseSections.length,
        maxLength: baseSections.length,
    })
    .chain((shuffled) =>
        fc
            .array(fc.boolean(), {
                minLength: shuffled.length,
                maxLength: shuffled.length,
            })
            .map((visibles) =>
                shuffled.map((s, i) => ({ ...s, order: i, visible: visibles[i] }))
            )
    );

/** Meta: `id` constrained to a filesystem-safe value (used as the filename). */
const metaArb = fc.record({
    id: fc.uuid(),
    name: strArb,
    // write() overwrites updatedAt; a fixed valid ISO string keeps the input valid.
    updatedAt: fc.constant(new Date(0).toISOString()),
});

const cvDocumentArb: fc.Arbitrary<CVDocument> = fc.record({
    resume: resumeArb,
    sections: sectionsArb,
    meta: metaArb,
});

/* ────────────────────────────────────────────────────────────────────────────
 * Test
 * ──────────────────────────────────────────────────────────────────────────── */

describe("Feature: latex-cv-optimizer, Property 1: CV_Document persistence round-trip", () => {
    let tmpRoot: string;
    let runCounter = 0;

    beforeAll(async () => {
        tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "cvlib-roundtrip-"));
    });

    afterAll(async () => {
        if (tmpRoot) {
            await fs.rm(tmpRoot, { recursive: true, force: true });
        }
    });

    // Validates: Requirements 2.1, 2.2, 2.4, 6.2
    it("write-then-read yields an equal CV_Document with a schema-valid resume", async () => {
        await fc.assert(
            fc.asyncProperty(cvDocumentArb, async (doc) => {
                // Fresh per-example subdir under the single temp root (no cross-talk).
                const baseDir = path.join(tmpRoot, `run-${runCounter++}`);
                const library = new CVLibrary({ baseDir });

                const { document: written } = await library.write(doc);
                const readBack = await library.read(doc.meta.id);

                // Round-trip equality against the RETURNED (stamped) document.
                expect(readBack).toEqual(written);

                // The persisted resume validates against the JSONResume schema.
                expect(() => parseJSONResume(readBack.resume)).not.toThrow();
            }),
            { numRuns: 100 }
        );
    });
});
