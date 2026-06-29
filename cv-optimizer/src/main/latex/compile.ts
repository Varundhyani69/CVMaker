/**
 * XeLaTeX compile + PDF export for the LaTeX_Renderer (Task 7.5).
 *
 * Feature: latex-cv-optimizer.
 * Requirements:
 *   1.3 — invoke the locally installed XeLaTeX engine to render the CV_Template.
 *   1.6 — IF the XeLaTeX engine is not available, surface an error identifying
 *         the missing engine (and DO NOT attempt to compile).
 *   3.4 — produce a PDF of the current CV_Document rendered through the template.
 *   3.5 — IF the compile fails, surface the captured compilation log so the
 *         caller can show it and RETAIN the last successfully rendered preview.
 *
 * Design: "LaTeX_Renderer (Electron main)" + the Error Handling table:
 *   | XeLaTeX missing | `which xelatex` / configured path fails |
 *     `MissingXeLaTeXError`, message names the engine; no compile attempted | 1.6 |
 *   | Compile error   | non-zero `xelatex` exit |
 *     show captured log; retain last-good preview | 3.5 |
 *
 * This module runs in the Electron MAIN process (Node), so it shells out to the
 * system `xelatex` via `child_process`. It is intentionally dependency-light:
 * only Node built-ins (`child_process`, `fs`, `os`, `path`) are used.
 *
 * The compile step writes the `.tex` source into a unique temp directory under
 * `os.tmpdir()`, runs `xelatex -interaction=nonstopmode -halt-on-error` in that
 * directory, and (on success) reads back the produced PDF bytes. Temp files are
 * cleaned up afterwards by default; the PDF bytes are read into memory BEFORE
 * cleanup so the caller always receives them.
 *
 * @module main/latex/compile
 */

import { execFile, type ExecFileException } from "node:child_process";
import { promises as fs } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { CVDocument } from "../../shared/cv-document";
import { renderCVDocumentToLatex } from "./template";

/* ────────────────────────────────────────────────────────────────────────────
 * Structured errors
 * ──────────────────────────────────────────────────────────────────────────── */

/**
 * Raised when the XeLaTeX engine cannot be found / executed on the local system
 * (Req 1.6). No compile is attempted when this is raised. The message names the
 * engine binary that was looked for so the renderer can surface it directly.
 */
export class MissingXeLaTeXError extends Error {
    /** The engine binary name / path that was probed (e.g. `"xelatex"`). */
    readonly engine: string;
    /** The underlying spawn error code, when available (e.g. `"ENOENT"`). */
    readonly cause?: string;

    constructor(engine: string, cause?: string) {
        super(
            `XeLaTeX engine not found: could not run "${engine}". ` +
            `Install TeX Live / MiKTeX (with the xelatex engine) and ensure it is on PATH, ` +
            `or pass an explicit xelatexPath.` +
            (cause ? ` (cause: ${cause})` : "")
        );
        this.name = "MissingXeLaTeXError";
        this.engine = engine;
        this.cause = cause;
        // Restore prototype chain for `instanceof` across transpile targets.
        Object.setPrototypeOf(this, MissingXeLaTeXError.prototype);
    }
}

/**
 * Raised when `xelatex` runs but exits non-zero (a compile failure, Req 3.5).
 * Carries the captured compilation `log` (the `.log` file content when present,
 * otherwise the captured stdout/stderr) so the caller can display it and KEEP
 * the last successfully rendered preview.
 */
export class CompileError extends Error {
    /** The captured XeLaTeX log (`.log` file if present, else stdout+stderr). */
    readonly log: string;
    /** The process exit code, when available. */
    readonly exitCode: number | null;
    /** True when the process was killed (e.g. timed out). */
    readonly timedOut: boolean;

    constructor(
        message: string,
        log: string,
        exitCode: number | null = null,
        timedOut = false
    ) {
        super(message);
        this.name = "CompileError";
        this.log = log;
        this.exitCode = exitCode;
        this.timedOut = timedOut;
        Object.setPrototypeOf(this, CompileError.prototype);
    }
}

/* ────────────────────────────────────────────────────────────────────────────
 * Options & results
 * ──────────────────────────────────────────────────────────────────────────── */

/** Default XeLaTeX engine binary name (resolved on PATH). */
const DEFAULT_ENGINE = "xelatex";
/** Default job name (so the produced file is `<jobName>.pdf`). */
const DEFAULT_JOB_NAME = "cv";
/** Default per-pass timeout. XeLaTeX + fontspec can be slow on a cold cache. */
const DEFAULT_TIMEOUT_MS = 120_000;
/** Generous output buffer for the (verbose) XeLaTeX stdout. */
const MAX_BUFFER = 16 * 1024 * 1024;

