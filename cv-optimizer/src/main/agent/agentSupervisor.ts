/**
 * AgentSupervisor — spawns and supervises the local Python Agent_Service
 * (Electron main, Task 6.2).
 *
 * Feature: latex-cv-optimizer.
 * Requirements:
 *   - 1.2 — on startup the Optimizer_App launches the Agent_Service as a local
 *     subprocess and only proceeds once it is reachable/ready.
 *   - 1.7 — if the Agent_Service fails to start, surface a structured error
 *     identifying the startup failure (forwarded to the renderer by index.ts).
 * Design: design.md → "AgentSupervisor (Electron main)". Responsibilities:
 *   spawn the Python FastAPI service as a child process, read its
 *   `agent_ready` stdout handshake (port + token), poll `GET /health` (with the
 *   token) until ready within a timeout, expose the resolved baseURL + token to
 *   the IPC handlers via {@link setAgentConfig}, and terminate the child on app
 *   quit. Startup failure (non-zero/early exit, handshake never seen, health
 *   never ready, or a missing interpreter) → {@link AgentStartupError}.
 *
 * Testability: spawning, handshake parsing, and health polling are factored
 * into this class with INJECTABLE `spawn` and `fetch` (plus an injectable
 * interpreter path/args), so task 6.3 can drive the full lifecycle without a
 * real Electron app or a real Python process. This module deliberately does NOT
 * import `electron` — the app wiring lives in `src/main/index.ts`.
 *
 * @module main/agent/agentSupervisor
 */

