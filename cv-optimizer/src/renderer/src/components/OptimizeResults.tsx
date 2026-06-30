/**
 * JD_Optimizer results presentation (Task 14.1).
 *
 * Feature: latex-cv-optimizer.
 * Requirements:
 *   8.1 — present the optimized CV_Document produced by the optimize loop.
 *   8.4 — when a Score_Plateau is reached, present the final optimized
 *         CV_Document with its ATS_Score and the stop reason.
 *   8.5 — render the optimized CV_Document through the SAME CV_Template the
 *         CV_Builder uses (the LaTeX_Renderer, via `window.api.render`).
 *   9.2 — compare the final ATS_Score to the original input CV_Document's score.
 *   9.3 — confirm the final ATS_Score is >= the original ATS_Score.
 *   9.4 — IF no candidate beat the original, present the ORIGINAL CV_Document and
 *         report that no honest improvement was found.
 *
 * This component takes the {@link OptimizeResult} returned by the Agent_Service
 * `/optimize` loop and renders the full results view: the headline outcome /
 * non-regression comparison, the final ATS_Score, the per-iteration score
 * history, the stop reason, and a live PDF preview of the final optimized
 * CV_Document rendered through the LaTeX_Renderer (Req 8.5) — reusing the exact
 * render → base64 → iframe path the CV_Builder's
 * {@link module:renderer/components/PreviewPane} uses.
 *
 * Presentation-only: the score/comparison derivation lives in the pure
 * {@link deriveOptimizeResultView}, and the final-PDF reconciliation reuses the
 * pure {@link reducePreview}. The `scorer_failure` branch is given a clearly
 * marked seam so task 14.2 can slot in the "last successfully scored document +
 * failure message" presentation without reworking this view.
 *
 * @module renderer/components/OptimizeResults
 */

import { useEffect, useMemo, useRef, useState } from "react";

import {
    createEmptyCVDocument,
    type CVDocument,
    type JSONResume,
} from "../../../shared/cv-document";
import type { OptimizeResult } from "../../../shared/ipc";
import { computeKeywordMatch } from "../../../shared/keyword-match";
import { deriveOptimizeResultView, formatScore } from "../state/optimizeResultView";
import { base64ToPdfUrl } from "../state/pdfPreview";
import {
    INITIAL_PREVIEW_STATE,
    reducePreview,
    reducePreviewError,
    type PreviewState,
} from "../state/previewState";

/** Props for {@link OptimizeResults}. */
export interface OptimizeResultsProps {
    /** The optimize loop result from `window.api.optimize`. */
    result: OptimizeResult;
    /** The target JD text, used to compute the JD keyword-match metric (Pure). */
    jd?: string;
    /** The original (input) resume, to show keyword match before→after. */
    originalResume?: JSONResume | null;
}

/**
 * Wrap the optimize loop's `final_cv_document` ({@link JSONResume}) into a
 * render-ready {@link CVDocument} so it can go through the same LaTeX_Renderer
 * the CV_Builder uses (Req 8.5). Mirrors `useJDOptimizer`'s `cvDocumentFromResume`.
 */
function wrapResumeForRender(resume: JSONResume): CVDocument {
    const name = resume.basics?.name?.trim() || "Optimized CV";
    return { ...createEmptyCVDocument(name), resume };
}

