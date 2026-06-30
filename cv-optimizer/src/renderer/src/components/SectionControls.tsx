/**
 * Section add / remove / reorder controls (Task 10.6).
 *
 * Feature: latex-cv-optimizer. Requirements: 5.1, 5.2, 5.3, 5.4.
 *
 * These controls sit alongside the per-section editors in the
 * {@link module:renderer/components/FormPane} and let the user manage the
 * CV_Document's ordered `sections` render plan:
 *
 *   - reorder a section up/down (Req 5.3) so the LaTeX_Renderer emits it earlier
 *     or later (Req 5.4) — backed by the controller's `moveSection`;
 *   - remove a section (Req 5.2) — backed by the controller's `removeSection`;
 *   - add a new custom section to the end of the plan (Req 5.1) — backed by the
 *     controller's `addSection` with a freshly built `custom` section.
 *
 * All mutations route through the shared {@link CVDocumentController}, which
 * keeps each section's `order` contiguous/unique (the invariant Property 5/6 and
 * the renderer rely on). This component renders no section CONTENT; it only
 * manages the section plan, so it composes cleanly with the existing editors.
 *
 * @module renderer/components/SectionControls
 */

import { useState } from "react";

import { createCustomSection, DEFAULT_SECTION_TITLES } from "../../../shared/cv-document";
import type { CVSection } from "../../../shared/cv-document";
import { addableSectionOptions } from "../state/addableSections";
import type { CVDocumentController } from "../state/useCVDocument";

/** Small toolbar button (reorder / remove). */
const toolbarButtonStyle: React.CSSProperties = {
    padding: "0.15rem 0.5rem",
    border: "1px solid #d0d5dd",
    borderRadius: 6,
    background: "#fff",
    color: "#475467",
    fontSize: "0.78rem",
    fontWeight: 600,
    cursor: "pointer",
    lineHeight: 1.4,
};

const disabledButtonStyle: React.CSSProperties = {
    ...toolbarButtonStyle,
    color: "#cbd2dc",
    cursor: "not-allowed",
};

const removeButtonStyle: React.CSSProperties = {
    ...toolbarButtonStyle,
    border: "1px solid #fda29b",
    color: "#b42318",
};

const toolbarStyle: React.CSSProperties = {
    display: "flex",
    gap: "0.35rem",
    alignItems: "center",
    marginBottom: "0.5rem",
};

/** Props for {@link SectionToolbar}. */
export interface SectionToolbarProps {
    /** The shared CV_Document controller. */
    controller: CVDocumentController;
    /** The id of the section this toolbar manages. */
    sectionId: string;
    /** This section's position (0-based) among the ordered, rendered sections. */
    index: number;
    /** Total number of ordered sections (to disable move-down on the last one). */
    count: number;
}

/**
 * A per-section toolbar with move-up / move-down / remove actions (Req 5.2, 5.3).
 * Move buttons are disabled at the ends of the list. Reordering and removal keep
 * the render plan's `order` contiguous via the controller.
 */
export function SectionToolbar({
    controller,
    sectionId,
    index,
    count,
}: SectionToolbarProps): React.JSX.Element {
    const isFirst = index === 0;
    const isLast = index === count - 1;

    return (
        <div style={toolbarStyle}>
            <button
                type="button"
                style={isFirst ? disabledButtonStyle : toolbarButtonStyle}
                disabled={isFirst}
                aria-label="Move section up"
                title="Move section up"
                onClick={() => controller.moveSection(sectionId, index - 1)}
            >
                ↑ Up
            </button>
            <button
                type="button"
                style={isLast ? disabledButtonStyle : toolbarButtonStyle}
                disabled={isLast}
                aria-label="Move section down"
                title="Move section down"
                onClick={() => controller.moveSection(sectionId, index + 1)}
            >
                ↓ Down
            </button>
            <button
                type="button"
                style={removeButtonStyle}
                aria-label="Remove section"
                title="Remove section"
                onClick={() => controller.removeSection(sectionId)}
            >
                Remove section
            </button>
        </div>
    );
}

/** Props for {@link SectionHeadingEditor}. */
export interface SectionHeadingEditorProps {
    /** The shared CV_Document controller. */
    controller: CVDocumentController;
    /** The section whose heading is being edited. */
    section: CVSection;
}

const headingEditorWrapStyle: React.CSSProperties = {
    marginBottom: "0.6rem",
};

const headingEditorLabelStyle: React.CSSProperties = {
    display: "block",
    fontSize: "0.7rem",
    fontWeight: 700,
    color: "#98a2b3",
    textTransform: "uppercase",
    letterSpacing: "0.04em",
    marginBottom: "0.25rem",
};

const headingEditorInputStyle: React.CSSProperties = {
    width: "100%",
    padding: "0.4rem 0.6rem",
    border: "1px solid #d0d5dd",
    borderRadius: 6,
    fontSize: "0.95rem",
    fontWeight: 700,
    color: "#2a2f36",
    fontFamily: "inherit",
    boxSizing: "border-box",
};

/**
 * Per-section heading editor (customizable section headings). Lets the user
 * rename ANY built-in section's heading for the current session; the value is
 * stored on {@link CVSection.title} and the LaTeX_Renderer honors it via
 * `resolveSectionTitle`. Leaving it blank restores the built-in default
 * ({@link DEFAULT_SECTION_TITLES}) shown as the placeholder.
 *
 * `custom` sections edit their title inside their own editor, and the `header`
 * section has no heading, so {@link FormPane} renders this control only for the
 * other built-in kinds.
 */
