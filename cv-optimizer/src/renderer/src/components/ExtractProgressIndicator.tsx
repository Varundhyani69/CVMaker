/**
 * Shared PDF-extraction progress indicator.
 *
 * Feature: latex-cv-optimizer. Requirements: 6.1, 6.5.
 *
 * Extracted from the JD_Optimizer so the SAME progress UX can be reused by the
 * CV_Builder's "Import from PDF" action. While a local-LLM extraction is in
 * flight it shows a DETERMINATE bar with the current stage label
 * ("Extracting skills… 3/6") once the `/extract-stream` reports progress; before
 * any event arrives (or on the older buffered path) it falls back to an
 * INDETERMINATE bar plus a note that local extraction can take a few minutes.
 * Both modes show an elapsed-seconds timer so the long operation never looks
 * frozen.
 *
 * The view-model lives in {@link module:renderer/state/extractProgressState};
 * this component is pure presentation driven by that state plus an elapsed-time
 * count, so both the JD_Optimizer and the CV_Builder can render it identically.
 *
 * @module renderer/components/ExtractProgressIndicator
 */

import type { CSSProperties } from "react";

import {
    describeExtractProgress,
    formatElapsed,
    isDeterminate,
    type ExtractProgressState,
} from "../state/extractProgressState";
import { hintStyle } from "./sections/styles";

/** Props for {@link ExtractProgressIndicator}. */
export interface ExtractProgressIndicatorProps {
    /** The reconciled extraction-progress view-model. */
    progress: ExtractProgressState;
    /** Seconds elapsed since the extraction started. */
    elapsedSeconds: number;
}

/**
 * Progress indicator for an in-flight PDF extraction (Req 6.1). Determinate once
 * a positive `total` is known; indeterminate (with a "can take a few minutes"
 * note) until then. Always shows an elapsed-seconds timer.
 */
export function ExtractProgressIndicator({
    progress,
    elapsedSeconds,
}: ExtractProgressIndicatorProps): React.JSX.Element {
    const determinate = isDeterminate(progress);
    const label = describeExtractProgress(progress);
    const elapsed = formatElapsed(elapsedSeconds);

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
                    value={progress.completed}
                    max={progress.total}
                    aria-label={label}
                />
            ) : (
                // No `value` ⇒ the browser renders an indeterminate bar.
                <progress style={progressBarStyle} aria-label={label} />
            )}
            {!determinate && (
                <p style={hintStyle}>
                    Local extraction runs entirely on your machine and can take a few minutes.
                </p>
            )}
        </div>
    );
}

/* ── Presentation styles (shared with the JD_Optimizer's indicators) ─────────── */

/** Container for the PDF-extraction progress indicator. */
const progressContainerStyle: CSSProperties = {
    marginTop: "0.85rem",
    padding: "0.7rem 0.8rem",
    background: "#f8f9fc",
    border: "1px solid #e4e7ec",
    borderRadius: 8,
};

/** Row holding the stage label and the elapsed-seconds timer. */
const progressHeaderStyle: CSSProperties = {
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
const progressTimerStyle: CSSProperties = {
    fontVariantNumeric: "tabular-nums",
    color: "#6941c6",
    fontWeight: 700,
};

/** The determinate/indeterminate progress bar element. */
const progressBarStyle: CSSProperties = {
    width: "100%",
    height: "0.6rem",
};