/** The JD_Optimizer final results + optimized-CV preview view. */
export function OptimizeResults({ result, jd, originalResume }: OptimizeResultsProps): React.JSX.Element {
    const view = useMemo(() => deriveOptimizeResultView(result), [result]);

    // JD keyword match (the real ATS keyword metric) for the FINAL CV, and for
    // the original input CV so we can show a before→after when they differ. This
    // is deterministic/instant and is shown SEPARATELY from the hiring-agent
    // quality score the loop optimizes — the two measure different things.
    const keywordMatch = useMemo(() => {
        const text = (jd ?? "").trim();
        if (!text) {
            return null;
        }
        const after = computeKeywordMatch(text, result.final_cv_document);
        if (after.total === 0) {
            return null;
        }
        const before = originalResume ? computeKeywordMatch(text, originalResume) : null;
        return { before, after };
    }, [jd, originalResume, result.final_cv_document]);

    // Render the final optimized CV_Document through the SAME LaTeX_Renderer the
    // CV_Builder uses (Req 8.5). We re-render whenever the returned document
    // changes; `cancelled` drops a stale response that lands after a newer run.
    const [preview, setPreview] = useState<PreviewState>(INITIAL_PREVIEW_STATE);
    const [isRendering, setIsRendering] = useState(false);
    const finalResume = result.final_cv_document;

    useEffect(() => {
        if (!window.api?.render) {
            return;
        }
        let cancelled = false;
        const doc = wrapResumeForRender(finalResume);
        setIsRendering(true);
        window.api
            .render(doc)
            .then((renderResult) => {
                if (cancelled) {
                    return;
                }
                setPreview((prev) => reducePreview(prev, renderResult));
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
        return () => {
            cancelled = true;
        };
    }, [finalResume]);

    // Manage the object URL lifecycle for the last-good PDF (revoke on change).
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

    const maxHistoryScore =
        view.bestHistoryScore !== null
            ? Math.max(view.bestHistoryScore, view.originalScore, view.finalScore)
            : Math.max(view.originalScore, view.finalScore);

    return (
        <section aria-label="Optimization results" style={resultsWrapStyle}>
            {/* ── Outcome banner + non-regression comparison (Req 9.2–9.4) ──────── */}
            <div
                role={view.outcome === "scorer_failure" ? "alert" : "status"}
                style={outcomeBannerStyle(view.outcome)}
            >
                <div style={{ fontWeight: 700, fontSize: "0.95rem" }}>
                    {view.comparisonHeadline}
                </div>
                <div style={{ marginTop: "0.25rem", fontSize: "0.85rem" }}>
                    {view.comparisonDetail}
                </div>
            </div>

            {/* ── Score summary: final + original (Req 8.4, 9.2) ───────────────── */}
            <div style={scoreRowStyle}>
                <div style={scoreCardStyle}>
                    <span style={scoreLabelStyle}>{view.finalScoreLabel}</span>
                    <span style={scoreValueStyle}>{formatScore(view.finalScore)}</span>
                </div>
                <div style={scoreCardStyle}>
                    <span style={scoreLabelStyle}>Original quality score</span>
                    <span style={{ ...scoreValueStyle, color: "#475467" }}>
                        {formatScore(view.originalScore)}
                    </span>
                </div>
                {view.showComparison && (
                    <div style={scoreCardStyle}>
                        <span style={scoreLabelStyle}>Change</span>
                        <span
                            style={{
                                ...scoreValueStyle,
                                color: view.improved ? "#067647" : "#475467",
                            }}
                        >
                            {view.delta > 0 ? "+" : ""}
                            {formatScore(view.delta)}
                        </span>
                    </div>
                )}
            </div>

            <p style={hintTextStyle}>
                This is the hiring-agent&apos;s <strong>resume-quality</strong> judgment
                (open-source, projects, production, skills) — a different axis from JD keyword
                matching. A strong CV can plateau here while still matching the JD&apos;s keywords
                well.
            </p>

            {/* ── JD keyword match (ATS) — the real keyword metric, shown separately ── */}
            {keywordMatch && (
                <div style={keywordMatchBoxStyle}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: "0.5rem", flexWrap: "wrap" }}>
                        <span style={{ fontWeight: 700, color: "#101828", fontSize: "0.9rem" }}>
                            JD keyword match (ATS)
                        </span>
                        <span style={{ fontWeight: 800, fontSize: "1.25rem", color: "#6941c6" }}>
                            {keywordMatch.before &&
                                keywordMatch.before.score !== keywordMatch.after.score && (
                                    <span style={{ color: "#98a2b3", fontWeight: 600, fontSize: "0.95rem" }}>
                                        {keywordMatch.before.score}% →{" "}
                                    </span>
                                )}
                            {keywordMatch.after.score}%
                        </span>
                    </div>
                    <p style={{ ...hintTextStyle, marginTop: "0.3rem" }}>
                        Your CV covers {keywordMatch.after.matched.length} of{" "}
                        {keywordMatch.after.total} detected JD keywords. Add more matches from the
                        &quot;Keyword match&quot; panel above (only ones you genuinely have).
                    </p>
                </div>
            )}

            {/* Non-regression guarantee note (Req 9.3) — not applicable to an
                interrupted run, which never completed the comparison (Req 8.6). */}
            {view.showComparison && (
                <p style={hintTextStyle}>
                    {view.nonRegressionHolds
                        ? "The optimizer never returns a CV that scores below your original."
                        : "Warning: the returned score is below the original — this should not happen."}
                </p>
            )}

            {/* ── Stop reason (Req 8.4) ────────────────────────────────────────── */}
            <div style={metaRowStyle}>
                <span style={metaLabelStyle}>Stopped because:</span>{" "}
                <span style={{ fontWeight: 600 }}>{view.stopReasonLabel}</span>
                {/* The scorer-failure detail is presented in the dedicated callout
                    below (Req 8.6), so it isn't duplicated here. */}
                {!view.isScorerFailure && view.message && (
                    <span style={{ color: "#667085" }}> — {view.message}</span>
                )}
            </div>

            {/* ── Scorer-failure presentation (Req 8.6) ────────────────────────── */}
            {view.isScorerFailure && (
                <div role="alert" style={scorerFailureStyle}>
                    <strong style={{ display: "block", marginBottom: "0.3rem" }}>
                        Scoring failed during optimization
                    </strong>
                    {view.scorerFailureMessage && (
                        <p style={{ margin: "0 0 0.4rem" }}>{view.scorerFailureMessage}</p>
                    )}
                    <p style={{ margin: 0 }}>
                        The optimizer stopped iterating and is showing the{" "}
                        <strong>last successfully scored CV</strong> below — its ATS score
                        of <strong>{formatScore(view.finalScore)}</strong> is the last one
                        recorded before scoring failed.
                    </p>
                </div>
            )}

            {/* ── Per-iteration score history (Req 8.4) ────────────────────────── */}
            <div style={{ marginTop: "1rem" }}>
                <h3 style={subheadingStyle}>Score history</h3>
                {view.history.length === 0 ? (
                    <p style={hintTextStyle}>
                        No optimization iterations ran{" "}
                        {view.isScorerFailure
                            ? "before scoring failed."
                            : "(the original already scored best)."}
                    </p>
                ) : (
                    <ol style={historyListStyle} aria-label="Per-iteration ATS score history">
                        {view.history.map((entry) => {
                            const widthPct =
                                maxHistoryScore > 0
                                    ? Math.max(2, (entry.score / maxHistoryScore) * 100)
                                    : 2;
                            const isBest = entry.score === view.bestHistoryScore;
                            return (
                                <li key={entry.iteration} style={historyRowStyle}>
                                    <span style={historyIterStyle}>#{entry.iteration}</span>
                                    <span style={historyBarTrackStyle}>
                                        <span
                                            style={{
                                                ...historyBarFillStyle,
                                                width: `${widthPct}%`,
                                                background: isBest ? "#6941c6" : "#b692f6",
                                            }}
                                        />
                                    </span>
                                    <span style={historyScoreStyle}>
                                        {formatScore(entry.score)}
                                    </span>
                                </li>
                            );
                        })}
                    </ol>
                )}
            </div>

            {/* ── Final optimized CV preview, rendered via the LaTeX_Renderer (Req 8.5) ── */}
            <div style={{ marginTop: "1rem" }}>
                <h3 style={subheadingStyle}>
                    {view.isScorerFailure ? "Last successfully scored CV" : "Final optimized CV"}
                    {isRendering && (
                        <span style={{ marginLeft: "0.5rem", fontWeight: 400, color: "#667085", fontSize: "0.8rem" }}>
                            rendering…
                        </span>
                    )}
                </h3>

                {preview.error && (
                    <div role="alert" style={previewErrorStyle}>
                        <strong style={{ fontSize: "0.85rem" }}>
                            The optimized CV could not be compiled.
                            {preview.pdfBase64 ? " Showing the last successful preview." : ""}
                        </strong>
                        <pre style={previewErrorLogStyle}>{preview.error}</pre>
                    </div>
                )}

                <div style={previewFrameWrapStyle}>
                    {pdfUrl ? (
                        <iframe
                            title="Optimized CV PDF preview"
                            src={pdfUrl}
                            style={previewIframeStyle}
                        />
                    ) : (
                        <div style={previewPlaceholderStyle}>
                            {preview.error
                                ? "No preview available — see the compilation error above."
                                : isRendering
                                    ? "Rendering the optimized CV…"
                                    : "Preparing the optimized CV preview…"}
                        </div>
                    )}
                </div>
            </div>
        </section>
    );
}

