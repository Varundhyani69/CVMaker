/**
 * JD_Optimizer ingestion view (Task 13.1).
 *
 * Feature: latex-cv-optimizer.
 * Requirements:
 *   6.1 — ingest a CV by extracting from a PDF.
 *   6.2 — ingest a CV from a saved CV_Library document.
 *   6.3 — store the pasted/uploaded JD text as the optimization target.
 *   6.4 — IF optimization starts without a JD, prompt the user for one.
 *   6.5 — IF PDF extraction produces no valid CV, surface the extraction failure.
 *
 * This is the entry view for Feature 2. It collects the two optimizer inputs —
 * a CV (PDF import or a loaded library document) and a JD — and gates the
 * "Start optimization" action on a JD being present. State and ingestion logic
 * live in {@link module:renderer/state/useJDOptimizer}; this component is the
 * presentation layer. It is deliberately structured so task 13.3 (skill
 * recommendation + comfort gating) and task 14.1 (optimize loop + results) can
 * extend it without reworking ingestion.
 *
 * @module renderer/components/JDOptimizer
 */

import { useEffect, useMemo, useState } from "react";

import type { ComfortLevel, LibraryEntry } from "../../../shared/ipc";
import { computeKeywordMatch } from "../../../shared/keyword-match";
import { useJDOptimizer } from "../state/useJDOptimizer";
import { COMFORT_OPTIONS } from "../state/recommendationState";
import { ExtractProgressIndicator } from "./ExtractProgressIndicator";
import { KeywordMatchPanel } from "./KeywordMatchPanel";
import { TailorReviewPanel } from "./TailorReviewPanel";
import {
    describeBestScore,
    describeOptimizeProgress,
    formatElapsed as formatOptimizeElapsed,
    isDeterminate as isOptimizeDeterminate,
    progressFraction as optimizeProgressFraction,
    type OptimizeProgressState,
} from "../state/optimizeProgressState";
import { OptimizeResults } from "./OptimizeResults";
import {
    addButtonStyle,
    fieldRowStyle,
    hintStyle,
    inputStyle,
    labelStyle,
    legendStyle,
    textareaStyle,
} from "./sections/styles";

