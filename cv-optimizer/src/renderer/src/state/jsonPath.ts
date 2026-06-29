/**
 * Pure JSON-path field editing for the CV_Document (Task 10.2).
 *
 * Feature: latex-cv-optimizer. Requirements: 3.2.
 *
 * The CV_Builder edits a single authoritative {@link CVDocument} held by
 * {@link module:renderer/state/useCVDocument}. Every form field maps to a JSON
 * path into that document (e.g. `resume.basics.email`, or the array form
 * `["resume", "projects", 0, "name"]`). This module provides the pure seam that
 * turns a (path, value) pair into an immutable update that changes ONLY the
 * value at that exact path and leaves every other field — and every untouched
 * branch's object identity — unchanged (Req 3.2).
 *
 * This is the function Property 4 (task 10.3, "Field edits update the model at
 * the edited path") exercises, so it is deliberately exported, pure, and free of
 * any React/DOM dependency.
 *
 * Design notes:
 *   - Immutability via structural sharing: only the containers along the edited
 *     path are cloned; sibling branches keep their original references. This is
 *     what makes "leaves all other fields unchanged" observable by identity, and
 *     keeps React re-renders cheap.
 *   - Missing intermediate containers are created on demand, choosing an array
 *     when the next segment is a numeric index and an object otherwise, so an
 *     edit to a not-yet-present path (e.g. the first email on an empty `basics`)
 *     just works.
 *
 * @module renderer/state/jsonPath
 */

/** A single step in a JSON path: an object key (string) or an array index (number). */
export type PathSegment = string | number;

/** A normalized JSON path: an ordered list of {@link PathSegment}s. */
export type JSONPath = ReadonlyArray<PathSegment>;

/** A path accepted by the public API: either a normalized array or a dotted/bracket string. */
export type PathInput = string | JSONPath;

/**
 * Normalize a {@link PathInput} into an array of {@link PathSegment}s.
 *
 * Array input is returned segment-for-segment (numbers stay numbers). String
 * input is parsed supporting both dotted and bracket notation, so all of the
 * following resolve to the same path `["resume", "projects", 0, "name"]`:
 *   - `"resume.projects[0].name"`
 *   - `"resume.projects.0.name"`
 *
 * Any path segment that is a run of digits becomes a numeric index. Empty
 * segments (from leading dots or `[]`) are skipped. Pure: never mutates input.
 *
 * @param path - The path to normalize.
 * @returns The normalized segment list (a fresh array).
 */
export function parsePath(path: PathInput): PathSegment[] {
    if (Array.isArray(path)) {
        return path.map((segment) =>
            typeof segment === "string" && /^\d+$/.test(segment) ? Number(segment) : segment
        );
    }

    const segments: PathSegment[] = [];
    // Match any run of characters that is not a separator (`.`) or bracket.
    const tokenPattern = /[^.[\]]+/g;
    let match: RegExpExecArray | null;
    while ((match = tokenPattern.exec(path as string)) !== null) {
        const token = match[0];
        segments.push(/^\d+$/.test(token) ? Number(token) : token);
    }
    return segments;
}

/**
 * Clone (or create) the container that should hold `key`, preserving existing
 * data via structural sharing.
 *
 * - If `key` is a numeric index, return a shallow copy of `node` when it is an
 *   array, otherwise a fresh empty array.
 * - If `key` is a string, return a shallow copy of `node` when it is a plain
 *   object, otherwise a fresh empty object.
 */
function cloneOrCreateContainer(
    node: unknown,
    key: PathSegment
): Record<string, unknown> | unknown[] {
    if (typeof key === "number") {
        return Array.isArray(node) ? node.slice() : [];
    }
    if (node !== null && typeof node === "object" && !Array.isArray(node)) {
        return { ...(node as Record<string, unknown>) };
    }
    return {};
}

/** Recursive immutable set: clones the node at `index` and recurses into the child. */
function setRecursive(node: unknown, segments: JSONPath, index: number, value: unknown): unknown {
    const key = segments[index];
    const container = cloneOrCreateContainer(node, key);

    if (index === segments.length - 1) {
        // Leaf: assign the new value at the final segment.
        (container as Record<PathSegment, unknown>)[key] = value;
        return container;
    }

    const child = (container as Record<PathSegment, unknown>)[key];
    (container as Record<PathSegment, unknown>)[key] = setRecursive(
        child,
        segments,
        index + 1,
        value
    );
    return container;
}

/**
 * Immutably set `value` at `path` within `root`, returning a NEW root.
 *
 * Only the value at exactly `path` is changed; all other fields are left
 * unchanged and untouched branches keep their original object identity (Req 3.2).
 * Intermediate containers that do not exist are created (array for a numeric
 * next-segment, object otherwise). An empty path replaces the root entirely.
 * Pure: `root` and its nested objects/arrays are never mutated.
 *
 * @typeParam T - The shape of the root value (e.g. {@link CVDocument}).
 * @param root - The value to update.
 * @param path - The JSON path to the field to set (string or segment array).
 * @param value - The new value to place at `path`.
 * @returns A new root with the edit applied.
 */
export function setAtPath<T>(root: T, path: PathInput, value: unknown): T {
    const segments = parsePath(path);
    if (segments.length === 0) {
        return value as T;
    }
    return setRecursive(root, segments, 0, value) as T;
}

/**
 * Read the value at `path` within `root`, or `undefined` if any segment along
 * the way is missing. Pure; does not mutate `root`. Useful for verifying an edit
 * landed at exactly the intended path.
 *
 * @param root - The value to read from.
 * @param path - The JSON path to read (string or segment array).
 * @returns The value at `path`, or `undefined` if the path does not resolve.
 */
export function getAtPath(root: unknown, path: PathInput): unknown {
    const segments = parsePath(path);
    let node: unknown = root;
    for (const key of segments) {
        if (node === null || typeof node !== "object") {
            return undefined;
        }
        node = (node as Record<PathSegment, unknown>)[key];
    }
    return node;
}
