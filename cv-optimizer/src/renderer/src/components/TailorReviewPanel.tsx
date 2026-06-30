/**
 * Review panel for JD-tailored CV bullets (honesty gate).
 *
 * Feature: latex-cv-optimizer (JD keyword optimization — bullet tailoring).
 *
 * The `/tailor-bullets` endpoint proposes rephrased bullets for project/work
 * entries so they mirror the JD's terminology. This panel shows each proposed
 * change as a before→after for the user to review, and applies ONLY the entries
 * the user approves — the final honesty gate, since the user confirms each
 * rephrase is truthful before it touches the CV.
 *
 * @module renderer/components/TailorReviewPanel
 */

import { useMemo, useState } from "react";

import type { TailoredEntry } from "../../../shared/ipc";

/** Props for {@link TailorReviewPanel}. */
export interface TailorReviewPanelProps {
    /** The proposed tailored entries (before/after) to review. */
    entries: TailoredEntry[];
    /** Apply the approved subset of entries to the CV. */
    onApply: (approved: TailoredEntry[]) => void;
    /** Discard all proposals without applying any. */
    onDismiss: () => void;
}

/** Stable key for an entry (kind + index). */
function entryKey(entry: TailoredEntry): string {
    return `${entry.kind}:${entry.index}`;
}

/** Review + approve JD-tailored bullet changes before applying them. */
export function TailorReviewPanel({
    entries,
    onApply,
    onDismiss,
}: TailorReviewPanelProps): React.JSX.Element {
    // Default every proposed entry to approved; the user unchecks any rephrase
    // that isn't truthful or that they dislike before applying.
    const [approved, setApproved] = useState<Set<string>>(
        () => new Set(entries.map(entryKey))
    );

    const toggle = (key: string): void => {
        setApproved((previous) => {
            const next = new Set(previous);
            if (next.has(key)) {
                next.delete(key);
            } else {
                next.add(key);
            }
            return next;
        });
    };

    const approvedEntries = useMemo(
        () => entries.filter((e) => approved.has(entryKey(e))),
        [entries, approved]
    );

    return (
        <div style={wrapStyle}>
            <p style={introStyle}>
                Review each rephrase below. These mirror your job description&apos;s wording using
                only what your CV already describes — uncheck anything that isn&apos;t accurate, then
                apply.
            </p>

            {entries.map((entry) => {
                const key = entryKey(entry);
                const isApproved = approved.has(key);
                return (
                    <div key={key} style={entryCardStyle(isApproved)}>
                        <label style={entryHeaderStyle}>
                            <input
                                type="checkbox"
                                checked={isApproved}
                                onChange={() => toggle(key)}
                            />
                            <span style={{ fontWeight: 700 }}>{entry.name}</span>
                            <span style={kindBadgeStyle}>
                                {entry.kind === "project" ? "Project" : "Experience"}
                            </span>
                        </label>

                        <ul style={bulletListStyle}>
                            {entry.tailored.map((tailored, i) => {
                                const original = entry.original[i] ?? "";
                                const changed = tailored !== original;
                                return (
                                    <li key={i} style={{ marginBottom: "0.5rem" }}>
                                        {changed && (
                                            <div style={beforeStyle}>{original}</div>
                                        )}
                                        <div style={changed ? afterStyle : unchangedStyle}>
                                            {tailored}
                                        </div>
                                    </li>
                                );
                            })}
                        </ul>
                    </div>
                );
            })}

            <div style={actionRowStyle}>
                <button
                    type="button"
                    style={approvedEntries.length > 0 ? applyButtonStyle : applyDisabledStyle}
                    disabled={approvedEntries.length === 0}
                    onClick={() => onApply(approvedEntries)}
                >
                    Apply {approvedEntries.length} approved change
                    {approvedEntries.length === 1 ? "" : "s"}
                </button>
                <button type="button" style={dismissButtonStyle} onClick={onDismiss}>
                    Discard all
                </button>
            </div>
        </div>
    );
}

/* ── styles ───────────────────────────────────────────────────────────────── */
const wrapStyle: React.CSSProperties = { marginTop: "0.85rem" };

const introStyle: React.CSSProperties = {
    margin: "0 0 0.75rem",
    fontSize: "0.82rem",
    color: "#475467",
};

function entryCardStyle(approved: boolean): React.CSSProperties {
    return {
        border: `1px solid ${approved ? "#b692f6" : "#e4e7ec"}`,
        background: approved ? "#fcfaff" : "#fff",
        borderRadius: 8,
        padding: "0.7rem 0.8rem",
        marginBottom: "0.6rem",
    };
}

const entryHeaderStyle: React.CSSProperties = {
    display: "flex",
    alignItems: "center",
    gap: "0.5rem",
    cursor: "pointer",
    marginBottom: "0.5rem",
};

const kindBadgeStyle: React.CSSProperties = {
    padding: "0.05rem 0.45rem",
    borderRadius: 999,
    background: "#eef2ff",
    color: "#3538cd",
    fontSize: "0.7rem",
    fontWeight: 600,
};

const bulletListStyle: React.CSSProperties = {
    listStyle: "none",
    margin: 0,
    padding: 0,
};

const beforeStyle: React.CSSProperties = {
    fontSize: "0.8rem",
    color: "#98a2b3",
    textDecoration: "line-through",
    marginBottom: "0.15rem",
};

const afterStyle: React.CSSProperties = {
    fontSize: "0.84rem",
    color: "#101828",
    background: "#ecfdf3",
    borderLeft: "3px solid #12b76a",
    padding: "0.2rem 0.5rem",
    borderRadius: 4,
};

const unchangedStyle: React.CSSProperties = {
    fontSize: "0.84rem",
    color: "#667085",
};

const actionRowStyle: React.CSSProperties = {
    display: "flex",
    gap: "0.5rem",
    marginTop: "0.5rem",
};

const applyButtonStyle: React.CSSProperties = {
    padding: "0.45rem 0.9rem",
    border: "1px solid #6941c6",
    borderRadius: 6,
    background: "#6941c6",
    color: "#fff",
    fontSize: "0.85rem",
    fontWeight: 600,
    cursor: "pointer",
};

const applyDisabledStyle: React.CSSProperties = {
    ...applyButtonStyle,
    background: "#e9d7fe",
    border: "1px solid #e9d7fe",
    cursor: "not-allowed",
};

const dismissButtonStyle: React.CSSProperties = {
    padding: "0.45rem 0.9rem",
    border: "1px solid #d0d5dd",
    borderRadius: 6,
    background: "#fff",
    color: "#475467",
    fontSize: "0.85rem",
    fontWeight: 600,
    cursor: "pointer",
};
