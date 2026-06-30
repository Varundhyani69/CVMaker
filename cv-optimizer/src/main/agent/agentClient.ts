/**
 * Agent_Service HTTP client (Electron main, Task 6.1).
 *
 * Feature: latex-cv-optimizer.
 * Requirements: 1.1 (app shell wiring). Forwards the score/extract/recommend/
 *               optimize IPC channels to the local Python Agent_Service.
 * Design: design.md → "Agent_Service API". All endpoints are on
 *         `http://127.0.0.1:{port}`, require header `X-Agent-Token: {token}`,
 *         and exchange JSON. Locality is preserved — the client only ever talks
 *         to loopback.
 *
 * This is the THIN client the task calls for: it takes a base URL + token and
 * issues the documented requests. It does NOT spawn the service — that is the
 * AgentSupervisor's job (task 6.2). The supervisor will call {@link setAgentConfig}
 * once `/health` is ready; until then {@link getAgentClient} throws
 * {@link AgentNotReadyError} so the IPC handlers surface a clear, structured
 * failure to the renderer instead of making a malformed request.
 *
 * @module main/agent/agentClient
 */

import type { CVDocument } from "../../shared/cv-document";
import type {
    ComfortLevel,
    ExtractProgressPayload,
    ExtractResult,
    OptimizeConfig,
    OptimizeProgressPayload,
    OptimizeResult,
    RecommendResult,
    TailorResult,
    ScoreResult,
} from "../../shared/ipc";

/** Connection details for a running Agent_Service instance. */
export interface AgentConfig {
    /** Base URL, e.g. `http://127.0.0.1:53187`. Loopback only. */
    baseUrl: string;
    /** The handshake token sent as `X-Agent-Token`. */
    token: string;
    /** Optional default provider selection (design.md → provider field). */
    provider?: { name: string; model?: string };
}

/**
 * Thrown when an IPC handler tries to reach the Agent_Service before the
 * AgentSupervisor (task 6.2) has reported it healthy and called
 * {@link setAgentConfig}. Surfaced to the renderer so the UI can explain that
 * the local agent is still starting (or failed to start).
 */
export class AgentNotReadyError extends Error {
    constructor(message = "Agent_Service is not ready yet (no connection configured)") {
        super(message);
        this.name = "AgentNotReadyError";
        Object.setPrototypeOf(this, AgentNotReadyError.prototype);
    }
}

/** Thrown when the Agent_Service returns a non-2xx response. */
export class AgentRequestError extends Error {
    public readonly status: number;
    public readonly body: unknown;
    constructor(status: number, body: unknown, message?: string) {
        super(message ?? `Agent_Service request failed with status ${status}`);
        this.name = "AgentRequestError";
        this.status = status;
        this.body = body;
        Object.setPrototypeOf(this, AgentRequestError.prototype);
    }
}

/**
 * A thin, typed wrapper over the Agent_Service REST endpoints. One instance is
 * bound to one {@link AgentConfig}. Uses the global `fetch` (available in the
 * Electron main process on Node 18+/Node 22).
 */
export class AgentClient {
    constructor(private readonly config: AgentConfig) { }