/** The JD_Optimizer ingestion + (gated) optimize-start view. */
export function JDOptimizer(): React.JSX.Element {
    const controller = useJDOptimizer();
    const [libraryEntries, setLibraryEntries] = useState<LibraryEntry[]>([]);
    const [selectedLibraryId, setSelectedLibraryId] = useState<string>("");

    // Load the CV_Library listing so the user can ingest a saved CV (Req 6.2).
    useEffect(() => {
        let cancelled = false;
        if (!window.api?.library?.list) {
            return;
        }
        window.api.library
            .list()
            .then((entries) => {
                if (!cancelled) {
                    setLibraryEntries(entries);
                }
            })
            .catch(() => {
                if (!cancelled) {
                    setLibraryEntries([]);
                }
            });
        return () => {
            cancelled = true;
        };
    }, []);

    const { cvDocument, jd, ingestStatus, jdPrompt, recommend, comfortMap, optimizeRun } =
        controller;
    const { extractProgress, extractElapsedSeconds } = controller;
    const { optimizeProgress, optimizeElapsedSeconds, tailor } = controller;
    const cvName = cvDocument?.resume.basics?.name?.trim() || cvDocument?.meta.name?.trim();

    const handleLoadFromLibrary = (): void => {
        if (selectedLibraryId) {
            void controller.ingestFromLibrary(selectedLibraryId);
        }
    };

    const gatedCount = Object.keys(comfortMap).length;

    // Deterministic, instant JD keyword-match report from the current CV + JD.
    const keywordReport = useMemo(
        () => computeKeywordMatch(jd.text, cvDocument?.resume ?? null),
        [jd.text, cvDocument]
    );
    const hasJdText = jd.text.trim().length > 0;

    return (
        <section
            aria-label="CV and job description optimizer"
            style={{
                height: "100%",
                minHeight: 0,
                overflow: "auto",
                padding: "1.25rem 1.5rem",
                maxWidth: 760,
                margin: "0 auto",
                boxSizing: "border-box",
            }}
        >
            {/* ── Step 1: ingest a CV (Req 6.1, 6.2) ─────────────────────────────── */}
            <fieldset style={fieldsetStyle}>
                <legend style={legendStyle}>1. Your current CV</legend>

                <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                    <button
                        type="button"
                        style={addButtonStyle}
                        onClick={() => void controller.ingestFromPdf()}
                        disabled={ingestStatus.kind === "extracting"}
                    >
                        {ingestStatus.kind === "extracting" ? "Importing…" : "Import from PDF"}
                    </button>
                </div>

                {ingestStatus.kind === "extracting" && (
                    <ExtractProgressIndicator
                        progress={extractProgress}
                        elapsedSeconds={extractElapsedSeconds}
                    />
                )}

                {libraryEntries.length > 0 && (
                    <div style={{ ...fieldRowStyle, marginTop: "0.85rem" }}>
                        <label style={labelStyle} htmlFor="jd-optimizer-library">
                            …or load a saved CV from your library
                        </label>
                        <div style={{ display: "flex", gap: "0.5rem" }}>
                            <select
                                id="jd-optimizer-library"
                                style={{ ...inputStyle, flex: 1 }}
                                value={selectedLibraryId}
                                onChange={(event) => setSelectedLibraryId(event.target.value)}
                            >
                                <option value="">Select a saved CV…</option>
                                {libraryEntries.map((entry) => (
                                    <option key={entry.id} value={entry.id}>
                                        {entry.name || entry.id}
                                    </option>
                                ))}
                            </select>
                            <button
                                type="button"
                                style={addButtonStyle}
                                onClick={handleLoadFromLibrary}
                                disabled={!selectedLibraryId || ingestStatus.kind === "extracting"}
                            >
                                Load
                            </button>
                        </div>
                    </div>
                )}

                {ingestStatus.kind === "error" && (
                    <div role="alert" style={errorBannerStyle}>
                        {ingestStatus.message}
                    </div>
                )}

                {cvDocument && ingestStatus.kind !== "error" && (
                    <div role="status" style={successBannerStyle}>
                        CV ready: <strong>{cvName || "Imported CV"}</strong>
                    </div>
                )}
            </fieldset>

            {/* ── Step 2: provide the JD (Req 6.3) ───────────────────────────────── */}
            <fieldset style={fieldsetStyle}>
                <legend style={legendStyle}>2. Target job description</legend>
                <div style={fieldRowStyle}>
                    <label style={labelStyle} htmlFor="jd-optimizer-text">
                        Paste the job description you want to optimize for
                    </label>
                    <textarea
                        id="jd-optimizer-text"
                        style={{ ...textareaStyle, minHeight: "10rem" }}
                        value={jd.text}
                        onChange={(event) => controller.setJD(event.target.value)}
                        placeholder="Paste the full job description here…"
                    />
                    <p style={hintStyle}>
                        The job description is stored locally as your optimization target.
                    </p>
                </div>
            </fieldset>

            {/* ── JD keyword match (ATS) — deterministic, instant ────────────────── */}
            <fieldset style={fieldsetStyle}>
                <legend style={legendStyle}>Keyword match (ATS)</legend>
                <KeywordMatchPanel
                    report={keywordReport}
                    hasCv={cvDocument !== null}
                    hasJd={hasJdText}
                    onAdd={(displays) => controller.applyKeywords(displays)}
                />

                {/* Bullet tailoring: an LLM pass that rephrases existing bullets to
                    mirror the JD's wording (honesty-gated, reviewed before applying). */}
                <div style={{ marginTop: "1rem", borderTop: "1px solid #eceef1", paddingTop: "0.85rem" }}>
                    <button
                        type="button"
                        style={addButtonStyle}
                        onClick={() => void controller.tailorBullets()}
                        disabled={!cvDocument || !hasJdText || tailor.kind === "loading"}
                    >
                        {tailor.kind === "loading"
                            ? "Tailoring bullets…"
                            : "Tailor my bullets to this JD"}
                    </button>
                    <p style={hintStyle}>
                        Rephrases your project &amp; experience bullets to match the JD&apos;s wording
                        using only what your CV already says. You review every change before it&apos;s
                        applied. Uses the local model, so it can take a minute.
                    </p>

                    {tailor.kind === "loading" && (
                        <p style={hintStyle}>Analyzing your bullets against the job description…</p>
                    )}
                    {tailor.kind === "error" && (
                        <div role="alert" style={errorBannerStyle}>
                            {tailor.message}
                        </div>
                    )}
                    {tailor.kind === "empty" && (
                        <div role="status" style={successBannerStyle}>
                            No honest rephrasing found — your bullets already align well with this JD.
                        </div>
                    )}
                    {tailor.kind === "loaded" && (
                        <TailorReviewPanel
                            entries={tailor.entries}
                            onApply={(approved) => controller.applyTailored(approved)}
                            onDismiss={() => controller.dismissTailor()}
                        />
                    )}
                </div>
            </fieldset>

            {/* ── Step 3: skill recommendations + comfort gating (Req 7.1, 7.2) ──── */}
            <fieldset style={fieldsetStyle}>
                <legend style={legendStyle}>3. Skill recommendations</legend>

                <button
                    type="button"
                    style={addButtonStyle}
                    onClick={() => void controller.getRecommendations()}
                    disabled={!cvDocument || recommend.status === "loading"}
                >
                    {recommend.status === "loading"
                        ? "Analyzing…"
                        : recommend.status === "loaded"
                            ? "Refresh recommendations"
                            : "Get recommendations"}
                </button>
                <p style={hintStyle}>
                    For each suggestion, choose how comfortable you are so the optimizer stays
                    honest.
                </p>

                {jdPrompt && (
                    <div role="alert" style={errorBannerStyle}>
                        {jdPrompt}
                    </div>
                )}
                {recommend.status === "error" && recommend.error && (
                    <div role="alert" style={errorBannerStyle}>
                        {recommend.error}
                    </div>
                )}
                {recommend.status === "loaded" && recommend.recommendations.length === 0 && (
                    <div role="status" style={successBannerStyle}>
                        No new skills to recommend — your CV already covers this job description.
                    </div>
                )}

                {recommend.recommendations.length > 0 && (
                    <ul style={{ listStyle: "none", margin: "0.85rem 0 0", padding: 0 }}>
                        {recommend.recommendations.map((rec) => (
                            <li key={rec.skill} style={recommendationCardStyle}>
                                <div style={{ marginBottom: "0.4rem" }}>
                                    <span style={{ fontWeight: 700 }}>{rec.skill}</span>
                                    {rec.targetSection && (
                                        <span style={targetSectionBadgeStyle}>
                                            {rec.targetSection}
                                        </span>
                                    )}
                                </div>
                                {rec.rationale && (
                                    <p style={{ margin: "0 0 0.5rem", fontSize: "0.82rem", color: "#475467" }}>
                                        {rec.rationale}
                                    </p>
                                )}
                                <div
                                    role="radiogroup"
                                    aria-label={`Comfort level for ${rec.skill}`}
                                    style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}
                                >
                                    {COMFORT_OPTIONS.map((option) => {
                                        const selected = rec.comfort === option.value;
                                        return (
                                            <button
                                                key={option.value}
                                                type="button"
                                                role="radio"
                                                aria-checked={selected}
                                                style={comfortButtonStyle(selected, option.value)}
                                                onClick={() =>
                                                    controller.setComfort(
                                                        rec.skill,
                                                        option.value as ComfortLevel
                                                    )
                                                }
                                            >
                                                {option.label}
                                            </button>
                                        );
                                    })}
                                </div>
                            </li>
                        ))}
                    </ul>
                )}
            </fieldset>

            {/* ── Step 4: run optimization (uses the comfort map; full results in 14.1) ── */}
            <div style={{ marginTop: "0.5rem" }}>
                <button
                    type="button"
                    style={{
                        ...addButtonStyle,
                        background: "#6941c6",
                        color: "#fff",
                        border: "1px solid #6941c6",
                        padding: "0.55rem 1.1rem",
                    }}
                    onClick={() => void controller.runOptimize()}
                    disabled={optimizeRun.kind === "running"}
                >
                    {optimizeRun.kind === "running" ? "Optimizing…" : "Run optimization"}
                </button>
                {optimizeRun.kind === "running" && (
                    <OptimizeProgressIndicator
                        progress={optimizeProgress}
                        elapsedSeconds={optimizeElapsedSeconds}
                    />
                )}
                {gatedCount > 0 && (
                    <p style={hintStyle}>
                        {gatedCount} skill{gatedCount === 1 ? "" : "s"} gated by comfort level.
                    </p>
                )}

                {!cvDocument && jdPrompt === null && optimizeRun.kind === "idle" && (
                    <p style={hintStyle}>Import a CV and add a job description to begin.</p>
                )}
                {optimizeRun.kind === "error" && (
                    <div role="alert" style={errorBannerStyle}>
                        {optimizeRun.message}
                    </div>
                )}
            </div>

            {/* ── Step 5: results presentation (Req 8.1, 8.4, 8.5, 9.2–9.4) ─────── */}
            {optimizeRun.kind === "done" && (
                <OptimizeResults
                    result={optimizeRun.result}
                    jd={jd.text}
                    originalResume={cvDocument?.resume ?? null}
                />
            )}
        </section>
    );
}

