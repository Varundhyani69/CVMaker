/**
 * JD keyword-match panel (ATS keyword optimization).
 *
 * Feature: latex-cv-optimizer (JD keyword optimization).
 *
 * Shows how well the ingested CV covers the target JD's keywords — a real
 * ATS-style keyword-match percentage that the hiring-agent *quality* score does
 * not capture. It lists matched keywords (green) and missing ones (sorted by JD
 * importance), and lets the user check the ones they genuinely have and add them
 * to the CV's Skills in one click. Insertion is deterministic and instant (no
 * LLM), so the match % updates immediately.
 *
 * The analysis is PURE ({@link computeKeywordMatch}); this component is just its
 * presentation plus the honesty gate (the user explicitly checks skills they
 * own before adding). It never fabricates: nothing is added unless checked.
 *
 * @module renderer/components/KeywordMatchPanel
 */

import { useMemo, useState } from "react";

import type { JdKeyword, KeywordMatchReport } from "../../../shared/keyword-match";

/** Props for {@link KeywordMatchPanel}. */
export interface KeywordMatchPanelProps {
    /** The coverage report for the current CV against the current JD. */
    report: KeywordMatchReport;
    /** Whether a CV has been ingested (drives the empty-state copy). */
    hasCv: boolean;
    /** Whether a non-empty JD is present (drives the empty-state copy). */
    hasJd: boolean;
    /** Add the user-confirmed keyword displays to the CV's Skills. */
    onAdd: (displays: string[]) => void;
}

/** Color for the match-percentage based on coverage band. */
function scoreColor(score: number): string {
    if (score >= 80) return "#067647";
    if (score >= 50) return "#b54708";
    return "#b42318";
}

/** The JD keyword-match panel. */
export function KeywordMatchPanel({
    report,
    hasCv,
    hasJd,
    onAdd,
}: KeywordMatchPanelProps): React.JSX.Element {
    const [selected, setSelected] = useState<Set<string>>(new Set());

    // Keep selection in sync with the current missing set: once a keyword is
    // added (and becomes matched) it leaves `missing`, so drop it from selection.
    const missingDisplays = useMemo(
        () => new Set(report.missing.map((k) => k.display)),
        [report.missing]
    );
    const effectiveSelected = useMemo(
        () => [...selected].filter((d) => missingDisplays.has(d)),
        [selected, missingDisplays]
    );

    const toggle = (display: string): void => {
        setSelected((previous) => {
            const next = new Set(previous);
            if (next.has(display)) {
                next.delete(display);
            } else {
                next.add(display);
            }
            return next;
        });
    };

    const handleAdd = (): void => {
        if (effectiveSelected.length === 0) {
            return;
        }
        onAdd(effectiveSelected);
        setSelected(new Set());
    };

    // ── Empty states ────────────────────────────────────────────────────────
    if (!hasCv) {
        return <p style={hintStyle}>Import or load a CV to see your JD keyword match.</p>;
    }
    if (!hasJd) {
        return (
            <p style={hintStyle}>
                Paste a job description above to see how well your CV matches its keywords.
            </p>
        );
    }
    if (report.total === 0) {
        return (
            <p style={hintStyle}>
                No recognized tech keywords were found in this job description yet.
            </p>
        );
    }

    return (
        <div>
            {/* Score header + bar */}
            <div style={scoreRowStyle}>
                <div>
                    <span style={{ fontSize: "1.9rem", fontWeight: 800, color: scoreColor(report.score) }}>
                        {report.score}%
                    </span>
                    <span style={{ marginLeft: "0.5rem", color: "#475467", fontSize: "0.85rem" }}>
                        JD keyword match
                    </span>
                </div>
                <span style={{ color: "#667085", fontSize: "0.82rem" }}>
                    {report.matched.length} of {report.total} keywords matched
                </span>
            </div>
            <div style={barTrackStyle}>
                <div
                    style={{
                        ...barFillStyle,
                        width: `${report.score}%`,
                        background: scoreColor(report.score),
                    }}
                    aria-hidden
                />
            </div>

            {/* Matched keywords */}
            {report.matched.length > 0 && (
                <div style={{ marginTop: "0.9rem" }}>
                    <div style={groupLabelStyle}>Matched ({report.matched.length})</div>
                    <div style={chipsWrapStyle}>
                        {report.matched.map((kw) => (
                            <span key={kw.display} style={matchedChipStyle}>
                                ✓ {kw.display}
                            </span>
                        ))}
                    </div>
                </div>
            )}

            {/* Missing keywords with honesty-gated selection */}
            {report.missing.length > 0 ? (
                <div style={{ marginTop: "1rem" }}>
                    <div style={groupLabelStyle}>
                        Missing from your CV ({report.missing.length})
                    </div>
                    <p style={{ ...hintStyle, marginTop: 0 }}>
                        Check only the skills you genuinely have — checked skills are added to
                        your Skills section.
                    </p>
                    <div style={chipsWrapStyle}>
                        {report.missing.map((kw: JdKeyword) => {
                            const isSelected = effectiveSelected.includes(kw.display);
                            return (
                                <label
                                    key={kw.display}
                                    style={missingChipStyle(isSelected)}
                                    title={`${kw.category} • appears ${kw.frequency}× in the JD`}
                                >
                                    <input
                                        type="checkbox"
                                        checked={isSelected}
                                        onChange={() => toggle(kw.display)}
                                        style={{ margin: 0 }}
                                    />
                                    {kw.display}
                                </label>
                            );
                        })}
                    </div>
                    <button
                        type="button"
                        style={effectiveSelected.length > 0 ? addButtonStyle : addButtonDisabledStyle}
                        disabled={effectiveSelected.length === 0}
                        onClick={handleAdd}
                    >
                        Add {effectiveSelected.length || ""} selected skill
                        {effectiveSelected.length === 1 ? "" : "s"} to my CV
                    </button>
                </div>
            ) : (
                <div role="status" style={allMatchedStyle}>
                    Your CV covers every keyword detected in this job description.
                </div>
            )}
        </div>
    );
}