    /** `POST {path}` with the token header; returns the parsed JSON body. */
    private async post<T>(path: string, payload: Record<string, unknown>): Promise<T> {
        const res = await fetch(`${this.config.baseUrl}${path}`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "X-Agent-Token": this.config.token,
            },
            body: JSON.stringify(payload),
        });
        return this.parse<T>(res);
    }

    /** `GET {path}` with the token header; returns the parsed JSON body. */
    private async get<T>(path: string): Promise<T> {
        const res = await fetch(`${this.config.baseUrl}${path}`, {
            method: "GET",
            headers: { "X-Agent-Token": this.config.token },
        });
        return this.parse<T>(res);
    }

    /** Parse a response, raising {@link AgentRequestError} on a non-2xx status. */
    private async parse<T>(res: Response): Promise<T> {
        const text = await res.text();
        let body: unknown = undefined;
        if (text) {
            try {
                body = JSON.parse(text);
            } catch {
                body = text;
            }
        }
        if (!res.ok) {
            throw new AgentRequestError(res.status, body);
        }
        return body as T;
    }

    /** With the provider default merged in, when the caller did not specify one. */
    private withProvider(payload: Record<string, unknown>): Record<string, unknown> {
        if (this.config.provider && payload.provider === undefined) {
            return { ...payload, provider: this.config.provider };
        }
        return payload;
    }

    /** `GET /health` → `{ status: "ready" }`. */
    health(): Promise<{ status: string }> {
        return this.get<{ status: string }>("/health");
    }

    /** `POST /score` — score a resume. */
    score(doc: CVDocument): Promise<ScoreResult> {
        return this.post<ScoreResult>("/score", this.withProvider({ cv_document: doc.resume }));
    }

    /** `POST /extract` — extract a JSONResume from a PDF. */
    extract(pdfPath: string): Promise<ExtractResult> {
        return this.post<ExtractResult>("/extract", this.withProvider({ pdf_path: pdfPath }));
    }

    /**
     * `POST /extract-stream` — extract a JSONResume from a PDF while streaming
     * per-section progress.
     *
     * Reads the NDJSON response body incrementally (Electron main has undici's
     * web-streams `fetch`): each `{"event":"progress",...}` line invokes
     * `onProgress`, the terminal `{"event":"result",...}` line resolves the
     * returned promise with the `cv_document`, and a `{"event":"error",...}`
     * line rejects it with an {@link AgentRequestError} that mirrors the
     * `/extract` failure body (so the renderer's existing extraction-failure
     * messaging keeps working). The stream itself is HTTP 200; a non-2xx status
     * (e.g. 401 auth) rejects exactly like {@link parse}.
     */
    async extractStream(
        pdfPath: string,
        onProgress?: (payload: ExtractProgressPayload) => void
    ): Promise<ExtractResult> {
        const res = await fetch(`${this.config.baseUrl}/extract-stream`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "X-Agent-Token": this.config.token,
            },
            body: JSON.stringify(this.withProvider({ pdf_path: pdfPath })),
        });

        // A non-2xx status (auth/transport) never opens a useful stream — surface
        // it the same way the buffered requests do.
        if (!res.ok || !res.body) {
            const text = await res.text().catch(() => "");
            let body: unknown = text || undefined;
            if (text) {
                try {
                    body = JSON.parse(text);
                } catch {
                    body = text;
                }
            }
            throw new AgentRequestError(res.status, body);
        }

        let result: ExtractResult | null = null;
        let errorEvent: { error?: string; detail?: string } | null = null;

        const handleLine = (rawLine: string): void => {
            const line = rawLine.trim();
            if (!line) {
                return;
            }
            let event: Record<string, unknown>;
            try {
                event = JSON.parse(line) as Record<string, unknown>;
            } catch {
                // Ignore non-JSON noise; the protocol is line-delimited JSON.
                return;
            }
            switch (event.event) {
                case "progress":
                    onProgress?.({
                        stage: String(event.stage ?? ""),
                        completed: Number(event.completed ?? 0),
                        total: Number(event.total ?? 0),
                    });
                    break;
                case "result":
                    result = {
                        cv_document: event.cv_document as ExtractResult["cv_document"],
                        section_titles: event.section_titles as
                            | ExtractResult["section_titles"]
                            | undefined,
                    };
                    break;
                case "error":
                    errorEvent = {
                        error: typeof event.error === "string" ? event.error : undefined,
                        detail: typeof event.detail === "string" ? event.detail : undefined,
                    };
                    break;
                default:
                    break;
            }
        };

        const decoder = new TextDecoder();
        let buffer = "";
        // undici's response.body is an async-iterable web ReadableStream of
        // Uint8Array chunks in the Electron main process.
        for await (const chunk of res.body as AsyncIterable<Uint8Array>) {
            buffer += decoder.decode(chunk, { stream: true });
            let newlineIndex: number;
            while ((newlineIndex = buffer.indexOf("\n")) !== -1) {
                const line = buffer.slice(0, newlineIndex);
                buffer = buffer.slice(newlineIndex + 1);
                handleLine(line);
            }
        }
        // Flush any trailing partial line (no terminal newline).
        buffer += decoder.decode();
        if (buffer.trim()) {
            handleLine(buffer);
        }

        if (errorEvent) {
            // Mirror the buffered /extract failure (HTTP 409 extraction_failed
            // semantics) so the renderer surfaces the existing message (Req 6.5).
            const detail = (errorEvent as { detail?: string }).detail;
            throw new AgentRequestError(409, errorEvent, detail);
        }
        if (!result) {
            throw new AgentRequestError(409, {
                error: "extraction_failed",
                detail: "Extraction stream ended without a result.",
            });
        }
        return result;
    }

    /** `POST /recommend-skills` — derive skill recommendations for a CV + JD. */
    recommend(doc: CVDocument, jd: string): Promise<RecommendResult> {
        return this.post<RecommendResult>(
            "/recommend-skills",
            this.withProvider({ cv_document: doc.resume, jd })
        );
    }

    /** `POST /tailor-bullets` — rephrase CV bullets to align with a JD. */
    tailorBullets(doc: CVDocument, jd: string): Promise<TailorResult> {
        return this.post<TailorResult>(
            "/tailor-bullets",
            this.withProvider({ cv_document: doc.resume, jd })
        );
    }

    /** `POST /optimize` — run the optimize→score loop. */
    optimize(
        doc: CVDocument,
        jd: string,
        comfort: Record<string, ComfortLevel>,
        config?: OptimizeConfig
    ): Promise<OptimizeResult> {
        return this.post<OptimizeResult>(
            "/optimize",
            this.withProvider({ cv_document: doc.resume, jd, comfort, config: config ?? {} })
        );
    }

    /**
     * `POST /optimize-stream` — run the optimize→score loop while streaming
     * per-event progress.
     *
     * Reads the NDJSON response body incrementally (like {@link extractStream}):
     * each `{"event":"progress",...}` line invokes `onProgress`, the terminal
     * `{"event":"result",...}` line resolves the returned promise with the
     * `OptimizeResult`, and a `{"event":"error",...}` line rejects it with an
     * {@link AgentRequestError} that mirrors the buffered `/optimize` failure
     * semantics (`jd_required` → 400, `optimize_failed` → 502) so the renderer's
     * existing optimize error messaging keeps working. The stream itself is
     * HTTP 200; a non-2xx status (e.g. 401 auth) rejects exactly like
     * {@link parse}.
     */
    async optimizeStream(
        doc: CVDocument,
        jd: string,
        comfort: Record<string, ComfortLevel>,
        config?: OptimizeConfig,
        onProgress?: (payload: OptimizeProgressPayload) => void
    ): Promise<OptimizeResult> {
        const res = await fetch(`${this.config.baseUrl}/optimize-stream`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "X-Agent-Token": this.config.token,
            },
            body: JSON.stringify(
                this.withProvider({ cv_document: doc.resume, jd, comfort, config: config ?? {} })
            ),
        });

        // A non-2xx status (auth/transport) never opens a useful stream — surface
        // it the same way the buffered requests do.
        if (!res.ok || !res.body) {
            const text = await res.text().catch(() => "");
            let body: unknown = text || undefined;
            if (text) {
                try {
                    body = JSON.parse(text);
                } catch {
                    body = text;
                }
            }
            throw new AgentRequestError(res.status, body);
        }

        let result: OptimizeResult | null = null;
        let errorEvent: { error?: string; detail?: string } | null = null;

        const handleLine = (rawLine: string): void => {
            const line = rawLine.trim();
            if (!line) {
                return;
            }
            let event: Record<string, unknown>;
            try {
                event = JSON.parse(line) as Record<string, unknown>;
            } catch {
                // Ignore non-JSON noise; the protocol is line-delimited JSON.
                return;
            }
            switch (event.event) {
                case "progress":
                    onProgress?.({
                        phase: event.phase as OptimizeProgressPayload["phase"],
                        iteration:
                            event.iteration !== undefined ? Number(event.iteration) : undefined,
                        max_iterations:
                            event.max_iterations !== undefined
                                ? Number(event.max_iterations)
                                : undefined,
                        best_score:
                            event.best_score !== undefined ? Number(event.best_score) : undefined,
                        last_score:
                            event.last_score !== undefined ? Number(event.last_score) : undefined,
                    });
                    break;
                case "result":
                    result = event.result as OptimizeResult;
                    break;
                case "error":
                    errorEvent = {
                        error: typeof event.error === "string" ? event.error : undefined,
                        detail: typeof event.detail === "string" ? event.detail : undefined,
                    };
                    break;
                default:
                    break;
            }
        };

        const decoder = new TextDecoder();
        let buffer = "";
        // undici's response.body is an async-iterable web ReadableStream of
        // Uint8Array chunks in the Electron main process.
        for await (const chunk of res.body as AsyncIterable<Uint8Array>) {
            buffer += decoder.decode(chunk, { stream: true });
            let newlineIndex: number;
            while ((newlineIndex = buffer.indexOf("\n")) !== -1) {
                const line = buffer.slice(0, newlineIndex);
                buffer = buffer.slice(newlineIndex + 1);
                handleLine(line);
            }
        }
        // Flush any trailing partial line (no terminal newline).
        buffer += decoder.decode();
        if (buffer.trim()) {
            handleLine(buffer);
        }

        if (errorEvent) {
            // Mirror the buffered /optimize failure semantics so the renderer
            // surfaces the existing message: jd_required is a 400, anything else
            // is treated as an upstream optimize failure (502).
            const code = (errorEvent as { error?: string }).error;
            const detail = (errorEvent as { detail?: string }).detail;
            const status = code === "jd_required" ? 400 : 502;
            throw new AgentRequestError(status, errorEvent, detail);
        }
        if (!result) {
            throw new AgentRequestError(502, {
                error: "optimize_failed",
                detail: "Optimize stream ended without a result.",
            });
        }
        return result;
    }
}

/* ────────────────────────────────────────────────────────────────────────────
 * Module-level config holder — set by the AgentSupervisor (task 6.2).
 * ──────────────────────────────────────────────────────────────────────────── */

let _config: AgentConfig | null = null;

/**
 * Register (or clear) the current Agent_Service connection. The AgentSupervisor
 * (task 6.2) calls this with the spawned service's loopback URL + token once
 * `/health` returns ready, and clears it (pass `null`) on shutdown.
 */
export function setAgentConfig(config: AgentConfig | null): void {
    _config = config;
}

/** The current connection config, or `null` when the agent is not ready. */
export function getAgentConfig(): AgentConfig | null {
    return _config;
}

/**
 * Get a client bound to the current connection.
 *
 * @throws {AgentNotReadyError} when no connection has been configured yet.
 */
export function getAgentClient(): AgentClient {
    if (!_config) {
        throw new AgentNotReadyError();
    }
    return new AgentClient(_config);
}