/**
 * Progress indicator for the in-flight optimization (Req 8.1, 8.4). Shows a
 * DETERMINATE bar with the current stage label ("Optimizing — iteration 2/5…")
 * once the `/optimize-stream` reports an iteration cap; before any event arrives
 * (or on the older buffered path) it falls back to an INDETERMINATE bar plus a
 * note that the local optimize loop can take a few minutes. Both modes show an
 * elapsed-seconds timer (so the long, many-call local-LLM loop never looks
 * frozen) and, once known, the running best ATS score as it updates.
 */
function OptimizeProgressIndicator({
    progress,
    elapsedSeconds,
}: {
    progress: OptimizeProgressState;
    elapsedSeconds: number;
}): React.JSX.Element {
    const determinate = isOptimizeDeterminate(progress);
    const label = describeOptimizeProgress(progress);
    const elapsed = formatOptimizeElapsed(elapsedSeconds);
    const fraction = optimizeProgressFraction(progress);
    const best = describeBestScore(progress);

    return (
        <div role="status" aria-live="polite" style={progressContainerStyle}>
            <div style={progressHeaderStyle}>
                <span>{label}</span>
                <span style={progressTimerStyle} aria-label={`Elapsed ${elapsed}`}>
                    {elapsed}
                </span>
            </div>
            {determinate ? (
                <progress
                    style={progressBarStyle}
                    value={fraction}
                    max={1}
                    aria-label={label}
                />
            ) : (
                // No `value` ⇒ the browser renders an indeterminate bar.
                <progress style={progressBarStyle} aria-label={label} />
            )}
            {best && (
                <p style={{ ...hintStyle, color: "#067647", fontWeight: 600 }}>{best}</p>
            )}
            {!determinate && (
                <p style={hintStyle}>
                    Local optimization runs entirely on your machine and can take a few minutes.
                </p>
            )}
        </div>
    );
}

