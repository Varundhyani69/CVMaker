/**
 * CV_Library — local persistence for CV_Document JSON files (Electron main).
 *
 * Feature: latex-cv-optimizer (Task 8.2)
 * Requirements:
 *   2.1 persist each CV_Document as a JSON file conforming to the JSON Resume schema
 *   2.2 saving writes the JSON file to the CV_Library folder
 *   2.3 listing returns each saved CV_Document available for reloading
 *   2.4 selecting a saved CV_Document loads its content
 *   2.5 a file whose `resume` does not conform raises an error NAMING the file and
 *       leaves the current editing session intact (the caller keeps its state)
 *
 * Design ref: design.md → "CV_Library (Electron main)" and "CV_Document".
 *
 * Responsibilities: list / read / write `CV_Document` JSON files under a
 * `saved-cvs/` directory. `read` validates the loaded document (the whole
 * `CV_Document`, and in particular its `resume`) against the zod schemas in
 * `../../shared/cvDocumentSchema`; on any validation failure (or malformed JSON)
 * it throws {@link InvalidCVDocumentError}, which names the offending file. The
 * function only throws — it never mutates shared/in-memory state — so a caller
 * that catches the error simply retains its current session (Req 2.5).
 *
 * The library location is configurable (constructor `baseDir`) so tests can point
 * at a temp directory; the default is resolved lazily so importing this module
 * never requires Electron to be present.
 */

import { promises as fs } from "fs";
import * as path from "path";

import type { CVDocument } from "../../shared/cv-document";
import {
    safeParseCVDocument,
    safeParseJSONResume,
} from "../../shared/cvDocumentSchema";

/**
 * Thrown by {@link CVLibrary.read} when a CV_Document file cannot be parsed as
 * JSON, fails {@link CVDocumentSchema} validation, or carries a `resume` that
 * does not conform to {@link JSONResumeSchema}. The message and the {@link file}
 * property NAME the offending file so the UI can identify it (Req 2.5).
 */
export class InvalidCVDocumentError extends Error {
    /** Absolute path to the file that failed validation. */
    public readonly file: string;
    /** Human-readable detail of why validation failed (zod issues or parse error). */
    public readonly detail: string;
    /** Preserves an underlying error (e.g. JSON.parse / fs error) when present. */
    public readonly cause?: unknown;

    constructor(file: string, detail: string, cause?: unknown) {
        super(`Invalid CV_Document file "${file}": ${detail}`);
        this.name = "InvalidCVDocumentError";
        this.file = file;
        this.detail = detail;
        if (cause !== undefined) {
            this.cause = cause;
        }
        // Restore prototype chain for instanceof across transpilation targets.
        Object.setPrototypeOf(this, InvalidCVDocumentError.prototype);
    }
}

/** A single entry returned by {@link CVLibrary.list}. */
export interface CVLibraryEntry {
    /** The document id (from `meta.id`; falls back to the filename stem). */
    id: string;
    /** The library display name (from `meta.name`; may be empty). */
    name: string;
    /** Absolute path to the backing JSON file. */
    path: string;
    /** ISO-8601 last-updated timestamp from `meta.updatedAt`, when readable. */
    updatedAt?: string;
}

/** Options for constructing a {@link CVLibrary}. */
export interface CVLibraryOptions {
    /**
     * Directory holding the `*.json` documents. Defaults to {@link defaultLibraryDir}
     * resolved lazily on first use. Tests should pass a temp directory here.
     */
    baseDir?: string;
}

/**
 * Resolve the default `saved-cvs/` directory without importing Electron at module
 * load time. If running inside Electron, prefer `userData/saved-cvs`; otherwise
 * fall back to `<cwd>/saved-cvs`. The Electron lookup is done via a guarded
 * dynamic require so this module stays importable in plain Node test runners.
 */
export function defaultLibraryDir(): string {
    try {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const electron = require("electron") as
            | { app?: { getPath?: (name: string) => string } }
            | undefined;
        const userData = electron?.app?.getPath?.("userData");
        if (userData) {
            return path.join(userData, "saved-cvs");
        }
    } catch {
        // Electron not available (e.g. unit tests / CLI) — fall through.
    }
    return path.join(process.cwd(), "saved-cvs");
}

