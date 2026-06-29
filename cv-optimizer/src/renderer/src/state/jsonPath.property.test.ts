/**
 * Property-based test for field editing by JSON path (Task 10.3).
 *
 * Feature: latex-cv-optimizer, Property 4: Field edits update the model at the
 * edited path.
 *
 * For any CV_Document (modeled here as an arbitrary nested JSON object), any
 * editable field path, and any valid value, applying that edit via
 * {@link setAtPath}:
 *   (a) updates the document at EXACTLY that path — `getAtPath(next, path)`
 *       deep-equals the written value, and
 *   (b) leaves ALL OTHER fields unchanged — every path in the original document
 *       that is not on the edited path's branch (neither an ancestor nor a
 *       descendant of it) reads back identically.
 *
 * Validates: Requirements 3.2
 *
 * Generator notes:
 *   - Documents are arbitrary nested objects with letter-only keys (never
 *     all-digit keys, which `parsePath` would coerce to array indices and so
 *     change a path's meaning) and scalar / array / object leaves.
 *   - Edit paths are drawn from the document's own structure so they are
 *     type-consistent with it: REPLACE any existing node, or EXTEND a container
 *     with a type-matching segment (a string key for objects, a numeric index
 *     for arrays). Mismatched extensions (e.g. a string key onto an array) would
 *     legitimately replace the whole container and so are intentionally excluded
 *     — they fall outside the "edit one field" contract under test.
 */

import { describe, it, expect } from "vitest";
import fc from "fast-check";

import { setAtPath, getAtPath, type PathSegment } from "./jsonPath";

/* ────────────────────────────────────────────────────────────────────────────
 * Path helpers (local to the test — not part of the module under test).
 * ──────────────────────────────────────────────────────────────────────────── */

type NodeType = "object" | "array" | "scalar";

function nodeType(node: unknown): NodeType {
    if (Array.isArray(node)) return "array";
    if (node !== null && typeof node === "object") return "object";
    return "scalar";
}

/** Every path (to every node, container or scalar) reachable in `node`. */
function allPaths(node: unknown, prefix: PathSegment[] = []): PathSegment[][] {
    const out: PathSegment[][] = [prefix];
    if (Array.isArray(node)) {
        node.forEach((child, i) => out.push(...allPaths(child, [...prefix, i])));
    } else if (node !== null && typeof node === "object") {
        for (const key of Object.keys(node as Record<string, unknown>)) {
            out.push(...allPaths((node as Record<string, unknown>)[key], [...prefix, key]));
        }
    }
    return out;
}

/** Every node path paired with its container/scalar type. */
function collectNodes(root: unknown): { path: PathSegment[]; type: NodeType }[] {
    return allPaths(root).map((path) => ({ path, type: nodeType(getAtPath(root, path)) }));
}

/** True when `a` is a (non-strict) prefix of `b`. */
function isPrefix(a: PathSegment[], b: PathSegment[]): boolean {
    return a.length <= b.length && a.every((seg, i) => seg === b[i]);
}

/** True when the two paths lie on the same branch (one is a prefix of the other). */
function onSameBranch(a: PathSegment[], b: PathSegment[]): boolean {
    return isPrefix(a, b) || isPrefix(b, a);
}

/* ────────────────────────────────────────────────────────────────────────────
 * Generators.
 * ──────────────────────────────────────────────────────────────────────────── */

/** Letter-only keys: never all-digit, so a key is never read as an array index. */
const keyArb: fc.Arbitrary<string> = fc
    .array(fc.constantFrom("a", "b", "c", "d", "e"), { minLength: 1, maxLength: 3 })
    .map((chars) => chars.join(""));

/** A JSON-ish scalar leaf. */
const leafArb = fc.oneof(
    fc.string({ maxLength: 8 }),
    fc.integer(),
    fc.boolean(),
    fc.constant(null)
);

/** An arbitrary JSON value: scalar, array, or object (bounded depth). */
const jsonValueArb: fc.Arbitrary<unknown> = fc.letrec((tie) => ({
    value: fc.oneof(
        { maxDepth: 2 },
        leafArb,
        fc.array(tie("value"), { maxLength: 3 }),
        fc.dictionary(keyArb, tie("value"), { maxKeys: 3, noNullPrototype: true })
    ),
})).value;

/** An arbitrary document: a non-empty nested object (like a CV_Document root). */
const documentArb = fc.dictionary(keyArb, jsonValueArb, {
    minKeys: 1,
    maxKeys: 4,
    noNullPrototype: true,
});

/**
 * A (document, editPath) pair where `editPath` is type-consistent with the
 * document: either an existing node path (replace) or a type-matching extension
 * of an existing container (new/overwriting leaf).
 */
const documentAndPathArb = documentArb.chain((document) => {
    const options: fc.Arbitrary<PathSegment[]>[] = [];
    for (const { path, type } of collectNodes(document)) {
        // Replace the value at any existing node path.
        options.push(fc.constant(path));
        // Extend a container with a type-matching segment.
        if (type === "object") {
            options.push(keyArb.map((key) => [...path, key]));
        } else if (type === "array") {
            options.push(fc.nat({ max: 6 }).map((index) => [...path, index]));
        }
    }
    return fc.tuple(fc.constant(document), fc.oneof(...options));
});

/* ────────────────────────────────────────────────────────────────────────────
 * Test.
 * ──────────────────────────────────────────────────────────────────────────── */

describe("Feature: latex-cv-optimizer, Property 4: Field edits update the model at the edited path", () => {
    // Validates: Requirements 3.2
    it("edits exactly the target path and leaves all other fields unchanged", () => {
        fc.assert(
            fc.property(documentAndPathArb, jsonValueArb, ([document, editPath], value) => {
                const next = setAtPath(document, editPath, value);

                // (a) The edited path now holds exactly the written value.
                expect(getAtPath(next, editPath)).toStrictEqual(value);

                // (b) Every field NOT on the edited branch is unchanged.
                for (const path of allPaths(document)) {
                    if (!onSameBranch(path, editPath)) {
                        expect(getAtPath(next, path)).toStrictEqual(getAtPath(document, path));
                    }
                }
            }),
            { numRuns: 100 }
        );
    });

    // Validates: Requirements 3.2
    it("does not mutate the input document", () => {
        fc.assert(
            fc.property(documentAndPathArb, jsonValueArb, ([document, editPath], value) => {
                const snapshot = structuredClone(document);
                setAtPath(document, editPath, value);
                expect(document).toStrictEqual(snapshot);
            }),
            { numRuns: 100 }
        );
    });
});