/* ── Local presentation styles (consistent with the section editors) ─────────── */
const fieldsetStyle: React.CSSProperties = {
    border: "1px solid #e4e7ec",
    borderRadius: 10,
    padding: "1rem 1.1rem 1.1rem",
    marginBottom: "1.25rem",
};

/** Container for the PDF-extraction progress indicator. */
const progressContainerStyle: React.CSSProperties = {
    marginTop: "0.85rem",
    padding: "0.7rem 0.8rem",
    background: "#f8f9fc",
    border: "1px solid #e4e7ec",
    borderRadius: 8,
};

/** Row holding the stage label and the elapsed-seconds timer. */
const progressHeaderStyle: React.CSSProperties = {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "baseline",
    gap: "0.75rem",
    fontSize: "0.85rem",
    fontWeight: 600,
    color: "#344054",
    marginBottom: "0.45rem",
};

/** Monospace-ish elapsed timer pill. */
const progressTimerStyle: React.CSSProperties = {
    fontVariantNumeric: "tabular-nums",
    color: "#6941c6",
    fontWeight: 700,
};

/** The determinate/indeterminate progress bar element. */
const progressBarStyle: React.CSSProperties = {
    width: "100%",
    height: "0.6rem",
};

const errorBannerStyle: React.CSSProperties = {
    marginTop: "0.85rem",
    padding: "0.6rem 0.75rem",
    background: "#fef3f2",
    border: "1px solid #fecdca",
    borderRadius: 6,
    color: "#b42318",
    fontSize: "0.85rem",
};

const successBannerStyle: React.CSSProperties = {
    marginTop: "0.85rem",
    padding: "0.6rem 0.75rem",
    background: "#ecfdf3",
    border: "1px solid #abefc6",
    borderRadius: 6,
    color: "#067647",
    fontSize: "0.85rem",
};

/** Card wrapping a single Skill_Recommendation + its comfort control. */
const recommendationCardStyle: React.CSSProperties = {
    border: "1px solid #e4e7ec",
    borderRadius: 8,
    padding: "0.75rem",
    marginBottom: "0.6rem",
    background: "#fcfcfd",
};

/** Small pill showing the recommendation's target CV_Section. */
const targetSectionBadgeStyle: React.CSSProperties = {
    marginLeft: "0.5rem",
    padding: "0.05rem 0.45rem",
    borderRadius: 999,
    background: "#eef2ff",
    color: "#3538cd",
    fontSize: "0.7rem",
    fontWeight: 600,
};

/** A comfort-level choice button; highlighted when selected, with intent color. */
function comfortButtonStyle(selected: boolean, value: ComfortLevel): React.CSSProperties {
    const accent =
        value === "i_know_this" ? "#067647" : value === "somewhat" ? "#b54708" : "#b42318";
    return {
        padding: "0.3rem 0.6rem",
        borderRadius: 6,
        border: `1px solid ${selected ? accent : "#d0d5dd"}`,
        background: selected ? accent : "#fff",
        color: selected ? "#fff" : "#475467",
        fontSize: "0.78rem",
        fontWeight: 600,
        cursor: "pointer",
    };
}
