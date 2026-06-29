/**
 * Reusable form-field primitives for the CV section editors (Task 10.4).
 *
 * Feature: latex-cv-optimizer. Requirements: 4.1–4.7.
 *
 * These small, controlled components are the building blocks every section
 * editor composes. They are deliberately "dumb": each renders the value passed
 * to it (derived from the authoritative CV_Document) and reports edits through a
 * callback, so the owning section can route the change through the
 * {@link module:renderer/state/useCVDocument} controller (path-based `editField`
 * for scalars, `updateResume` for structural array changes). Keeping them
 * controlled-by-model means the in-memory CV_Document stays the single source of
 * truth (Req 3.2).
 *
 * @module renderer/components/sections/fields
 */

import type { CSSProperties } from "react";

import {
    addButtonStyle,
    bulletRemoveStyle,
    bulletRowStyle,
    entryCardStyle,
    entryHeaderStyle,
    entryLabelStyle,
    fieldRowStyle,
    hintStyle,
    inputStyle,
    labelStyle,
    legendStyle,
    removeButtonStyle,
    textareaStyle,
} from "./styles";

/** Props for {@link TextField}. */
export interface TextFieldProps {
    /** Stable id used to associate the label and control. */
    id: string;
    /** Visible field label. */
    label: string;
    /** Current value from the model (`null`/`undefined` render as empty). */
    value: string | null | undefined;
    /** Called with the raw input string on every edit. */
    onChange: (value: string) => void;
    /** Optional placeholder text. */
    placeholder?: string;
    /** Optional HTML input type (defaults to `"text"`). */
    type?: string;
    /** Optional helper text rendered beneath the control. */
    hint?: string;
}

/**
 * A single labelled, controlled text input. Empty model values display as an
 * empty string; the raw string is forwarded to {@link TextFieldProps.onChange}
 * (the section decides whether to store `null` for emptied optional fields).
 */
export function TextField({
    id,
    label,
    value,
    onChange,
    placeholder,
    type = "text",
    hint,
}: TextFieldProps): React.JSX.Element {
    return (
        <div style={fieldRowStyle}>
            <label htmlFor={id} style={labelStyle}>
                {label}
            </label>
            <input
                id={id}
                style={inputStyle}
                type={type}
                value={value ?? ""}
                placeholder={placeholder}
                onChange={(event) => onChange(event.target.value)}
            />
            {hint && <p style={hintStyle}>{hint}</p>}
        </div>
    );
}

/** Props for {@link CommaListField}. */
export interface CommaListFieldProps {
    /** Stable id used to associate the label and control. */
    id: string;
    /** Visible field label. */
    label: string;
    /** Current list from the model (rendered comma-joined). */
    value: readonly string[] | null | undefined;
    /** Called with the parsed list (split on commas, trimmed). */
    onChange: (value: string[]) => void;
    /** Optional placeholder text. */
    placeholder?: string;
    /** Optional helper text rendered beneath the control. */
    hint?: string;
}

/**
 * Parse a comma-separated input string into a list of values.
 *
 * Splits on commas and trims each segment. Empty segments are PRESERVED (e.g.
 * `"React, "` → `["React", ""]`) so a trailing comma the user is mid-typing is
 * not destroyed on the keystroke; the LaTeX_Renderer filters empty values at
 * render time. A blank string yields an empty list.
 */
export function parseCommaList(raw: string): string[] {
    if (raw.trim() === "") {
        return [];
    }
    return raw.split(",").map((segment) => segment.trim());
}

/**
 * A labelled input for a comma-separated list (skills keywords, project
 * technologies). The model array is shown joined by `", "`; edits are parsed
 * back into an array via {@link parseCommaList}.
 */
export function CommaListField({
    id,
    label,
    value,
    onChange,
    placeholder,
    hint,
}: CommaListFieldProps): React.JSX.Element {
    return (
        <div style={fieldRowStyle}>
            <label htmlFor={id} style={labelStyle}>
                {label}
            </label>
            <input
                id={id}
                style={inputStyle}
                type="text"
                value={(value ?? []).join(", ")}
                placeholder={placeholder}
                onChange={(event) => onChange(parseCommaList(event.target.value))}
            />
            {hint && <p style={hintStyle}>{hint}</p>}
        </div>
    );
}