/* ── Presentation styles (consistent with the JD_Optimizer view) ─────────────── */

const resultsWrapStyle: React.CSSProperties = {
    border: "1px solid #e4e7ec",
    borderRadius: 10,
    padding: "1rem 1.1rem 1.1rem",
    marginTop: "1rem",
    background: "#fff",
};

function outcomeBannerStyle(outcome: "improved" | "no_improvement" | "scorer_failure"): React.CSSProperties {
    const palette =
        outcome === "improved"
            ? { bg: "#ecfdf3", border: "#abefc6", color: "#067647" }
            : outcome === "scorer_failure"
                ? { bg: "#fef3f2", border: "#fecdca", color: "#b42318" }
                : { bg: "#fffaeb", border: "#fedf89", color: "#b54708" };
    return {
        padding: "0.7rem 0.85rem",
        background: palette.bg,
        border: `1px solid ${palette.border}`,
        borderRadius: 8,
        color: palette.color,
    };
}

const scoreRowStyle: React.CSSProperties = {
    display: "flex",
    gap: "0.75rem",
    flexWrap: "wrap",
    marginTop: "0.85rem",
};

const keywordMatchBoxStyle: React.CSSProperties = {
    marginTop: "0.75rem",
    padding: "0.7rem 0.85rem",
    background: "#f9f5ff",
    border: "1px solid #e9d7fe",
    borderRadius: 8,
};