/** Options shared by detection and compilation. */
export interface XeLaTeXEngineOptions {
    /** Path or name of the xelatex binary. Defaults to `"xelatex"` (PATH). */
    xelatexPath?: string;
    /** Per-invocation timeout in milliseconds. Defaults to 120000. */
    timeoutMs?: number;
}

/** Options for {@link compileLatexToPdf}. */
export interface CompileOptions extends XeLaTeXEngineOptions {
    /**
     * Number of XeLaTeX passes to run. A single-page CV needs only one pass; a
     * second pass can be requested when cross-references/TOC need resolving.
     * Defaults to 1. Values < 1 are treated as 1.
     */
    passes?: number;
    /** Base job name; the PDF is `<jobName>.pdf`. Defaults to `"cv"`. */
    jobName?: string;
    /**
     * When provided, the produced PDF is copied to this absolute path and that
     * path is returned as `pdfPath` (the temp dir is still cleaned up).
     */
    outPath?: string;
    /**
     * Keep the temp working directory (and its `.tex`/`.log`/`.pdf`) instead of
     * deleting it. Useful for debugging. Defaults to false.
     */
    keepTempDir?: boolean;
    /**
     * Skip the pre-compile engine-availability probe. The probe (Req 1.6) is on
     * by default; disable it only when availability was already verified.
     */
    skipDetect?: boolean;
}

/** Result of a successful {@link compileLatexToPdf}. */
export interface CompileResult {
    /** The produced PDF as raw bytes (always populated on success). */
    pdfBytes: Buffer;
    /**
     * A path to a persisted PDF when one survives the call: the `outPath` if
     * given, otherwise the temp-dir PDF path when `keepTempDir` is set. `null`
     * when the PDF exists only as in-memory `pdfBytes`.
     */
    pdfPath: string | null;
    /** The captured XeLaTeX log from the final pass. */
    log: string;
    /** The number of passes actually run. */
    passes: number;
    /**
     * The exit code of the final XeLaTeX pass. Note a non-zero code can still
     * accompany a successful result (a valid PDF was produced) when the engine
     * reports a benign environment warning; inspect {@link CompileResult.log}.
     */
    exitCode: number | null;
    /**
     * Page count parsed from the XeLaTeX log line
     * `Output written on <job>.pdf (<n> pages, ...)`. `null` when the log did not
     * carry a parseable count. A soft one-page guardrail signal for the UI.
     */
    pageCount: number | null;
}

/* ────────────────────────────────────────────────────────────────────────────
 * Internal: run one xelatex invocation as a promise
 * ──────────────────────────────────────────────────────────────────────────── */

interface RunOutcome {
    code: number | null;
    stdout: string;
    stderr: string;
    timedOut: boolean;
    /** A spawn error (e.g. ENOENT) when the binary could not be executed. */
    spawnError?: ExecFileException;
}

/**
 * Coerce a spawn error code (`string | number | null | undefined`) into the
 * `string | undefined` shape {@link MissingXeLaTeXError} expects for `cause`.
 */
function normalizeCode(code: string | number | null | undefined): string | undefined {
    return code == null ? undefined : String(code);
}

/**
 * Run a command via `execFile`, resolving with the captured outcome rather than
 * rejecting on non-zero exit (we want the log either way). Only resolves with a
 * `spawnError` when the process could not be started at all.
 */
function run(
    file: string,
    args: string[],
    options: { cwd?: string; timeoutMs?: number }
): Promise<RunOutcome> {
    return new Promise((resolve) => {
        execFile(
            file,
            args,
            {
                cwd: options.cwd,
                timeout: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
                maxBuffer: MAX_BUFFER,
                windowsHide: true,
            },
            (error: ExecFileException | null, stdout, stderr) => {
                const out = stdout?.toString() ?? "";
                const err = stderr?.toString() ?? "";
                if (error) {
                    // ENOENT / EACCES → the binary could not be executed at all.
                    if (error.code === "ENOENT" || error.code === "EACCES") {
                        resolve({ code: null, stdout: out, stderr: err, timedOut: false, spawnError: error });
                        return;
                    }
                    const timedOut = Boolean(error.killed) || error.signal === "SIGTERM";
                    const code = typeof error.code === "number" ? error.code : null;
                    resolve({ code, stdout: out, stderr: err, timedOut });
                    return;
                }
                resolve({ code: 0, stdout: out, stderr: err, timedOut: false });
            }
        );
    });
}

