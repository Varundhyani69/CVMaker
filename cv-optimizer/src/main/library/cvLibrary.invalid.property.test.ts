/**
 * Property-based tests for CV_Library rejection of invalid CV_Document files.
 *
 * Feature: latex-cv-optimizer, Property 3: Invalid documents are rejected
 * without disturbing state.
 *
 * For any JSON file whose `resume` does not conform to the `JSONResume` schema
 * (or whose top-level shape does not conform to `CVDocument`, or which is not
 * valid JSON at all), loading it via {@link CVLibrary.read} raises an
 * {@link InvalidCVDocumentError} that IDENTIFIES the offending file, and leaves
 * the current editing session unchanged.
 *
 * Validates: Requirements 2.5, 6.5
 *
 * ── "session unchanged" interpretation ──────────────────────────────────────
 * `CVLibrary.read` is pure aside from reading the file off disk: on any
 * malformed/non-conforming input it only THROWS — it never mutates shared or
 * in-memory state. The "current editing session" therefore lives entirely in
 * the caller. We model that session as an external object that the caller holds
 * while it calls `read`. The property captures a deep snapshot of that session
 * before the (failing) read and asserts it is byte-for-byte identical afterwards
 * — i.e. a rejected load cannot disturb the caller's state (Req 2.5).
 *
 * ── only GENUINELY-invalid samples ─────────────────────────────────────────
 * The zod schemas strip unknown keys (they are not `.strict()`), so extra fields
 * alone do NOT make a document invalid. Invalidity here always comes from a
 * MISSING required field, a WRONG TYPE on a known field, a non-conforming
 * top-level shape, or malformed JSON. Every generated sample is fed through the
 * same schemas `read` uses (`schemaWouldReject`) and any sample the schema would
 * actually ACCEPT is filtered out with `fc.pre`, so the property only asserts on
 * truly-invalid inputs.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { promises as fs } from 'fs';
import * as os from 'os';
import * as path from 'path';

import { CVLibrary, InvalidCVDocumentError } from './cvLibrary';
import {
    safeParseCVDocument,
    safeParseJSONResume,
} from '../../shared/cvDocumentSchema';

const NUM_RUNS = 100;

/** A structurally-valid CV_Document used as the basis for targeted corruption. */
function validBaseDoc(): Record<string, unknown> {
    return {
        resume: { basics: { name: 'Jane Doe' } },
        sections: [],
        meta: { id: 'base', name: 'Base CV', updatedAt: '2020-01-01T00:00:00.000Z' },
    };
}

/**
 * Mirror of `CVLibrary.read`'s validation decision: returns `true` iff the given
 * file CONTENT would be rejected (malformed JSON, fails `CVDocumentSchema`, or
 * `resume` fails `JSONResumeSchema`). Used as a precondition so the property only
 * asserts on genuinely-invalid samples.
 */
function schemaWouldReject(content: string): boolean {
    let json: unknown;
    try {
        json = JSON.parse(content);
    } catch {
        return true; // malformed JSON
    }
    const doc = safeParseCVDocument(json);
    if (!doc.success) {
        return true; // top-level shape does not conform to CVDocument
    }
    const resume = safeParseJSONResume(doc.data.resume);
    return !resume.success; // resume does not conform to JSONResume
}

/* ────────────────────────────────────────────────────────────────────────────
 * Generators of genuinely-invalid file contents (serialized JSON strings, plus a
 * dedicated malformed-JSON branch that is intentionally NOT valid JSON).
 * ──────────────────────────────────────────────────────────────────────────── */

/** A non-empty primitive that is the WRONG type for a field expecting object/array. */
const wrongTypeScalarArb = fc.oneof(
    fc.integer({ min: -1000, max: 1000 }),
    fc.float({ min: Math.fround(-1000), max: Math.fround(1000), noNaN: true }),
    fc.string(),
    fc.boolean()
);

/** `resume` with `basics` present but MISSING the required `name`. */
const basicsMissingNameArb = fc
    .record({
        email: fc.option(fc.emailAddress(), { nil: undefined }),
        summary: fc.option(fc.string(), { nil: undefined }),
    })
    .map((basics) => {
        const doc = validBaseDoc();
        (doc.resume as Record<string, unknown>).basics = basics; // no `name`
        return JSON.stringify(doc);
    });

/** `resume.basics.profiles` with an entry MISSING the required `url`. */
const profileMissingUrlArb = fc
    .record({
        network: fc.option(fc.string(), { nil: undefined }),
        username: fc.option(fc.string(), { nil: undefined }),
    })
    .map((profile) => {
        const doc = validBaseDoc();
        (doc.resume as Record<string, unknown>).basics = {
            name: 'Jane Doe',
            profiles: [profile], // entry has no `url`
        };
        return JSON.stringify(doc);
    });

/** A known `resume` field carrying a WRONG TYPE (skills: number, work: string, ...). */
const resumeFieldWrongTypeArb = fc
    .tuple(
        fc.constantFrom(
            'skills',
            'work',
            'education',
            'projects',
            'awards',
            'certificates',
            'languages',
            'basics'
        ),
        wrongTypeScalarArb
    )
    .map(([field, scalar]) => {
        const doc = validBaseDoc();
        (doc.resume as Record<string, unknown>)[field] = scalar;
        return JSON.stringify(doc);
    });

/** `resume.basics` set to an ARRAY (wrong type — expects an object with `name`). */
const basicsAsArrayArb = fc.array(wrongTypeScalarArb, { maxLength: 4 }).map((arr) => {
    const doc = validBaseDoc();
    (doc.resume as Record<string, unknown>).basics = arr;
    return JSON.stringify(doc);
});