const scoreCardStyle: React.CSSProperties = {
    flex: "1 1 8rem",
    display: "flex",
    flexDirection: "column",
    gap: "0.2rem",
    padding: "0.65rem 0.75rem",
    border: "1px solid #e4e7ec",
    borderRadius: 8,
    background: "#fcfcfd",
};

const scoreLabelStyle: React.CSSProperties = {
    fontSize: "0.72rem",
    fontWeight: 600,
    color: "#667085",
    textTransform: "uppercase",
    letterSpacing: "0.04em",
};

const scoreValueStyle: React.CSSProperties = {
    fontSize: "1.4rem",
    fontWeight: 700,
    color: "#101828",
};

const hintTextStyle: React.CSSProperties = {
    margin: "0.5rem 0 0",
    fontSize: "0.75rem",
    color: "#98a2b3",
};

const metaRowStyle: React.CSSProperties = {
    marginTop: "0.75rem",
    fontSize: "0.85rem",
    color: "#475467",
};

const metaLabelStyle: React.CSSProperties = {
    color: "#667085",
};

const scorerFailureStyle: React.CSSProperties = {
    marginTop: "0.75rem",
    padding: "0.6rem 0.75rem",
    background: "#fef3f2",
    border: "1px solid #fecdca",
    borderRadius: 6,
    color: "#b42318",
    fontSize: "0.85rem",
};

const subheadingStyle: React.CSSProperties = {
    margin: "0 0 0.5rem",
    fontSize: "0.85rem",
    fontWeight: 700,
    color: "#101828",
};

const historyListStyle: React.CSSProperties = {
    listStyle: "none",
    margin: 0,
    padding: 0,
    display: "flex",
    flexDirection: "column",
    gap: "0.35rem",
};

const historyRowStyle: React.CSSProperties = {
    display: "flex",
    alignItems: "center",
    gap: "0.6rem",
};

const historyIterStyle: React.CSSProperties = {
    width: "2rem",
    fontSize: "0.78rem",
    fontWeight: 600,
    color: "#667085",
    flexShrink: 0,
};

const historyBarTrackStyle: React.CSSProperties = {
    flex: 1,
    height: "0.6rem",
    background: "#f2f4f7",
    borderRadius: 999,
    overflow: "hidden",
};

const historyBarFillStyle: React.CSSProperties = {
    display: "block",
    height: "100%",
    borderRadius: 999,
};

const historyScoreStyle: React.CSSProperties = {
    width: "3rem",
    textAlign: "right",
    fontSize: "0.82rem",
    fontWeight: 600,
    color: "#101828",
    flexShrink: 0,
};

const previewErrorStyle: React.CSSProperties = {
    border: "1px solid #fecdca",
    background: "#fef3f2",
    borderRadius: 6,
    padding: "0.6rem 0.75rem",
    color: "#7a271a",
    marginBottom: "0.6rem",
};

const previewErrorLogStyle: React.CSSProperties = {
    whiteSpace: "pre-wrap",
    margin: "0.4rem 0 0",
    maxHeight: "8rem",
    overflow: "auto",
    fontSize: "0.72rem",
    color: "#912018",
};

const previewFrameWrapStyle: React.CSSProperties = {
    border: "1px solid #d7dae0",
    borderRadius: 6,
    background: "#f4f5f7",
    height: "32rem",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
};

const previewIframeStyle: React.CSSProperties = {
    width: "100%",
    height: "100%",
    border: "none",
    background: "#fff",
};

const previewPlaceholderStyle: React.CSSProperties = {
    color: "#98a2b3",
    fontSize: "0.9rem",
    textAlign: "center",
    padding: "2rem",
};