/* ────────────────────────────────────────────────────────────────────────────
 * Engine detection (Req 1.6)
 * ──────────────────────────────────────────────────────────────────────────── */

/**
 * Probe XeLaTeX availability by running `<engine> --version`.
 *
 * @returns `true` when the engine ran successfully.
 * @throws {MissingXeLaTeXError} when the engine binary cannot be executed
 *   (ENOENT/EACCES) or reports an error exit. Per Req 1.6 callers should treat
 *   a thrown error as "do not attempt to compile".
 */
export async function detectXeLaTeX(options: XeLaTeXEngineOptions = {}): Promise<true> {
    const engine = options.xelatexPath ?? DEFAULT_ENGINE;
    const outcome = await run(engine, ["--version"], { timeoutMs: options.timeoutMs ?? 15_000 });
    if (outcome.spawnError) {
        throw new MissingXeLaTeXError(engine, normalizeCode(outcome.spawnError.code));
    }
    if (outcome.code !== 0) {
        throw new MissingXeLaTeXError(
            engine,
            outcome.code === null ? "no exit code" : `exit ${outcome.code}`
        );
    }
    return true;
}

/**
 * Non-throwing convenience wrapper around {@link detectXeLaTeX}.
 *
 * @returns `true` when the engine is available, `false` otherwise.
 */
export async function isXeLaTeXAvailable(options: XeLaTeXEngineOptions = {}): Promise<boolean> {
    try {
        await detectXeLaTeX(options);
        return true;
    } catch {
        return false;
    }
}

/* ────────────────────────────────────────────────────────────────────────────
 * Compile
 * ──────────────────────────────────────────────────────────────────────────── */

/** Read the `.log` file if it exists; fall back to the provided stdout/stderr. */
async function readLog(dir: string, jobName: string, fallback: string): Promise<string> {
    const logPath = path.join(dir, `${jobName}.log`);
    try {
        return await fs.readFile(logPath, "utf8");
    } catch {
        return fallback;
    }
}

/**
 * Parse the page count from a XeLaTeX log. The engine emits a line like
 * `Output written on cv.pdf (1 page, 12345 bytes)` (or `(3 pages, ...)`); this
 * extracts the leading integer. Returns `null` when no such line is present.
 */