import { spawn as nodeSpawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";

import { setAgentConfig, type AgentConfig } from "./agentClient";

/* ────────────────────────────────────────────────────────────────────────────
 * Errors
 * ──────────────────────────────────────────────────────────────────────────── */

/** Discriminates the way Agent_Service startup failed, for the renderer/UI. */
export type AgentStartupFailureReason =
    /** The interpreter binary was not found (spawn `ENOENT`). */
    | "interpreter_missing"
    /** The child process exited (or could not run) before becoming ready. */
    | "process_exited"
    /** No `agent_ready` handshake line was seen before the timeout. */
    | "handshake_timeout"
    /** The handshake arrived but `GET /health` never reported ready in time. */
    | "health_timeout"
    /** A low-level spawn error other than ENOENT. */
    | "spawn_error";

/**
 * Structured error surfaced when the Agent_Service cannot be started or made
 * ready (Requirement 1.7). Carries a machine-readable {@link reason} plus the
 * captured tail of the child's stderr/stdout so the renderer can show a clear,
 * actionable message instead of a raw stack trace.
 */
export class AgentStartupError extends Error {
    public readonly reason: AgentStartupFailureReason;
    /** Process exit code, when the failure was an exit. */
    public readonly exitCode: number | null;
    /** A short tail of captured stderr/stdout to aid diagnosis. */
    public readonly details: string;

    constructor(
        reason: AgentStartupFailureReason,
        message: string,
        options: { exitCode?: number | null; details?: string } = {}
    ) {
        super(message);
        this.name = "AgentStartupError";
        this.reason = reason;
        this.exitCode = options.exitCode ?? null;
        this.details = options.details ?? "";
        Object.setPrototypeOf(this, AgentStartupError.prototype);
    }

    /** A plain, serializable shape safe to send across the IPC boundary. */
    toPayload(): AgentStartupErrorPayload {
        return {
            name: "AgentStartupError",
            reason: this.reason,
            message: this.message,
            exitCode: this.exitCode,
            details: this.details,
        };
    }
}

/** Serializable {@link AgentStartupError} shape sent to the renderer (Req 1.7). */
export interface AgentStartupErrorPayload {
    name: "AgentStartupError";
    reason: AgentStartupFailureReason;
    message: string;
    exitCode: number | null;
    details: string;
}

/* ────────────────────────────────────────────────────────────────────────────
 * Injectable seams (so task 6.3 can test without real Electron/Python)
 * ──────────────────────────────────────────────────────────────────────────── */

/** The minimal child-process surface the supervisor relies on. */
export interface SupervisedProcess {
    readonly pid?: number;
    readonly stdout: NodeJS.ReadableStream | null;
    readonly stderr: NodeJS.ReadableStream | null;
    once(event: "error", listener: (err: NodeJS.ErrnoException) => void): void;
    once(
        event: "exit",
        listener: (code: number | null, signal: NodeJS.Signals | null) => void
    ): void;
    kill(signal?: NodeJS.Signals | number): boolean;
    readonly killed?: boolean;
}

/** Injectable spawn function (defaults to `child_process.spawn`). */
export type SpawnFn = (
    command: string,
    args: readonly string[],
    options: { cwd: string; env?: NodeJS.ProcessEnv }
) => SupervisedProcess;

/** The minimal response shape the supervisor reads from a health probe. */
export interface HealthResponse {
    readonly ok: boolean;
    readonly status: number;
    json(): Promise<unknown>;
    text(): Promise<string>;
}

/** Injectable fetch function used for the `/health` poll (defaults to global `fetch`). */
export type FetchFn = (
    url: string,
    init?: { method?: string; headers?: Record<string, string> }
) => Promise<HealthResponse>;

/** Options controlling the supervisor's behavior and injectable dependencies. */
export interface AgentSupervisorOptions {
    /** Repo root (where `agent_service` lives) used as the child's `cwd`. */
    repoRoot?: string;
    /** Python interpreter path. Defaults to {@link resolvePythonInterpreter}. */
    interpreter?: string;
    /** Args after the interpreter. Defaults to `["-m", "agent_service"]`. */
    args?: readonly string[];
    /** Extra environment for the child (merged over `process.env`). */
    env?: NodeJS.ProcessEnv;
    /** Max ms to wait for the `agent_ready` handshake line. Default 30000. */
    handshakeTimeoutMs?: number;
    /** Max ms to wait for `GET /health` to report ready. Default 30000. */
    healthTimeoutMs?: number;
    /** Delay between `/health` poll attempts. Default 500. */
    healthIntervalMs?: number;
    /** Injected spawn (defaults to `child_process.spawn`). */
    spawn?: SpawnFn;
    /** Injected fetch (defaults to global `fetch`). */
    fetch?: FetchFn;
    /** Optional logger for diagnostics (defaults to no-op). */
    logger?: (line: string) => void;
}

/** The `agent_ready` handshake emitted by `agent_service` on stdout. */
interface AgentReadyHandshake {
    event: "agent_ready";
    status: "ready" | "not_ready";
    port: number;
    token: string;
}

/* ────────────────────────────────────────────────────────────────────────────
 * Interpreter / repo-root resolution
 * ──────────────────────────────────────────────────────────────────────────── */

/**
 * Resolve the repository root (the directory that contains `agent_service`).
 *
 * In dev the Electron main process runs with `cwd` at the `cv-optimizer`
 * project dir, whose parent is the repo root. To be robust we walk upward from
 * `startDir` looking for a directory that contains an `agent_service` folder,
 * falling back to the parent of `startDir`.
 *
 * TODO(prod packaging): when the app is packaged, the Python service will be
 * bundled as a resource (or shipped as a frozen binary). Production builds
 * should pass an explicit `repoRoot` (e.g. derived from `process.resourcesPath`)
 * rather than relying on `process.cwd()`.
 */
export function resolveRepoRoot(startDir: string = process.cwd()): string {
    let dir = startDir;
    // Walk up a bounded number of levels to avoid an infinite loop at the FS root.
    for (let i = 0; i < 6; i += 1) {
        if (existsSync(join(dir, "agent_service"))) {
            return dir;
        }
        const parent = dirname(dir);
        if (parent === dir) {
            break;
        }
        dir = parent;
    }
    // Fallback: the conventional layout is <repoRoot>/cv-optimizer, so the
    // repo root is the parent of the cwd.
    return dirname(startDir);
}

/**
 * Resolve the Python interpreter used to run `python -m agent_service`.
 *
 * Resolution order:
 *   1. `AGENT_PYTHON` environment override (absolute path or command on PATH).
 *   2. The project venv interpreter relative to `repoRoot`
 *      (`.venv/Scripts/python.exe` on Windows, `.venv/bin/python` otherwise),
 *      when it exists.
 *   3. A bare `python` (Windows) / `python3` (POSIX) on PATH.
 */
export function resolvePythonInterpreter(
    repoRoot: string,
    env: NodeJS.ProcessEnv = process.env
): string {
    const override = env.AGENT_PYTHON?.trim();
    if (override) {
        return override;
    }

    const isWindows = process.platform === "win32";
    const venvPython = isWindows
        ? join(repoRoot, ".venv", "Scripts", "python.exe")
        : join(repoRoot, ".venv", "bin", "python");
    if (existsSync(venvPython)) {
        return venvPython;
    }

    return isWindows ? "python" : "python3";
}

/* ────────────────────────────────────────────────────────────────────────────
 * The supervisor
 * ──────────────────────────────────────────────────────────────────────────── */

const DEFAULT_HANDSHAKE_TIMEOUT_MS = 30_000;
const DEFAULT_HEALTH_TIMEOUT_MS = 30_000;
const DEFAULT_HEALTH_INTERVAL_MS = 500;
const STDERR_TAIL_LIMIT = 4_000;

/**
 * Spawns and supervises the local Python Agent_Service. One instance manages
 * one child process.
 *
 * Lifecycle:
 *   - {@link start} spawns the child, awaits the handshake, polls `/health`
 *     until ready, then registers the connection via {@link setAgentConfig} and
 *     resolves with the {@link AgentConfig}. Any failure rejects with an
 *     {@link AgentStartupError} (Req 1.7) and the child is cleaned up.
 *   - {@link stop} terminates the child and clears the agent config so no
 *     orphan process is left behind on app quit.
 */
export class AgentSupervisor {
    private readonly opts: Required<
        Pick<
            AgentSupervisorOptions,
            | "handshakeTimeoutMs"
            | "healthTimeoutMs"
            | "healthIntervalMs"
            | "spawn"
            | "fetch"
            | "logger"
        >
    > & {
        repoRoot: string;
        interpreter: string;
        args: readonly string[];
        env?: NodeJS.ProcessEnv;
    };

    private child: SupervisedProcess | null = null;
    private config: AgentConfig | null = null;
    private stderrTail = "";
    private stdoutTail = "";
    private stopped = false;

    constructor(options: AgentSupervisorOptions = {}) {
        const repoRoot = options.repoRoot ?? resolveRepoRoot();
        const interpreter =
            options.interpreter ?? resolvePythonInterpreter(repoRoot, options.env ?? process.env);
        this.opts = {
            repoRoot,
            interpreter,
            args: options.args ?? ["-m", "agent_service"],
            env: options.env,
            handshakeTimeoutMs: options.handshakeTimeoutMs ?? DEFAULT_HANDSHAKE_TIMEOUT_MS,
            healthTimeoutMs: options.healthTimeoutMs ?? DEFAULT_HEALTH_TIMEOUT_MS,
            healthIntervalMs: options.healthIntervalMs ?? DEFAULT_HEALTH_INTERVAL_MS,
            spawn: options.spawn ?? (nodeSpawn as unknown as SpawnFn),
            fetch: options.fetch ?? (globalThis.fetch as unknown as FetchFn),
            logger: options.logger ?? (() => undefined),
        };
    }

    /** The resolved connection config once {@link start} has succeeded. */
    getConfig(): AgentConfig | null {
        return this.config;
    }

    /** The interpreter + args that will be (or were) spawned, for diagnostics. */
    describeCommand(): { interpreter: string; args: readonly string[]; cwd: string } {
        return { interpreter: this.opts.interpreter, args: this.opts.args, cwd: this.opts.repoRoot };
    }

    /**
     * Spawn the Agent_Service, await readiness, and publish the connection.
     *
     * @returns the resolved {@link AgentConfig} (also published via {@link setAgentConfig}).
     * @throws {AgentStartupError} on any startup failure (Req 1.7).
     */
    async start(): Promise<AgentConfig> {
        this.stopped = false;
        const handshake = await this.spawnAndAwaitHandshake();
        const baseUrl = `http://127.0.0.1:${handshake.port}`;
        await this.pollHealthUntilReady(baseUrl, handshake.token);

        const config: AgentConfig = { baseUrl, token: handshake.token };
        this.config = config;
        setAgentConfig(config);
        this.opts.logger(`[agent] ready at ${baseUrl}`);
        return config;
    }

    /**
     * Terminate the child process and clear the published connection. Safe to
     * call multiple times and when no child was ever spawned. Called from the
     * app's quit handlers so no orphan process survives (design.md "shutdown").
     */
    stop(): void {
        this.stopped = true;
        setAgentConfig(null);
        this.config = null;
        const child = this.child;
        this.child = null;
        if (child && !child.killed) {
            try {
                child.kill("SIGTERM");
            } catch {
                // Best-effort: the process may have already exited.
            }
        }
    }

    /* ── internal: spawn + handshake ─────────────────────────────────────────── */

    private spawnAndAwaitHandshake(): Promise<AgentReadyHandshake> {
        return new Promise<AgentReadyHandshake>((resolve, reject) => {
            let settled = false;
            let timer: ReturnType<typeof setTimeout> | undefined;

            const finish = (fn: () => void): void => {
                if (settled) {
                    return;
                }
                settled = true;
                if (timer) {
                    clearTimeout(timer);
                }
                fn();
            };

            let child: SupervisedProcess;
            try {
                this.opts.logger(
                    `[agent] spawning: ${this.opts.interpreter} ${this.opts.args.join(" ")} (cwd=${this.opts.repoRoot})`
                );
                child = this.opts.spawn(this.opts.interpreter, this.opts.args, {
                    cwd: this.opts.repoRoot,
                    env: this.opts.env
                        ? { ...process.env, ...this.opts.env }
                        : process.env,
                });
            } catch (err) {
                finish(() =>
                    reject(
                        new AgentStartupError(
                            "spawn_error",
                            `Failed to spawn the Agent_Service interpreter "${this.opts.interpreter}": ${(err as Error).message}`,
                            { details: (err as Error).message }
                        )
                    )
                );
                return;
            }

            this.child = child;

            child.once("error", (err) => {
                const reason: AgentStartupFailureReason =
                    err.code === "ENOENT" ? "interpreter_missing" : "spawn_error";
                const message =
                    reason === "interpreter_missing"
                        ? `Agent_Service Python interpreter not found: "${this.opts.interpreter}". Set AGENT_PYTHON or install the project venv.`
                        : `Failed to start the Agent_Service: ${err.message}`;
                finish(() =>
                    reject(new AgentStartupError(reason, message, { details: err.message }))
                );
            });

            child.once("exit", (code) => {
                finish(() =>
                    reject(
                        new AgentStartupError(
                            "process_exited",
                            `Agent_Service exited before becoming ready (code ${code ?? "null"}).`,
                            { exitCode: code, details: this.stderrTail || this.stdoutTail }
                        )
                    )
                );
            });

            // Line-buffer stdout, looking for the agent_ready handshake.
            this.readLines(child.stdout, (line) => {
                this.stdoutTail = trimTail(this.stdoutTail + line + "\n");
                const handshake = parseHandshake(line);
                if (handshake) {
                    this.opts.logger(
                        `[agent] handshake: port=${handshake.port} status=${handshake.status}`
                    );
                    finish(() => resolve(handshake));
                }
            });

            // Capture stderr for diagnostics (uvicorn/python logs land here).
            this.readLines(child.stderr, (line) => {
                this.stderrTail = trimTail(this.stderrTail + line + "\n");
                this.opts.logger(`[agent:stderr] ${line}`);
            });

            timer = setTimeout(() => {
                finish(() =>
                    reject(
                        new AgentStartupError(
                            "handshake_timeout",
                            `Agent_Service did not emit its ready handshake within ${this.opts.handshakeTimeoutMs}ms.`,
                            { details: this.stderrTail || this.stdoutTail }
                        )
                    )
                );
            }, this.opts.handshakeTimeoutMs);
        });
    }

    /* ── internal: health poll ───────────────────────────────────────────────── */

    private async pollHealthUntilReady(baseUrl: string, token: string): Promise<void> {
        const deadline = Date.now() + this.opts.healthTimeoutMs;
        let lastDetail = "";

        // Poll until /health returns ready, the deadline passes, or we're stopped.
        // eslint-disable-next-line no-constant-condition
        while (true) {
            if (this.stopped) {
                throw new AgentStartupError(
                    "health_timeout",
                    "Agent_Service supervisor was stopped before /health became ready.",
                    { details: lastDetail }
                );
            }
            try {
                const res = await this.opts.fetch(`${baseUrl}/health`, {
                    method: "GET",
                    headers: { "X-Agent-Token": token },
                });
                if (res.ok && res.status === 200) {
                    return;
                }
                lastDetail = `HTTP ${res.status}`;
                try {
                    lastDetail += `: ${await res.text()}`;
                } catch {
                    // ignore body read failure
                }
            } catch (err) {
                // Connection refused while the server socket is still coming up.
                lastDetail = (err as Error).message;
            }

            if (Date.now() >= deadline) {
                throw new AgentStartupError(
                    "health_timeout",
                    `Agent_Service /health did not report ready within ${this.opts.healthTimeoutMs}ms.`,
                    { details: lastDetail }
                );
            }
            await delay(this.opts.healthIntervalMs);
        }
    }

    /* ── internal: line reader ───────────────────────────────────────────────── */

    /** Subscribe to a stream, invoking `onLine` for each complete `\n`-terminated line. */
    private readLines(
        stream: NodeJS.ReadableStream | null,
        onLine: (line: string) => void
    ): void {
        if (!stream) {
            return;
        }
        let buffer = "";
        stream.setEncoding?.("utf8");
        stream.on("data", (chunk: string | Buffer) => {
            buffer += typeof chunk === "string" ? chunk : chunk.toString("utf8");
            let newlineIndex = buffer.indexOf("\n");
            while (newlineIndex !== -1) {
                const line = buffer.slice(0, newlineIndex).replace(/\r$/, "");
                buffer = buffer.slice(newlineIndex + 1);
                if (line.length > 0) {
                    onLine(line);
                }
                newlineIndex = buffer.indexOf("\n");
            }
        });
        stream.on("end", () => {
            const line = buffer.replace(/\r$/, "");
            if (line.length > 0) {
                onLine(line);
            }
        });
    }
}

/* ────────────────────────────────────────────────────────────────────────────
 * Helpers
 * ──────────────────────────────────────────────────────────────────────────── */

/** Parse a single stdout line as the `agent_ready` handshake, or `null`. */
function parseHandshake(line: string): AgentReadyHandshake | null {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{") || !trimmed.includes("agent_ready")) {
        return null;
    }
    try {
        const parsed = JSON.parse(trimmed) as Partial<AgentReadyHandshake>;
        if (
            parsed.event === "agent_ready" &&
            typeof parsed.port === "number" &&
            typeof parsed.token === "string"
        ) {
            return {
                event: "agent_ready",
                status: parsed.status === "not_ready" ? "not_ready" : "ready",
                port: parsed.port,
                token: parsed.token,
            };
        }
    } catch {
        // Not JSON / not the handshake — ignore.
    }
    return null;
}

/** Keep only the trailing `STDERR_TAIL_LIMIT` chars of an accumulating buffer. */
function trimTail(text: string): string {
    return text.length > STDERR_TAIL_LIMIT ? text.slice(text.length - STDERR_TAIL_LIMIT) : text;
}

/** Promise-based delay. */
function delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