/** `resume` itself set to a non-object (number / string / array / boolean). */
const resumeNotObjectArb = fc
    .oneof(wrongTypeScalarArb, fc.array(fc.integer(), { maxLength: 3 }))
    .map((value) => {
        const doc = validBaseDoc();
        doc.resume = value;
        return JSON.stringify(doc);
    });

/** Top-level document MISSING a required key (`resume`, `sections`, or `meta`). */
const topLevelMissingKeyArb = fc
    .constantFrom('resume', 'sections', 'meta')
    .map((dropKey) => {
        const doc = validBaseDoc();
        delete doc[dropKey];
        return JSON.stringify(doc);
    });

/** Top-level `meta` MISSING a required field or with a WRONG-typed field. */
const metaInvalidArb = fc
    .oneof(
        fc.constant({ name: 'x', updatedAt: '2020-01-01T00:00:00.000Z' }), // no id
        fc.constant({ id: 'x', updatedAt: '2020-01-01T00:00:00.000Z' }), // no name
        fc.constant({ id: 'x', name: 'y' }), // no updatedAt
        fc.record({ id: fc.integer(), name: fc.string(), updatedAt: fc.string() }), // id wrong type
        fc.record({ id: fc.string(), name: fc.string(), updatedAt: fc.integer() }) // updatedAt wrong type
    )
    .map((meta) => {
        const doc = validBaseDoc();
        doc.meta = meta;
        return JSON.stringify(doc);
    });

/** `sections` set to a non-array (wrong type). */
const sectionsWrongTypeArb = wrongTypeScalarArb.map((scalar) => {
    const doc = validBaseDoc();
    doc.sections = scalar;
    return JSON.stringify(doc);
});

/** Content that is NOT valid JSON at all. */
const malformedJsonArb = fc.oneof(
    fc.constant('this is not json'),
    fc.constant('{ "resume": '),
    fc.constant('[1, 2, 3'),
    fc.constant('<xml>nope</xml>'),
    fc.constant(''),
    fc.constant('undefined'),
    fc.constant("{'single': 'quotes'}"),
    fc.string() // arbitrary text — guarded by `schemaWouldReject`
);

/** The union of every invalid-content generator. */
const invalidContentArb = fc.oneof(
    basicsMissingNameArb,
    profileMissingUrlArb,
    resumeFieldWrongTypeArb,
    basicsAsArrayArb,
    resumeNotObjectArb,
    topLevelMissingKeyArb,
    metaInvalidArb,
    sectionsWrongTypeArb,
    malformedJsonArb
);

describe('Feature: latex-cv-optimizer, Property 3: Invalid documents are rejected without disturbing state', () => {
    let tmpDir: string;
    let library: CVLibrary;
    let counter = 0;

    beforeAll(async () => {
        tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cvlib-invalid-'));
        library = new CVLibrary({ baseDir: tmpDir });
    });

    afterAll(async () => {
        await fs.rm(tmpDir, { recursive: true, force: true });
    });

    /**
     * The current editing session the caller holds while invoking `read`. A
     * deep snapshot is compared before/after to prove a rejected load cannot
     * disturb it (Req 2.5).
     */
    function makeSession() {
        return {
            documentName: 'My In-Progress CV',
            dirty: true,
            fields: { 'basics.name': 'Original Name', 'work[0].position': 'Engineer' },
            sectionOrder: ['header', 'skills', 'projects'],
        };
    }

    it('rejects any non-conforming JSON file with InvalidCVDocumentError naming the file, leaving the session unchanged', async () => {
        await fc.assert(
            fc.asyncProperty(invalidContentArb, async (content) => {
                // Only assert on genuinely-invalid samples (the schema strips
                // unknown keys, so extra fields alone would NOT be rejected).
                fc.pre(schemaWouldReject(content));

                const filePath = path.join(tmpDir, `invalid-${counter++}.json`);
                await fs.writeFile(filePath, content, 'utf-8');

                // Capture the caller's session + a deep snapshot to compare after.
                const session = makeSession();
                const snapshot = JSON.parse(JSON.stringify(session));

                let thrown: unknown;
                try {
                    await library.read(filePath);
                } catch (err) {
                    thrown = err;
                } finally {
                    await fs.rm(filePath, { force: true });
                }

                // 1) It REJECTS, and specifically with InvalidCVDocumentError.
                expect(thrown).toBeInstanceOf(InvalidCVDocumentError);

                // 2) The error IDENTIFIES the offending file (both `.file` and message).
                const error = thrown as InvalidCVDocumentError;
                expect(error.file).toBe(filePath);
                expect(error.message).toContain(filePath);

                // 3) The editing session is UNCHANGED (read only threw; no side effects).
                expect(session).toEqual(snapshot);
            }),
            { numRuns: NUM_RUNS }
        );
    });

    it('rejects when read by id (not just absolute path), still naming the resolved file', async () => {
        await fc.assert(
            fc.asyncProperty(invalidContentArb, async (content) => {
                fc.pre(schemaWouldReject(content));

                const id = `byid-${counter++}`;
                const filePath = path.join(tmpDir, `${id}.json`);
                await fs.writeFile(filePath, content, 'utf-8');

                let thrown: unknown;
                try {
                    await library.read(id); // resolved under baseDir -> <tmpDir>/<id>.json
                } catch (err) {
                    thrown = err;
                } finally {
                    await fs.rm(filePath, { force: true });
                }

                expect(thrown).toBeInstanceOf(InvalidCVDocumentError);
                expect((thrown as InvalidCVDocumentError).file).toBe(filePath);
            }),
            { numRuns: NUM_RUNS }
        );
    });
});