export function SectionHeadingEditor({
    controller,
    section,
}: SectionHeadingEditorProps): React.JSX.Element {
    const placeholder = DEFAULT_SECTION_TITLES[section.kind] || "Section heading";
    return (
        <div style={headingEditorWrapStyle}>
            <label style={headingEditorLabelStyle} htmlFor={`section-heading-${section.id}`}>
                Section heading
            </label>
            <input
                id={`section-heading-${section.id}`}
                style={headingEditorInputStyle}
                type="text"
                value={section.title ?? ""}
                placeholder={placeholder}
                aria-label="Section heading"
                onChange={(event) => {
                    const next = event.target.value;
                    controller.updateSection(section.id, (s) => ({ ...s, title: next }));
                }}
            />
        </div>
    );
}

/** Props for {@link AddSectionControl}. */
export interface AddSectionControlProps {    /** The shared CV_Document controller. */
    controller: CVDocumentController;
}

const addSectionWrapStyle: React.CSSProperties = {
    marginTop: "1rem",
    paddingTop: "1rem",
    borderTop: "1px solid #eceef1",
};

const paletteLabelStyle: React.CSSProperties = {
    display: "block",
    fontSize: "0.8rem",
    fontWeight: 700,
    color: "#475467",
    marginBottom: "0.5rem",
};

const groupLabelStyle: React.CSSProperties = {
    fontSize: "0.7rem",
    fontWeight: 700,
    color: "#98a2b3",
    textTransform: "uppercase",
    letterSpacing: "0.04em",
    margin: "0.6rem 0 0.3rem",
};

const chipsWrapStyle: React.CSSProperties = {
    display: "flex",
    flexWrap: "wrap",
    gap: "0.4rem",
};

const chipStyle: React.CSSProperties = {
    padding: "0.35rem 0.7rem",
    border: "1px dashed #b692f6",
    borderRadius: 999,
    background: "#f9f5ff",
    color: "#6941c6",
    fontSize: "0.8rem",
    fontWeight: 600,
    cursor: "pointer",
    whiteSpace: "nowrap",
};

const customRowStyle: React.CSSProperties = {
    display: "flex",
    gap: "0.5rem",
    alignItems: "center",
    marginTop: "0.6rem",
};

const addSectionInputStyle: React.CSSProperties = {
    flex: 1,
    padding: "0.45rem 0.6rem",
    border: "1px solid #d0d5dd",
    borderRadius: 6,
    fontSize: "0.88rem",
    fontFamily: "inherit",
    boxSizing: "border-box",
};

const addSectionButtonStyle: React.CSSProperties = {
    padding: "0.45rem 0.85rem",
    border: "1px dashed #b692f6",
    borderRadius: 6,
    background: "#f9f5ff",
    color: "#6941c6",
    fontSize: "0.85rem",
    fontWeight: 600,
    cursor: "pointer",
    whiteSpace: "nowrap",
};

const disabledAddButtonStyle: React.CSSProperties = {
    ...addSectionButtonStyle,
    borderColor: "#e9d7fe",
    color: "#cbb9f0",
    cursor: "not-allowed",
};

/**
 * The "Add section" palette (Req 5.1). Lists every addable {@link SECTION_PRESETS}
 * preset (Experience, Training, Extra-Curricular, Other Experience, Custom) plus
 * the built-in template sections not currently in the document, as quick-add
 * chips. Selecting one builds a fresh section and appends it through the
 * controller's `addSection` (which renumbers `order`). A free-form input also
 * adds a named custom section directly.
 */
export function AddSectionControl({ controller }: AddSectionControlProps): React.JSX.Element {
    const [title, setTitle] = useState("");
    const trimmed = title.trim();
    const canAdd = trimmed.length > 0;

    const options = addableSectionOptions(controller.document.sections);
    const presets = options.filter((option) => option.group === "preset");
    const builtins = options.filter((option) => option.group === "builtin");

    const handleAddCustom = (): void => {
        if (!canAdd) {
            return;
        }
        controller.addSection(createCustomSection(trimmed));
        setTitle("");
    };

    return (
        <div style={addSectionWrapStyle}>
            <span style={paletteLabelStyle}>Add section</span>

            <div style={groupLabelStyle}>Presets</div>
            <div style={chipsWrapStyle}>
                {presets.map((option) => (
                    <button
                        key={option.id}
                        type="button"
                        style={chipStyle}
                        title={`Add ${option.label} section`}
                        onClick={() => controller.addSection(option.build())}
                    >
                        + {option.label}
                    </button>
                ))}
            </div>

            {builtins.length > 0 && (
                <>
                    <div style={groupLabelStyle}>Built-in sections</div>
                    <div style={chipsWrapStyle}>
                        {builtins.map((option) => (
                            <button
                                key={option.id}
                                type="button"
                                style={chipStyle}
                                title={`Add ${option.label} section`}
                                onClick={() => controller.addSection(option.build())}
                            >
                                + {option.label}
                            </button>
                        ))}
                    </div>
                </>
            )}

            <div style={customRowStyle}>
                <input
                    aria-label="New custom section title"
                    style={addSectionInputStyle}
                    type="text"
                    placeholder="Or name a custom section (e.g. Publications)"
                    value={title}
                    onChange={(event) => setTitle(event.target.value)}
                    onKeyDown={(event) => {
                        if (event.key === "Enter") {
                            event.preventDefault();
                            handleAddCustom();
                        }
                    }}
                />
                <button
                    type="button"
                    style={canAdd ? addSectionButtonStyle : disabledAddButtonStyle}
                    disabled={!canAdd}
                    onClick={handleAddCustom}
                >
                    + Add custom
                </button>
            </div>
        </div>
    );
}
