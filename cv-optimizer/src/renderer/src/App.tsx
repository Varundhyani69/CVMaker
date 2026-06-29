/**
 * Application shell (Tasks 6.1, 10.1).
 *
 * Feature: latex-cv-optimizer. Requirements: 1.1, 1.7, 3.1.
 *
 * Hosts the two-pane {@link CVBuilder} (Req 3.1) and keeps surfacing
 * Agent_Service startup failures (Req 1.7) as a banner above the builder. The
 * secure `window.api` preload bridge (Req 1.1) remains available to downstream
 * tasks (10.9 live preview, 11 scoring) — it is not exercised here.
 *
 * @module renderer/App
 */

import { useEffect, useState } from "react";

import { mockCVDocument } from "../../shared/cv-document";
import type { AgentStartupErrorPayload } from "../../shared/ipc";
import { CVBuilder } from "./components/CVBuilder";
import { JDOptimizer } from "./components/JDOptimizer";
import { SessionsPanel } from "./components/SessionsPanel";
import { useCVDocument } from "./state/useCVDocument";

/** The two top-level views of the app. */
type AppView = "builder" | "optimizer";

/** The application shell hosting the two-pane CV_Builder. */
export function App() {
    const [agentError, setAgentError] = useState<AgentStartupErrorPayload | null>(null);
    const [view, setView] = useState<AppView>("builder");
    const [sessionsOpen, setSessionsOpen] = useState(false);

    // The app shell owns the authoritative CV_Document so the Sessions panel can
    // load/replace it. On first load with no current document, default to
    // `mockCVDocument()` so the builder shows reference data immediately.
    const controller = useCVDocument(useState(() => mockCVDocument())[0]);

    useEffect(() => {
        // Surface Agent_Service startup failures (Req 1.7).
        if (!window.api?.onAgentStartupError) {
            return;
        }
        const unsubscribe = window.api.onAgentStartupError((payload) => {
            console.error("[renderer] Agent_Service startup error:", payload);
            setAgentError(payload);
        });
        return unsubscribe;
    }, []);

    return (
        <div
            style={{
                fontFamily: "system-ui, sans-serif",
                display: "flex",
                flexDirection: "column",
                height: "100vh",
                minHeight: 0,
                color: "#101828",
            }}
        >
            <header
                style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "1.25rem",
                    padding: "0.6rem 1rem",
                    borderBottom: "1px solid #e4e7ec",
                    background: "#ffffff",
                }}
            >
                <SessionsToggleButton
                    open={sessionsOpen}
                    disabled={view !== "builder"}
                    onToggle={() => setSessionsOpen((open) => !open)}
                />
                <h1 style={{ margin: 0, fontSize: "1.1rem" }}>LaTeX CV Optimizer</h1>
                <nav style={{ display: "flex", gap: "0.4rem" }} aria-label="Views">
                    <button
                        type="button"
                        onClick={() => setView("builder")}
                        aria-pressed={view === "builder"}
                        style={tabStyle(view === "builder")}
                    >
                        Builder
                    </button>
                    <button
                        type="button"
                        onClick={() => setView("optimizer")}
                        aria-pressed={view === "optimizer"}
                        style={tabStyle(view === "optimizer")}
                    >
                        Optimizer
                    </button>
                </nav>
            </header>

            {agentError && (
                <div
                    role="alert"
                    style={{
                        border: "1px solid #b00020",
                        background: "#fdecef",
                        color: "#5f0010",
                        padding: "0.75rem 1rem",
                        margin: "0.75rem 1rem 0",
                        borderRadius: 6,
                    }}
                >
                    <strong>The local Agent_Service failed to start.</strong>
                    <p style={{ margin: "0.5rem 0 0" }}>{agentError.message}</p>
                    {agentError.details && (
                        <pre
                            style={{
                                whiteSpace: "pre-wrap",
                                marginTop: "0.5rem",
                                fontSize: "0.8rem",
                            }}
                        >
                            {agentError.details}
                        </pre>
                    )}
                </div>
            )}

            <main style={{ flex: 1, minHeight: 0 }}>
                {view === "builder" ? (
                    <div style={{ display: "flex", height: "100%", minHeight: 0 }}>
                        {sessionsOpen && (
                            <SessionsPanel
                                controller={controller}
                                onClose={() => setSessionsOpen(false)}
                            />
                        )}
                        <div style={{ flex: 1, minHeight: 0 }}>
                            <CVBuilder controller={controller} />
                        </div>
                    </div>
                ) : (
                    <JDOptimizer />
                )}
            </main>
        </div>
    );
}

/** Tab-button style for the Builder/Optimizer nav. */
function tabStyle(active: boolean): React.CSSProperties {
    return {
        padding: "0.35rem 0.85rem",
        border: "1px solid",
        borderColor: active ? "#6941c6" : "#d0d5dd",
        borderRadius: 6,
        background: active ? "#6941c6" : "#ffffff",
        color: active ? "#ffffff" : "#475467",
        fontSize: "0.85rem",
        fontWeight: 600,
        cursor: "pointer",
    };
}

/**
 * Icon-only trigger for the {@link SessionsPanel} drawer.
 *
 * Rendered as the first element in the header (top-left). Carries no visible
 * text label; accessibility is provided via `aria-label`/`title`, and the
 * open/closed state is reflected through `aria-pressed`. Hover, active, and
 * keyboard-focus states mirror the look of the Builder/Optimizer tab buttons.
 */
function SessionsToggleButton({
    open,
    disabled,
    onToggle,
}: {
    open: boolean;
    disabled: boolean;
    onToggle: () => void;
}) {
    const [hovered, setHovered] = useState(false);
    const [focused, setFocused] = useState(false);

    const tinted = open || (hovered && !disabled);

    return (
        <button
            type="button"
            onClick={onToggle}
            disabled={disabled}
            aria-label="Sessions"
            aria-pressed={open}
            title="Sessions"
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => setHovered(false)}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                width: 34,
                height: 34,
                padding: 0,
                border: "1px solid",
                borderColor: open ? "#6941c6" : "#d0d5dd",
                borderRadius: 6,
                background: tinted ? (open ? "#6941c6" : "#f4f0fb") : "#ffffff",
                color: open ? "#ffffff" : "#475467",
                cursor: disabled ? "not-allowed" : "pointer",
                opacity: disabled ? 0.5 : 1,
                outline: focused ? "2px solid #6941c6" : "none",
                outlineOffset: 2,
            }}
        >
            <MenuIcon />
        </button>
    );
}

/** Inline hamburger/menu glyph (~20px) used by {@link SessionsToggleButton}. */
function MenuIcon() {
    return (
        <svg
            width={20}
            height={20}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            focusable="false"
        >
            <line x1="3" y1="6" x2="21" y2="6" />
            <line x1="3" y1="12" x2="21" y2="12" />
            <line x1="3" y1="18" x2="21" y2="18" />
        </svg>
    );
}