/** Summarize zod issues into a compact, file-naming-friendly string. */
function describeIssues(issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>): string {
    return issues
        .map((issue) => {
            const where = issue.path.length > 0 ? issue.path.join(".") : "(root)";
            return `${where}: ${issue.message}`;
        })
        .join("; ");
}

/**
 * The CV_Library: list / read / write `CV_Document` JSON files in a directory.
 *
 * All methods are async. `write` creates the directory if missing and stamps
 * `meta.updatedAt`. `read` validates and throws {@link InvalidCVDocumentError}
 * (naming the file) on any malformed/non-conforming input without mutating any
 * shared state.
 */
export class CVLibrary {
    private readonly _baseDir: string | undefined;

    constructor(options: CVLibraryOptions = {}) {
        this._baseDir = options.baseDir;
    }

    /** The resolved library directory (lazy default when none was supplied). */
    get baseDir(): string {
        return this._baseDir ?? defaultLibraryDir();
    }

    /** Build the on-disk path for a given document id. */
    private fileForId(id: string): string {
        return path.join(this.baseDir, `${id}.json`);
    }

    /** Ensure the library directory exists (idempotent). */
    private async ensureDir(): Promise<void> {
        await fs.mkdir(this.baseDir, { recursive: true });
    }

    /**
     * List the saved CV_Documents (Req 2.3). Enumerates `*.json` files in the
     * library directory and returns one {@link CVLibraryEntry} per file. Files
     * are read to recover `meta.id`/`name`/`updatedAt`; a file that cannot be
     * parsed still appears (id/name derived from the filename) so the library
     * view never silently drops files. Returns `[]` when the directory does not
     * exist yet. Results are sorted by `name` then `id` for stable ordering.
     */
    async list(): Promise<CVLibraryEntry[]> {
        let names: string[];
        try {
            names = await fs.readdir(this.baseDir);
        } catch (err: unknown) {
            if ((err as NodeJS.ErrnoException)?.code === "ENOENT") {
                return [];
            }
            throw err;
        }

        const jsonFiles = names.filter((n) => n.toLowerCase().endsWith(".json"));
        const entries: CVLibraryEntry[] = [];

        for (const fileName of jsonFiles) {
            const filePath = path.join(this.baseDir, fileName);
            const stem = path.basename(fileName, path.extname(fileName));
            let entry: CVLibraryEntry = { id: stem, name: "", path: filePath };
            try {
                const raw = await fs.readFile(filePath, "utf-8");
                const parsed = JSON.parse(raw) as Partial<CVDocument>;
                const meta = parsed?.meta;
                if (meta && typeof meta === "object") {
                    entry = {
                        id: typeof meta.id === "string" && meta.id ? meta.id : stem,
                        name: typeof meta.name === "string" ? meta.name : "",
                        path: filePath,
                        updatedAt:
                            typeof meta.updatedAt === "string" ? meta.updatedAt : undefined,
                    };
                }
            } catch {
                // Unparseable file: keep the filename-derived entry. read() will
                // surface the precise error if/when the user selects it.
            }
            entries.push(entry);
        }

        entries.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
        return entries;
    }

    /**
     * Resolve a document id OR a path to an absolute file path. A value that ends
     * in `.json` or contains a path separator is treated as a path; otherwise it
     * is treated as an id relative to {@link baseDir}.
     */
    private resolveTarget(idOrPath: string): string {
        const looksLikePath =
            idOrPath.toLowerCase().endsWith(".json") ||
            idOrPath.includes("/") ||
            idOrPath.includes("\\") ||
            path.isAbsolute(idOrPath);
        if (looksLikePath) {
            return path.isAbsolute(idOrPath)
                ? idOrPath
                : path.resolve(this.baseDir, idOrPath);
        }
        return this.fileForId(idOrPath);
    }