/** Props for {@link BulletListEditor}. */
export interface BulletListEditorProps {
    /** Stable id prefix for the bullet inputs. */
    idPrefix: string;
    /** Group label (e.g. "Highlights"). */
    label: string;
    /** Current bullet list from the model. */
    bullets: readonly string[] | null | undefined;
    /** Edit a single bullet's text at `index`. */
    onChangeBullet: (index: number, value: string) => void;
    /** Append a new empty bullet. */
    onAddBullet: () => void;
    /** Remove the bullet at `index`. */
    onRemoveBullet: (index: number) => void;
    /** Optional placeholder for each bullet input. */
    placeholder?: string;
}

/**
 * An editor for an ordered list of bullet strings (project / experience
 * highlights). Each bullet is a multi-line control with a remove button, plus an
 * "Add bullet" action. Bullet text edits are reported per-index so the section
 * can apply a path-precise `editField` on exactly that bullet (Req 3.2), while
 * add/remove are reported as structural operations.
 */
export function BulletListEditor({
    idPrefix,
    label,
    bullets,
    onChangeBullet,
    onAddBullet,
    onRemoveBullet,
    placeholder,
}: BulletListEditorProps): React.JSX.Element {
    const list = bullets ?? [];
    return (
        <div style={{ marginBottom: "0.5rem" }}>
            <span style={{ ...labelStyle, display: "block", marginBottom: "0.35rem" }}>{label}</span>
            {list.map((bullet, index) => (
                <div key={index} style={bulletRowStyle}>
                    <textarea
                        id={`${idPrefix}-${index}`}
                        style={textareaStyle}
                        value={bullet}
                        placeholder={placeholder}
                        onChange={(event) => onChangeBullet(index, event.target.value)}
                    />
                    <button
                        type="button"
                        style={bulletRemoveStyle}
                        aria-label={`Remove bullet ${index + 1}`}
                        title="Remove bullet"
                        onClick={() => onRemoveBullet(index)}
                    >
                        ×
                    </button>
                </div>
            ))}
            <button type="button" style={addButtonStyle} onClick={onAddBullet}>
                + Add bullet
            </button>
        </div>
    );
}

/** Props for {@link SectionShell}. */
export interface SectionShellProps {
    /** The section heading shown as the fieldset legend. */
    title: string;
    /** Optional description shown under the heading. */
    description?: string;
    /** The section's editable controls. */
    children: React.ReactNode;
}

/**
 * A `fieldset`/`legend` wrapper giving every section editor a consistent header
 * and grouping, matching the existing Header block in the FormPane.
 */
export function SectionShell({
    title,
    description,
    children,
}: SectionShellProps): React.JSX.Element {
    return (
        <fieldset style={{ border: "none", margin: 0, padding: 0 }}>
            <legend style={legendStyle}>{title}</legend>
            {description && <p style={{ ...hintStyle, marginTop: 0 }}>{description}</p>}
            {children}
        </fieldset>
    );
}

/** Props for {@link EntryCard}. */
export interface EntryCardProps {
    /** Per-entry label (e.g. "Project 1"). */
    label: string;
    /** Remove this entry from its section's array. */
    onRemove: () => void;
    /** The entry's editable controls. */
    children: React.ReactNode;
}

/**
 * A bordered card for a single entry in an array-backed section (a project, a
 * certificate, …) with a remove control in its header.
 */
export function EntryCard({ label, onRemove, children }: EntryCardProps): React.JSX.Element {
    return (
        <div style={entryCardStyle}>
            <div style={entryHeaderStyle}>
                <span style={entryLabelStyle}>{label}</span>
                <button type="button" style={removeButtonStyle} onClick={onRemove}>
                    Remove
                </button>
            </div>
            {children}
        </div>
    );
}

/** Props for {@link AddEntryButton}. */
export interface AddEntryButtonProps {
    /** Button caption (e.g. "Add project"). */
    label: string;
    /** Append a new (empty) entry to the section's array. */
    onClick: () => void;
}

/** A full-width "Add …" button used to append a new array entry. */
export function AddEntryButton({ label, onClick }: AddEntryButtonProps): React.JSX.Element {
    const style: CSSProperties = { ...addButtonStyle, width: "100%" };
    return (
        <button type="button" style={style} onClick={onClick}>
            + {label}
        </button>
    );
}
