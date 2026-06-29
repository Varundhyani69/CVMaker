/**
 * Integration test for the AgentSupervisor lifecycle (Task 6.3).
 *
 * Feature: latex-cv-optimizer.
 * Validates Requirements:
 *   1.2 — on startup the Optimizer_App launches the Agent_Service as a local
 *         subprocess and only proceeds once it is reachable/ready. This suite
 *         drives the full spawn -> handshake -> /health -> ready lifecycle and
 *         asserts the resolved connection (baseUrl + token) is published for the
 *         IPC handlers via {@link setAgentConfig}.
 *   1.7 — IF the Agent_Service fails to start, surface a structured error
 *         identifying the startup failure. This suite forces each documented
 *         failure mode (missing interpreter, early/non-zero exit, no handshake,
 *         /health never ready, low-level spawn error) and asserts the rejection
 *         is an {@link AgentStartupError} carrying the matching
 *         {@link AgentStartupFailureReason} and a serializable payload.
 *
 * Unlike a true end-to-end boot (which would require a real Python env, a real
 * uvicorn server, and a free loopback port), this suite exercises the
 * supervisor's REAL lifecycle logic through its injectable `spawn` and `fetch`
 * seams. A fake child process (backed by Node `PassThrough` streams + an
 * `EventEmitter`) lets us emit the exact `agent_ready` stdout handshake the
 * Python `agent_service` emits, fire `error`/`exit` events, and drive `/health`
 * responses — so the test is fully deterministic, fast, and platform-agnostic
 * while still running the production spawn/handshake/poll code paths.
 *
 * @module main/agent/agentSupervisor.integration.test
 */

import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it } from "vitest";

import {
    AgentStartupError,
    AgentSupervisor,
    type FetchFn,
    type HealthResponse,
    type SpawnFn,
    type SupervisedProcess,
} from "./agentSupervisor";
import { getAgentConfig, setAgentConfig } from "./agentClient";

/* ────────────────────────────────────────────────────────────────────────────
 * Test doubles
 * ──────────────────────────────────────────────────────────────────────────── */

/**
 * A minimal fake of the spawned Agent_Service child process. Backed by real
 * `PassThrough` streams so the supervisor's line-buffering `readLines` runs
 * unmodified, and an `EventEmitter` so the supervisor's `once("error"|"exit")`
 * handlers fire exactly as they would for a real `child_process`.
 */
class FakeChild extends EventEmitter implements SupervisedProcess {
    public readonly pid = 4242;
    public readonly stdout = new PassThrough();
    public readonly stderr = new PassThrough();
    public killed = false;

    /** Emit one `\n`-terminated stdout line (as the real service does). */
    public emitStdoutLine(line: string): void {
        this.stdout.write(`${line}\n`);
    }

    /** Emit one `\n`-terminated stderr line (diagnostics tail). */
    public emitStderrLine(line: string): void {
        this.stderr.write(`${line}\n`);
    }

    public kill(_signal?: NodeJS.Signals | number): boolean {
        this.killed = true;
        return true;
    }
}

/** The exact `agent_ready` handshake shape `agent_service` prints on stdout. */
function handshakeLine(port: number, token: string, status: "ready" | "not_ready" = "ready"): string {
    return JSON.stringify({ event: "agent_ready", status, port, token });
}

/** Build a fake `/health` {@link HealthResponse} for a given HTTP status. */
function healthResponse(status: number, body = ""): HealthResponse {
    return {
        ok: status >= 200 && status < 300,
        status,
        json: async () => (body ? JSON.parse(body) : {}),
        text: async () => body,
    };
}

/** Records every `/health` request the supervisor makes through the fake fetch. */
interface FetchCall {
    url: string;
    headers?: Record<string, string>;
}

afterEach(() => {
    // The supervisor publishes the connection on a module-level holder; ensure
    // no test leaks its config into the next.
    setAgentConfig(null);
});

/* ────────────────────────────────────────────────────────────────────────────
 * Lifecycle: spawn -> handshake -> /health -> ready (Req 1.2)
 * ──────────────────────────────────────────────────────────────────────────── */

