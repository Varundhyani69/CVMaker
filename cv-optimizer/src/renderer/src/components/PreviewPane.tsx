/**
 * Right-pane live PDF preview + export (Task 10.9).
 *
 * Feature: latex-cv-optimizer. Requirements: 3.3, 3.4, 3.5.
 *
 * This is the right half of the CV_Builder two-pane layout. It drives the live
 * preview loop described in design.md ("Live preview", Req 3.2/3.3):
 *
 *   form edit → CV_Document state changes → debounced (~400 ms) IPC
 *   `render(CV_Document)` → LaTeX_Renderer fills the template + runs XeLaTeX →
 *   returns PDF bytes → this pane shows the PDF.
 *
 * On a compile failure the captured log is shown while the LAST successfully
 * rendered preview is retained (Req 3.5) — the reconciliation lives in the pure
 * {@link reducePreview} helper. An explicit "Export PDF" action renders the
 * current CV_Document and saves it to a user-chosen location (Req 3.4) via the
 * `export` IPC.
 *
 * It also hosts the CV_Builder "Validate" action (Task 11.1, Req 9.1): scoring
 * the current CV_Document against the Scorer (Agent_Service `/score`) and
 * recording/displaying the resulting ATS_Score (with an optional category
 * breakdown). The score-calling logic lives in the {@link useScore} hook.
 *
 * @module renderer/components/PreviewPane
 */

import { useEffect, useRef, useState } from "react";

import type { CVDocument } from "../../../shared/cv-document";
import {
    INITIAL_PREVIEW_STATE,
    reducePreview,
    reducePreviewError,
    type PreviewState,
} from "../state/previewState";
import { pageBadge } from "../state/pageBadge";
import { useScore } from "../state/useScore";

/** Debounce window for the live render loop (design.md: ≈400 ms). */
const RENDER_DEBOUNCE_MS = 400;

/** Props for {@link PreviewPane}. */
export interface PreviewPaneProps {
    /** The authoritative in-memory CV_Document to preview. */
    document: CVDocument;
}

/** Decode a base64 PDF payload into an object URL the `<iframe>` can display. */
function base64ToPdfUrl(base64: string): string {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: "application/pdf" });
    return URL.createObjectURL(blob);
}

/**
 * The right preview pane: a debounced live PDF preview of the current
 * CV_Document plus an Export PDF action.
 */