/* ── styles ───────────────────────────────────────────────────────────────── */
const hintStyle: React.CSSProperties = {
    margin: "0.4rem 0 0",
    fontSize: "0.82rem",
    color: "#667085",
};

const scoreRowStyle: React.CSSProperties = {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "baseline",
    gap: "0.75rem",
    flexWrap: "wrap",
};

const barTrackStyle: React.CSSProperties = {
    marginTop: "0.5rem",
    height: "0.55rem",
    width: "100%",
    background: "#eceef1",
    borderRadius: 999,
    overflow: "hidden",
};

const barFillStyle: React.CSSProperties = {
    height: "100%",
    borderRadius: 999,
    transition: "width 200ms ease",
};

const groupLabelStyle: React.CSSProperties = {
    fontSize: "0.72rem",
    fontWeight: 700,
    color: "#98a2b3",
    textTransform: "uppercase",
    letterSpacing: "0.04em",
    marginBottom: "0.4rem",
};

const chipsWrapStyle: React.CSSProperties = {
    display: "flex",
    flexWrap: "wrap",
    gap: "0.4rem",
};

const matchedChipStyle: React.CSSProperties = {
    padding: "0.25rem 0.6rem",
    borderRadius: 999,
    background: "#ecfdf3",
    border: "1px solid #abefc6",
    color: "#067647",
    fontSize: "0.8rem",
    fontWeight: 600,
};

function missingChipStyle(selected: boolean): React.CSSProperties {
    return {
        display: "inline-flex",
        alignItems: "center",
        gap: "0.35rem",
        padding: "0.25rem 0.6rem",
        borderRadius: 999,
        background: selected ? "#f9f5ff" : "#fff",
        border: `1px solid ${selected ? "#b692f6" : "#fda29b"}`,
        color: selected ? "#6941c6" : "#b42318",
        fontSize: "0.8rem",
        fontWeight: 600,
        cursor: "pointer",
    };
}

const addButtonStyle: React.CSSProperties = {
    marginTop: "0.85rem",
    padding: "0.45rem 0.85rem",
    border: "1px solid #6941c6",
    borderRadius: 6,
    background: "#6941c6",
    color: "#fff",
    fontSize: "0.85rem",
    fontWeight: 600,
    cursor: "pointer",
};

const addButtonDisabledStyle: React.CSSProperties = {
    ...addButtonStyle,
    background: "#e9d7fe",
    border: "1px solid #e9d7fe",
    color: "#fff",
    cursor: "not-allowed",
};

const allMatchedStyle: React.CSSProperties = {
    marginTop: "1rem",
    padding: "0.6rem 0.75rem",
    background: "#ecfdf3",
    border: "1px solid #abefc6",
    borderRadius: 6,
    color: "#067647",
    fontSize: "0.85rem",
    fontWeight: 600,
};