    /**
     * Load and validate a CV_Document by id or path (Req 2.4, 2.5).
     *
     * Steps: read the file, parse JSON, validate the whole document against
     * {@link CVDocumentSchema} AND its `resume` against {@link JSONResumeSchema}.
     * On any failure throws {@link InvalidCVDocumentError} naming the file. This
     * method has no side effects beyond reading the file, so a caller that
     * catches the error keeps its current editing session intact (Req 2.5).
     *
     * @param idOrPath - A document id (resolved under {@link baseDir}) or a file path.
     * @returns The validated {@link CVDocument}.
     * @throws {InvalidCVDocumentError} if the file is missing, not JSON, or invalid.
     */
    async read(idOrPath: string): Promise<CVDocument> {
        const filePath = this.resolveTarget(idOrPath);

        let raw: string;
        try {
            raw = await fs.readFile(filePath, "utf-8");
        } catch (err: unknown) {
            throw new InvalidCVDocumentError(
                filePath,
                `unable to read file (${(err as NodeJS.ErrnoException)?.code ?? "error"})`,
                err
            );
        }

        let json: unknown;
        try {
            json = JSON.parse(raw);
        } catch (err: unknown) {
            throw new InvalidCVDocumentError(
                filePath,
                `not valid JSON (${(err as Error)?.message ?? "parse error"})`,
                err
            );
        }

        // Validate the full CV_Document shape (resume + sections + meta).
        const docResult = safeParseCVDocument(json);
        if (!docResult.success) {
            throw new InvalidCVDocumentError(
                filePath,
                `does not conform to CV_Document schema — ${describeIssues(
                    docResult.error.issues
                )}`,
                docResult.error
            );
        }

        // Explicitly (re)validate the `resume` against the JSON Resume schema —
        // this is the contract the scorer/extractor depend on (Req 2.1, 2.5).
        const resumeResult = safeParseJSONResume(docResult.data.resume);
        if (!resumeResult.success) {
            throw new InvalidCVDocumentError(
                filePath,
                `resume does not conform to JSON Resume schema — ${describeIssues(
                    resumeResult.error.issues
                )}`,
                resumeResult.error
            );
        }

        return docResult.data;
    }

    /**
     * Persist a CV_Document as pretty-printed UTF-8 JSON (Req 2.1, 2.2).
     *
     * Creates the library directory if missing, stamps `meta.updatedAt` with the
     * current time, and writes to `<baseDir>/<meta.id>.json`. The input is not
     * mutated; the stamped document is what gets written and returned.
     *
     * @param doc - The document to persist.
     * @returns The written document (with the refreshed `meta.updatedAt`) and its path.
     */
    async write(doc: CVDocument): Promise<{ document: CVDocument; path: string }> {
        if (!doc?.meta?.id) {
            throw new Error("CVLibrary.write: document is missing meta.id");
        }

        const stamped: CVDocument = {
            ...doc,
            meta: { ...doc.meta, updatedAt: new Date().toISOString() },
        };

        await this.ensureDir();
        const filePath = this.fileForId(stamped.meta.id);
        const serialized = JSON.stringify(stamped, null, 2);
        await fs.writeFile(filePath, serialized, "utf-8");

        return { document: stamped, path: filePath };
    }

    /**
     * Delete a saved CV_Document by id or path. Resolves the same way as
     * {@link read} ({@link resolveTarget}), then removes the backing JSON file.
     * Idempotent: if the file is already gone this does NOT throw (uses
     * `force`), so deleting a never-saved / already-deleted session is a no-op.
     *
     * @param idOrPath - A document id (resolved under {@link baseDir}) or a file path.
     */
    async delete(idOrPath: string): Promise<void> {
        const filePath = this.resolveTarget(idOrPath);
        await fs.rm(filePath, { force: true });
    }
}

/* ────────────────────────────────────────────────────────────────────────────
 * Module-level convenience API (uses a default library bound to the default dir)
 * ──────────────────────────────────────────────────────────────────────────── */

let _defaultLibrary: CVLibrary | undefined;

/** The lazily-created default {@link CVLibrary} (bound to {@link defaultLibraryDir}). */
export function getDefaultLibrary(): CVLibrary {
    if (!_defaultLibrary) {
        _defaultLibrary = new CVLibrary();
    }
    return _defaultLibrary;
}

/** List documents in the default library. See {@link CVLibrary.list}. */
export function listCVDocuments(): Promise<CVLibraryEntry[]> {
    return getDefaultLibrary().list();
}

/** Read a document from the default library. See {@link CVLibrary.read}. */
export function readCVDocument(idOrPath: string): Promise<CVDocument> {
    return getDefaultLibrary().read(idOrPath);
}

/** Write a document to the default library. See {@link CVLibrary.write}. */
export function writeCVDocument(
    doc: CVDocument
): Promise<{ document: CVDocument; path: string }> {
    return getDefaultLibrary().write(doc);
}