export function PreviewPane({ document }: PreviewPaneProps): React.JSX.Element {
    const [preview, setPreview] = useState<PreviewState>(INITIAL_PREVIEW_STATE);
    const [isRendering, setIsRendering] = useState(false);
    // The page count from the latest SUCCESSFUL compile (soft one-page guardrail).
    // Retained across compile failures, matching the last-good preview (Req 3.5).
    const [pageCount, setPageCount] = useState<number | null>(null);
    const [exportState, setExportState] = useState<
        { kind: "idle" | "busy" } | { kind: "saved"; path: string } | { kind: "error"; message: string }
    >({ kind: "idle" });

    // Validate (Req 9.1): score the current CV_Document and record the ATS_Score.
    const { state: score, validate } = useScore();

    // Debounced render loop (Req 3.3): whenever the CV_Document reference changes
    // (the controller produces a new object on every edit), wait ~400 ms of quiet
    // before asking the LaTeX_Renderer to render it. A trailing edit cancels the
    // pending call. `cancelled` guards against a stale response landing after a
    // newer edit superseded it.
    useEffect(() => {
        if (!window.api?.render) {
            return;
        }
        let cancelled = false;
        const timer = setTimeout(() => {
            setIsRendering(true);
            window.api
                .render(document)
                .then((result) => {
                    if (cancelled) {
                        return;
                    }
                    setPreview((prev) => reducePreview(prev, result));
                    // Update the page badge only on a successful compile; on failure
                    // keep the last-good count alongside the last-good preview.
                    if (result.compiled && result.pdfBase64) {
                        setPageCount(result.pageCount ?? null);
                    }
                })
                .catch((error: unknown) => {
                    if (cancelled) {
                        return;
                    }
                    const message = error instanceof Error ? error.message : String(error);
                    setPreview((prev) => reducePreviewError(prev, message));
                })
                .finally(() => {
                    if (!cancelled) {
                        setIsRendering(false);
                    }
                });
        }, RENDER_DEBOUNCE_MS);

        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [document]);

    // Derive (and lifecycle-manage) the object URL for the last-good PDF. The URL
    // is revoked when it changes or the pane unmounts so blobs are not leaked.
    const [pdfUrl, setPdfUrl] = useState<string | null>(null);
    const pdfUrlRef = useRef<string | null>(null);
    useEffect(() => {
        if (pdfUrlRef.current) {
            URL.revokeObjectURL(pdfUrlRef.current);
            pdfUrlRef.current = null;
        }
        if (preview.pdfBase64) {
            const url = base64ToPdfUrl(preview.pdfBase64);
            pdfUrlRef.current = url;
            setPdfUrl(url);
        } else {
            setPdfUrl(null);
        }
        return () => {
            if (pdfUrlRef.current) {
                URL.revokeObjectURL(pdfUrlRef.current);
                pdfUrlRef.current = null;
            }
        };
    }, [preview.pdfBase64]);

    // Export the current document to a user-chosen PDF location (Req 3.4).
    const handleExport = (): void => {
        if (!window.api?.export) {
            setExportState({ kind: "error", message: "Export is unavailable." });
            return;
        }
        setExportState({ kind: "busy" });
        window.api
            .export(document)
            .then((result) => {
                if (result.saved && result.path) {
                    setExportState({ kind: "saved", path: result.path });
                } else {
                    setExportState({ kind: "idle" });
                }
            })
            .catch((error: unknown) => {
                const message = error instanceof Error ? error.message : String(error);
                setExportState({ kind: "error", message });
            });
    };

    return (
        <section
            aria-label="CV preview"
            style={{
                display: "flex",
                flexDirection: "column",
                height: "100%",
                minHeight: 0,
                background: "#f4f5f7",
            }}
        >
            <header
                style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "0.75rem",
                    padding: "0.6rem 1rem",
                    borderBottom: "1px solid #d7dae0",
                    background: "#eceef1",
                }}
            >
                <span style={{ fontWeight: 600, color: "#2a2f36" }}>
                    Preview
                    {isRendering && (
                        <span style={{ marginLeft: "0.5rem", fontWeight: 400, color: "#667085", fontSize: "0.8rem" }}>
                            rendering…
                        </span>
                    )}
                    {(() => {
                        const badge = pageBadge(pageCount);
                        if (!badge) {
                            return null;
                        }
                        const ok = badge.tone === "ok";
                        return (
                            <span
                                role="status"
                                title={
                                    ok
                                        ? "Fits on one page"
                                        : "The university prefers one page; this CV currently overflows."
                                }
                                style={{
                                    marginLeft: "0.6rem",
                                    padding: "0.1rem 0.5rem",
                                    borderRadius: 999,
                                    fontSize: "0.72rem",
                                    fontWeight: 700,
                                    border: `1px solid ${ok ? "#abefc6" : "#fede9b"}`,
                                    background: ok ? "#ecfdf3" : "#fffaeb",
                                    color: ok ? "#067647" : "#b54708",
                                }}
                            >
                                {badge.label}
                            </span>
                        );
                    })()}
                </span>
                <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                    <button
                        type="button"
                        onClick={() => validate(document)}
                        disabled={score.status === "scoring"}
                        title="Score this CV against the hiring-agent scorer"
                        style={{
                            padding: "0.4rem 0.85rem",
                            border: "1px solid #6941c6",
                            borderRadius: 6,
                            background: "#ffffff",
                            color: "#6941c6",
                            fontSize: "0.82rem",
                            fontWeight: 600,
                            cursor: score.status === "scoring" ? "not-allowed" : "pointer",
                        }}
                    >
                        {score.status === "scoring" ? "Validating…" : "Validate (ATS)"}
                    </button>
                    <button
                        type="button"
                        onClick={handleExport}
                        disabled={exportState.kind === "busy"}
                        style={{
                            padding: "0.4rem 0.85rem",
                            border: "1px solid #6941c6",
                            borderRadius: 6,
                            background: exportState.kind === "busy" ? "#d9cdf3" : "#6941c6",
                            color: "#fff",
                            fontSize: "0.82rem",
                            fontWeight: 600,
                            cursor: exportState.kind === "busy" ? "not-allowed" : "pointer",
                        }}
                    >
                        {exportState.kind === "busy" ? "Exporting…" : "Export PDF"}
                    </button>
                </div>
            </header>

            {/* ATS_Score validation result (Req 9.1): the recorded score + optional breakdown. */}
            {score.atsScore !== null && (
                <div
                    role="status"
                    style={{
                        padding: "0.6rem 1rem",
                        background: "#f5f3ff",
                        borderBottom: "1px solid #d9cdf3",
                        color: "#4a1fb8",
                        fontSize: "0.82rem",
                    }}
                >
                    <div style={{ display: "flex", alignItems: "baseline", gap: "0.5rem" }}>
                        <strong style={{ fontSize: "1rem" }}>ATS score: {score.atsScore}</strong>
                        {score.status === "scoring" && (
                            <span style={{ color: "#667085", fontWeight: 400 }}>re-scoring…</span>
                        )}
                    </div>
                    {score.breakdown && (
                        <div
                            style={{
                                display: "flex",
                                flexWrap: "wrap",
                                gap: "0.35rem 0.85rem",
                                marginTop: "0.4rem",
                                color: "#5b3fb0",
                            }}
                        >
                            {score.breakdown.categories.map((c) => (
                                <span key={c.key}>
                                    {c.label}: {c.score}/{c.max}
                                </span>
                            ))}
                            <span>Bonus: +{score.breakdown.bonus}</span>
                            <span>Deductions: −{score.breakdown.deductions}</span>
                        </div>
                    )}
                </div>
            )}
            {score.status === "error" && (
                <div
                    role="alert"
                    style={{
                        padding: "0.5rem 1rem",
                        background: "#fef3f2",
                        borderBottom: "1px solid #fecdca",
                        color: "#b42318",
                        fontSize: "0.82rem",
                    }}
                >
                    Validation failed: {score.error}
                </div>
            )}

            {exportState.kind === "saved" && (
                <div
                    role="status"
                    style={{
                        padding: "0.5rem 1rem",
                        background: "#ecfdf3",
                        borderBottom: "1px solid #abefc6",
                        color: "#067647",
                        fontSize: "0.82rem",
                    }}
                >
                    Exported to {exportState.path}
                </div>
            )}
            {exportState.kind === "error" && (
                <div
                    role="alert"
                    style={{
                        padding: "0.5rem 1rem",
                        background: "#fef3f2",
                        borderBottom: "1px solid #fecdca",
                        color: "#b42318",
                        fontSize: "0.82rem",
                    }}
                >
                    Export failed: {exportState.message}
                </div>
            )}

            {/* Compile error (Req 3.5): shown above the RETAINED last-good preview. */}
            {preview.error && (
                <div
                    role="alert"
                    style={{
                        margin: "0.75rem 1rem 0",
                        border: "1px solid #fecdca",
                        background: "#fef3f2",
                        borderRadius: 6,
                        padding: "0.6rem 0.75rem",
                        color: "#7a271a",
                    }}
                >
                    <strong style={{ fontSize: "0.85rem" }}>
                        The CV could not be compiled. Showing the last successful preview.
                    </strong>
                    <pre
                        style={{
                            whiteSpace: "pre-wrap",
                            margin: "0.4rem 0 0",
                            maxHeight: "8rem",
                            overflow: "auto",
                            fontSize: "0.72rem",
                            color: "#912018",
                        }}
                    >
                        {preview.error}
                    </pre>
                </div>
            )}

            <div
                style={{
                    flex: 1,
                    minHeight: 0,
                    overflow: "auto",
                    display: "flex",
                    alignItems: pdfUrl ? "stretch" : "center",
                    justifyContent: "center",
                    padding: "1.5rem",
                }}
            >
                {pdfUrl ? (
                    <iframe
                        title="Rendered CV PDF preview"
                        src={pdfUrl}
                        style={{
                            width: "100%",
                            height: "100%",
                            minHeight: 0,
                            border: "1px solid #d7dae0",
                            borderRadius: 4,
                            background: "#ffffff",
                            boxShadow: "0 1px 4px rgba(0,0,0,0.08)",
                        }}
                    />
                ) : (
                    <div
                        style={{
                            width: "100%",
                            maxWidth: 640,
                            aspectRatio: "1 / 1.4142", // A4 portrait
                            background: "#ffffff",
                            border: "1px solid #d7dae0",
                            borderRadius: 4,
                            boxShadow: "0 1px 4px rgba(0,0,0,0.08)",
                            padding: "2rem",
                            boxSizing: "border-box",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            textAlign: "center",
                            color: "#98a2b3",
                            fontSize: "0.9rem",
                        }}
                    >
                        {preview.error
                            ? "No preview yet — fix the compilation error above to render the CV."
                            : isRendering
                                ? "Rendering preview…"
                                : "Edit the form to render a live preview of your CV."}
                    </div>
                )}
            </div>
        </section>
    );
}
