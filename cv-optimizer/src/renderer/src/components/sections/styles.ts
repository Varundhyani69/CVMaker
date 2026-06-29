/**
 * Shared inline styles for the CV section editors (Task 10.4).
 *
 * Feature: latex-cv-optimizer. Requirements: 4.1–4.7.
 *
 * The section editors in this folder are presentation-light, dependency-free
 * React components (no CSS framework in the project). These style objects keep
 * the look consistent with the existing {@link module:renderer/components/FormPane}
 * header fields so the composed left pane reads as one cohesive form.
 *
 * @module renderer/components/sections/styles
 */

import type { CSSProperties } from "react";

/** Vertical stack for a single labelled field (label above its control). */
export const fieldRowStyle: CSSProperties = {
    display: "flex",
    flexDirection: "column",
    gap: "0.25rem",
    marginBottom: "0.75rem",
};

/** Small, muted field label. */
export const labelStyle: CSSProperties = {
    fontSize: "0.8rem",
    fontWeight: 600,
    color: "#475467",
};

/** Standard text-input control. */
export const inputStyle: CSSProperties = {
    padding: "0.5rem 0.6rem",
    border: "1px solid #d0d5dd",
    borderRadius: 6,
    fontSize: "0.9rem",
    fontFamily: "inherit",
    width: "100%",
    boxSizing: "border-box",
};

/** Multi-line control for bullet text. */
export const textareaStyle: CSSProperties = {
    ...inputStyle,
    minHeight: "2.5rem",
    resize: "vertical",
};

/** Section group heading (matches the FormPane "Header" legend). */
export const legendStyle: CSSProperties = {
    fontSize: "0.95rem",
    fontWeight: 700,
    color: "#101828",
    marginBottom: "0.75rem",
};

/** Thin divider between sections. */
export const dividerStyle: CSSProperties = {
    border: "none",
    borderTop: "1px solid #eceef1",
    margin: "1rem 0",
};

/** Bordered card wrapping a single array entry (a project, award, …). */
export const entryCardStyle: CSSProperties = {
    border: "1px solid #e4e7ec",
    borderRadius: 8,
    padding: "0.75rem",
    marginBottom: "0.75rem",
    background: "#fcfcfd",
};

/** Header row inside an entry card (entry label + remove button). */
export const entryHeaderStyle: CSSProperties = {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: "0.5rem",
};

/** Muted entry label (e.g. "Project 1"). */
export const entryLabelStyle: CSSProperties = {
    fontSize: "0.8rem",
    fontWeight: 700,
    color: "#667085",
    textTransform: "uppercase",
    letterSpacing: "0.04em",
};

/** Subtle helper text under a control. */
export const hintStyle: CSSProperties = {
    margin: "0.15rem 0 0",
    fontSize: "0.72rem",
    color: "#98a2b3",
};

/** Primary "Add …" button. */
export const addButtonStyle: CSSProperties = {
    padding: "0.4rem 0.75rem",
    border: "1px dashed #b692f6",
    borderRadius: 6,
    background: "#f9f5ff",
    color: "#6941c6",
    fontSize: "0.82rem",
    fontWeight: 600,
    cursor: "pointer",
};

/** Small destructive "Remove" button. */
export const removeButtonStyle: CSSProperties = {
    padding: "0.2rem 0.5rem",
    border: "1px solid #fda29b",
    borderRadius: 6,
    background: "#fff",
    color: "#b42318",
    fontSize: "0.75rem",
    fontWeight: 600,
    cursor: "pointer",
};

/** Tiny remove ("×") button used for individual bullets. */
export const bulletRemoveStyle: CSSProperties = {
    padding: "0 0.45rem",
    border: "1px solid #d0d5dd",
    borderRadius: 6,
    background: "#fff",
    color: "#667085",
    fontSize: "0.9rem",
    lineHeight: 1.6,
    cursor: "pointer",
};

/** Row wrapper for a bullet input + its remove button. */
export const bulletRowStyle: CSSProperties = {
    display: "flex",
    gap: "0.4rem",
    alignItems: "flex-start",
    marginBottom: "0.4rem",
};