describe("Feature: latex-cv-optimizer, AgentSupervisor — startup lifecycle (Req 1.2, 1.7)", () => {
    it("Req 1.2 — spawn -> handshake -> /health -> ready resolves and publishes the connection", async () => {
        const port = 51234;
        const token = "tok-abc-123";
        const child = new FakeChild();
        const fetchCalls: FetchCall[] = [];

        const spawn: SpawnFn = (command, args, options) => {
            // The child emits its ready handshake shortly after being spawned,
            // once the supervisor has attached its stdout listeners.
            expect(command).toBe("python-test");
            expect(args).toEqual(["-m", "agent_service"]);
            expect(options.cwd).toBe("/repo/root");
            setImmediate(() => child.emitStdoutLine(handshakeLine(port, token)));
            return child;
        };

        // /health reports ready on the first probe.
        const fetchFn: FetchFn = async (url, init) => {
            fetchCalls.push({ url, headers: init?.headers });
            return healthResponse(200, JSON.stringify({ status: "ready" }));
        };

        const supervisor = new AgentSupervisor({
            repoRoot: "/repo/root",
            interpreter: "python-test",
            spawn,
            fetch: fetchFn,
            handshakeTimeoutMs: 2_000,
            healthTimeoutMs: 2_000,
            healthIntervalMs: 5,
        });

        const config = await supervisor.start();

        // The resolved connection points at the handshake's loopback port + token.
        expect(config.baseUrl).toBe(`http://127.0.0.1:${port}`);
        expect(config.token).toBe(token);

        // It is published for the IPC handlers (agentClient) — the app may proceed.
        expect(getAgentConfig()).toEqual(config);
        expect(supervisor.getConfig()).toEqual(config);

        // /health was polled on loopback with the handshake token (Req 1.2 readiness).
        expect(fetchCalls.length).toBeGreaterThanOrEqual(1);
        expect(fetchCalls[0].url).toBe(`http://127.0.0.1:${port}/health`);
        expect(fetchCalls[0].headers).toMatchObject({ "X-Agent-Token": token });

        // stop() terminates the child and clears the published connection so no
        // orphan survives app quit.
        supervisor.stop();
        expect(child.killed).toBe(true);
        expect(getAgentConfig()).toBeNull();
        expect(supervisor.getConfig()).toBeNull();
    });

    it("Req 1.2 — polls /health until it becomes ready, then resolves", async () => {
        const port = 52000;
        const token = "tok-poll";
        const child = new FakeChild();

        const spawn: SpawnFn = () => {
            setImmediate(() => child.emitStdoutLine(handshakeLine(port, token)));
            return child;
        };

        // First two probes are "starting up" (503), the third reports ready.
        let attempts = 0;
        const fetchFn: FetchFn = async () => {
            attempts += 1;
            return attempts < 3
                ? healthResponse(503, JSON.stringify({ status: "not_ready" }))
                : healthResponse(200, JSON.stringify({ status: "ready" }));
        };

        const supervisor = new AgentSupervisor({
            repoRoot: "/repo/root",
            interpreter: "python-test",
            spawn,
            fetch: fetchFn,
            handshakeTimeoutMs: 2_000,
            healthTimeoutMs: 2_000,
            healthIntervalMs: 5,
        });

        const config = await supervisor.start();
        expect(config.baseUrl).toBe(`http://127.0.0.1:${port}`);
        expect(attempts).toBeGreaterThanOrEqual(3);
        supervisor.stop();
    });

    /* ──────────────────────────────────────────────────────────────────────────
     * Forced startup failures all surface AgentStartupError (Req 1.7)
     * ────────────────────────────────────────────────────────────────────────── */

    it("Req 1.7 — a missing interpreter (spawn ENOENT) surfaces interpreter_missing", async () => {
        const child = new FakeChild();
        const spawn: SpawnFn = () => {
            setImmediate(() => {
                const err = new Error("spawn python ENOENT") as NodeJS.ErrnoException;
                err.code = "ENOENT";
                child.emit("error", err);
            });
            return child;
        };
        const fetchFn: FetchFn = async () => healthResponse(200);

        const supervisor = new AgentSupervisor({
            repoRoot: "/repo/root",
            interpreter: "python-missing",
            spawn,
            fetch: fetchFn,
            handshakeTimeoutMs: 1_000,
        });

        const error = await supervisor.start().then(
            () => {
                throw new Error("expected start() to reject");
            },
            (e) => e
        );

        expect(error).toBeInstanceOf(AgentStartupError);
        expect((error as AgentStartupError).reason).toBe("interpreter_missing");
        // The structured payload is serializable for the IPC boundary (Req 1.7).
        expect((error as AgentStartupError).toPayload()).toMatchObject({
            name: "AgentStartupError",
            reason: "interpreter_missing",
        });
    });

    it("Req 1.7 — the child exiting before ready surfaces process_exited with the exit code and stderr tail", async () => {
        const child = new FakeChild();
        const spawn: SpawnFn = () => {
            setImmediate(() => {
                child.emitStderrLine("Traceback: ModuleNotFoundError: No module named 'agent_service'");
                child.emit("exit", 1, null);
            });
            return child;
        };
        const fetchFn: FetchFn = async () => healthResponse(200);

        const supervisor = new AgentSupervisor({
            repoRoot: "/repo/root",
            interpreter: "python-test",
            spawn,
            fetch: fetchFn,
            handshakeTimeoutMs: 1_000,
        });

        const error = (await supervisor.start().catch((e) => e)) as AgentStartupError;
        expect(error).toBeInstanceOf(AgentStartupError);
        expect(error.reason).toBe("process_exited");
        expect(error.exitCode).toBe(1);
        // The captured stderr tail is carried for diagnosis.
        expect(error.details).toContain("ModuleNotFoundError");
    });

    it("Req 1.7 — no handshake before the timeout surfaces handshake_timeout", async () => {
        const child = new FakeChild();
        // Spawns fine but never emits the agent_ready line.
        const spawn: SpawnFn = () => child;
        const fetchFn: FetchFn = async () => healthResponse(200);

        const supervisor = new AgentSupervisor({
            repoRoot: "/repo/root",
            interpreter: "python-test",
            spawn,
            fetch: fetchFn,
            handshakeTimeoutMs: 40,
        });

        const error = (await supervisor.start().catch((e) => e)) as AgentStartupError;
        expect(error).toBeInstanceOf(AgentStartupError);
        expect(error.reason).toBe("handshake_timeout");
    });

    it("Req 1.7 — handshake seen but /health never ready surfaces health_timeout", async () => {
        const port = 53000;
        const token = "tok-never-ready";
        const child = new FakeChild();
        const spawn: SpawnFn = () => {
            setImmediate(() => child.emitStdoutLine(handshakeLine(port, token, "not_ready")));
            return child;
        };
        // /health always replies 503 — never becomes ready.
        const fetchFn: FetchFn = async () =>
            healthResponse(503, JSON.stringify({ status: "not_ready" }));

        const supervisor = new AgentSupervisor({
            repoRoot: "/repo/root",
            interpreter: "python-test",
            spawn,
            fetch: fetchFn,
            handshakeTimeoutMs: 1_000,
            healthTimeoutMs: 40,
            healthIntervalMs: 5,
        });

        const error = (await supervisor.start().catch((e) => e)) as AgentStartupError;
        expect(error).toBeInstanceOf(AgentStartupError);
        expect(error.reason).toBe("health_timeout");
        // No connection is published when startup fails (Req 1.7).
        expect(getAgentConfig()).toBeNull();
    });

    it("Req 1.7 — a synchronous spawn failure surfaces spawn_error", async () => {
        const spawn: SpawnFn = () => {
            throw new Error("EACCES: permission denied");
        };
        const fetchFn: FetchFn = async () => healthResponse(200);

        const supervisor = new AgentSupervisor({
            repoRoot: "/repo/root",
            interpreter: "python-test",
            spawn,
            fetch: fetchFn,
        });

        const error = (await supervisor.start().catch((e) => e)) as AgentStartupError;
        expect(error).toBeInstanceOf(AgentStartupError);
        expect(error.reason).toBe("spawn_error");
        expect(error.details).toContain("permission denied");
    });
});
