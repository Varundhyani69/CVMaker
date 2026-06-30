/**
 * Left-pane editable CV form fields (Tasks 10.1, 10.2, 10.4).
 *
 * Feature: latex-cv-optimizer. Requirements: 3.1, 3.2, 4.1–4.7.
 *
 * This is the left half of the CV_Builder two-pane layout: the editable form.
 * Task 10.1 established the form surface and the edit→state wiring against the
 * authoritative in-memory CV_Document; Task 10.2 generalized edits to arbitrary
 * JSON paths via the controller's `editField`. Task 10.4 fills the form with a
 * dedicated editor for every template section:
 *
 *   - Header         (name, LinkedIn, Email, GitHub, Mobile)            — Req 4.1
 *   - Skills         (the eight fixed categories)                        — Req 4.2
 *   - Projects       (title, link, date range, bullets, Tech line)      — Req 4.3
 *   - Certifications (name, issuer, link, date)                          — Req 4.4
 *   - Achievements   (title, date)                                       — Req 4.5
 *   - Other Exp.     (role, organization, link, dates, bullets)          — Req 4.6
 *   - Education      (institution, degree/field, score, dates)           — Req 4.7
 *
 * The editors are composed in the CV_Document's section order (ascending
 * `order`), the same order the LaTeX_Renderer emits (Req 5.4). Each editor edits
 * through the shared {@link CVDocumentController}: scalar fields apply path-precise
 * `editField` edits (Req 3.2) and structural list changes go through
 * `updateResume`, so the in-memory CV_Document remains authoritative.
 *
 * Task 10.6 adds section management: each section carries a toolbar to move it
 * up/down (Req 5.3) or remove it (Req 5.2) — which the LaTeX_Renderer reflects in
 * output order (Req 5.4) — and the pane ends with a control to add a new custom
 * section (Req 5.1). All mutations go through the controller, which keeps each
 * section's `order` contiguous/unique.
 *
 * @module renderer/components/FormPane
 */

import type { CVDocumentController } from "../state/useCVDocument";
import { AddSectionControl, SectionHeadingEditor, SectionToolbar } from "./SectionControls";
import { SECTION_EDITORS } from "./sections";
import { dividerStyle, legendStyle } from "./sections/styles";

/** Props for {@link FormPane}. */
export interface FormPaneProps {
    /** The CV_Document state controller owned by the CV_Builder. */
    controller: CVDocumentController;
}

/**
 * The left form pane. Renders a dedicated editor for each section in the
 * CV_Document's `order`, wired to the authoritative CV_Document through the
 * controller. Every section gets a toolbar (move up/down, remove); sections with
 * no field editor (currently `custom`) still render their heading and toolbar so
 * they can be reordered/removed. A control to add a new custom section closes the
 * pane.
 */
export function FormPane({ controller }: FormPaneProps): React.JSX.Element {
    const orderedSections = [...controller.document.sections].sort((a, b) => a.order - b.order);
    const count = orderedSections.length;

    return (
        <section
            aria-label="CV editor"
            style={{
                display: "flex",
                flexDirection: "column",
                height: "100%",
                minHeight: 0,
                background: "#ffffff",
                borderRight: "1px solid #e4e7ec",
            }}
        >
            <header
                style={{
                    padding: "0.75rem 1rem",
                    borderBottom: "1px solid #e4e7ec",
                    fontWeight: 600,
                    color: "#2a2f36",
                }}
            >
                Edit CV
            </header>

            <div style={{ flex: 1, minHeight: 0, overflow: "auto", padding: "1rem" }}>
                {orderedSections.map((section, index) => {
                    const Editor = SECTION_EDITORS[section.kind];
                    // The header has no heading; custom sections edit their title
                    // inside their own editor. Every other built-in section gets a
                    // rename control so headings are customizable per session.
                    const showHeadingEditor =
                        section.kind !== "header" && section.kind !== "custom";
                    return (
                        <div key={section.id}>
                            {index > 0 && <hr style={dividerStyle} />}
                            <SectionToolbar
                                controller={controller}
                                sectionId={section.id}
                                index={index}
                                count={count}
                            />
                            {showHeadingEditor && (
                                <SectionHeadingEditor controller={controller} section={section} />
                            )}
                            {Editor ? (
                                <Editor controller={controller} section={section} />
                            ) : (
                                // No dedicated field editor for this kind; show the heading
                                // so it can still be reordered/removed.
                                <div style={legendStyle}>{section.title ?? "Untitled section"}</div>
                            )}
                        </div>
                    );
                })}

                <AddSectionControl controller={controller} />
            </div>
        </section>
    );
}