export function parsePageCountFromLog(log: string): number | null {
    const match = log.match(/Output written on .*?\((\d+) pages?/);
    if (!match) {
        return null;
    }
    const count = Number.parseInt(match[1], 10);
    return Number.isFinite(count) ? count : null;
}

/** A valid PDF begins with the `%PDF` magic bytes. */
function startsWithPdfMagic(bytes: Buffer): boolean {
    return bytes.length >= 4 && bytes.subarray(0, 4).toString("latin1") === "%PDF";
}

/** True when `pdfPath` exists and looks like a real PDF (has the `%PDF` magic). */
async function isValidPdfFile(pdfPath: string): Promise<boolean> {
    return (await readPdfIfValid(pdfPath)) !== null;
}

/**
 * Read a PDF file and return its bytes only when it exists AND begins with the
 * `%PDF` magic; otherwise return `null`. Used to decide compile success/failure
 * independently of the engine's (sometimes spurious) exit code.
 */
async function readPdfIfValid(pdfPath: string): Promise<Buffer | null> {
    try {
        const bytes = await fs.readFile(pdfPath);
        return startsWithPdfMagic(bytes) ? bytes : null;
    } catch {
        return null;
    }
}

/**
 * Compile `.tex` source to a PDF with XeLaTeX.
 *
 * Workflow:
 *   1. (Unless `skipDetect`) probe engine availability first; absence →
 *      {@link MissingXeLaTeXError} and NO compile attempt (Req 1.6).
 *   2. Write the source to a unique temp dir under `os.tmpdir()`.
 *   3. Run `xelatex -interaction=nonstopmode -halt-on-error -jobname=<job>` in
 *      that dir, `passes` times (default 1).
 *   4. On success, read back the PDF bytes (and optionally copy to `outPath`).
 *   5. On non-zero exit, throw {@link CompileError} carrying the captured log so
 *      the caller can display it and keep the last-good preview (Req 3.5).
 *   6. Clean up the temp dir (unless `keepTempDir`); PDF bytes are read first.
 *
 * @param texSource - Complete `.tex` document source.
 * @param options - {@link CompileOptions}.
 * @returns {@link CompileResult} with the PDF bytes (and a path when persisted).
 */
export async function compileLatexToPdf(
    texSource: string,
    options: CompileOptions = {}
): Promise<CompileResult> {
    const engine = options.xelatexPath ?? DEFAULT_ENGINE;
    const jobName = options.jobName ?? DEFAULT_JOB_NAME;
    const passes = Math.max(1, Math.floor(options.passes ?? 1));
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

    // 1. Detect engine BEFORE touching the filesystem / attempting a compile.
    if (!options.skipDetect) {
        await detectXeLaTeX({ xelatexPath: engine, timeoutMs });
    }

    // 2. Unique temp working directory.
    const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "cv-latex-"));
    const texPath = path.join(workDir, `${jobName}.tex`);
    const pdfTempPath = path.join(workDir, `${jobName}.pdf`);

    try {
        await fs.writeFile(texPath, texSource, "utf8");

        const args = [
            "-interaction=nonstopmode",
            "-halt-on-error",
            `-jobname=${jobName}`,
            `${jobName}.tex`,
        ];

        let lastOutcome: RunOutcome | null = null;
        for (let pass = 0; pass < passes; pass += 1) {
            lastOutcome = await run(engine, args, { cwd: workDir, timeoutMs });

            // The binary could vanish between detection and run — treat as missing.
            if (lastOutcome.spawnError) {
                throw new MissingXeLaTeXError(engine, normalizeCode(lastOutcome.spawnError.code));
            }

            // A non-zero exit is only a genuine failure when NO valid PDF was
            // produced. Some engines (notably MiKTeX) exit non-zero for benign
            // environment nags (e.g. "you have not checked for updates") even
            // after writing a perfectly good PDF. In that case keep going so any
            // remaining reference-resolving passes still run; on a true failure
            // (broken .tex, halt-on-error, no PDF) stop early to surface the log.
            if (lastOutcome.code !== 0 && !(await isValidPdfFile(pdfTempPath))) {
                break;
            }
        }

        const captured = lastOutcome
            ? `${lastOutcome.stdout}\n${lastOutcome.stderr}`.trim()
            : "";
        const log = await readLog(workDir, jobName, captured);

        // Success is defined by a VALID PDF being produced (Req 3.4), not solely
        // by the exit code — see the nag note above. Only when no usable PDF
        // exists is this a compile failure (Req 3.5): surface the captured log so
        // the caller can show it and retain the last-good preview.
        const pdfBytes = await readPdfIfValid(pdfTempPath);
        if (!pdfBytes) {
            const reason = lastOutcome?.timedOut
                ? `XeLaTeX timed out after ${timeoutMs}ms`
                : `XeLaTeX exited with code ${lastOutcome?.code ?? "unknown"} and produced no usable PDF`;
            throw new CompileError(
                `LaTeX compilation failed: ${reason}.`,
                log,
                lastOutcome?.code ?? null,
                Boolean(lastOutcome?.timedOut)
            );
        }

        // Optionally persist the PDF to a caller-provided path.
        let pdfPath: string | null = null;
        if (options.outPath) {
            await fs.mkdir(path.dirname(options.outPath), { recursive: true });
            await fs.writeFile(options.outPath, new Uint8Array(pdfBytes));
            pdfPath = options.outPath;
        } else if (options.keepTempDir) {
            pdfPath = pdfTempPath;
        }

        return { pdfBytes, pdfPath, log, passes, exitCode: lastOutcome?.code ?? null, pageCount: parsePageCountFromLog(log) };
    } finally {
        if (!options.keepTempDir) {
            await fs.rm(workDir, { recursive: true, force: true }).catch(() => {
                /* best-effort cleanup; ignore failures */
            });
        }
    }
}

/* ────────────────────────────────────────────────────────────────────────────
 * Convenience: CV_Document → PDF
 * ──────────────────────────────────────────────────────────────────────────── */

/**
 * Compose {@link renderCVDocumentToLatex} + {@link compileLatexToPdf}: render a
 * {@link CVDocument} to `.tex` and compile it straight to a PDF.
 *
 * @param doc - The CV_Document to render and compile.
 * @param options - {@link CompileOptions} forwarded to {@link compileLatexToPdf}.
 * @returns {@link CompileResult} for the rendered document.
 */
export async function renderCVDocumentToPdf(
    doc: CVDocument,
    options: CompileOptions = {}
): Promise<CompileResult> {
    const texSource = renderCVDocumentToLatex(doc);
    return compileLatexToPdf(texSource, options);
}
