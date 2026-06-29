/**
 * Flexible Skills section editor (Feature 1).
 *
 * Feature: latex-cv-optimizer. Requirements: 4.2.
 *
 * The FORMAT stays rigid (one labelled row → one comma-separated line in the
 * template) but the ROWS are fully dynamic. The user can:
 *   - add a skill row with ANY label,
 *   - rename a row's label,
 *   - remove a row,
 *   - reorder rows (move up / down),
 *   - edit each row's comma-separated values.
 *
 * {@link SKILL_CATEGORY_SUGGESTIONS} are offered as quick-add chips and a
 * `<datalist>` for the label inputs, but any free-form label is allowed. Rows
 * persist positionally as `resume.skills` (`Skill[]` with `name` = label and
 * `keywords` = split values) via the pure {@link module:renderer/state/skillRows}
 * reducer through the controller's `updateResume`.
 *
 * A brand-new (skill-less) document is seeded from {@link DEFAULT_SKILL_CATEGORIES}
 * on first render — not the legacy fixed eight.
 *
 * @module renderer/components/sections/SkillsSection
 */

import { useEffect } from "react";

import {
    DEFAULT_SKILL_CATEGORIES,
    SKILL_CATEGORY_SUGGESTIONS,
} from "../../../../shared/cv-document";
import {
    addRow,
    defaultRows,
    moveRow,
    removeRow,
    renameRow,
    setValues,
    toRows,
    toSkills,
} from "../../state/skillRows";
import { CommaListField, SectionShell } from "./fields";
import type { SectionEditorProps } from "./HeaderSection";
import {
    addButtonStyle,
    entryCardStyle,
    inputStyle,
    labelStyle,
    removeButtonStyle,
} from "./styles";

const SUGGESTIONS_DATALIST_ID = "skill-category-suggestions";

/** Flexible Skills editor: dynamic, freely-labelled rows (Req 4.2). */
export function SkillsSection({ controller }: SectionEditorProps): React.JSX.Element {
    const { document, updateResume } = controller;
    const rows = toRows(document.resume.skills);

    // Seed a brand-new document (no skills key yet) from DEFAULT_SKILL_CATEGORIES.
    // Guard on `undefined` so an intentionally-emptied list (user removed all
    // rows) is NOT re-seeded; setting an array makes this idempotent.
    useEffect(() => {
        if (document.resume.skills === undefined) {
            updateResume((resume) => ({ ...resume, skills: toSkills(defaultRows()) }));
        }
    }, [document.resume.skills, updateResume]);

    /** Commit a new row list back to `resume.skills` positionally. */
    const commit = (next: ReturnType<typeof toRows>): void => {
        updateResume((resume) => ({ ...resume, skills: toSkills(next) }));
    };

    const presentLabels = new Set(rows.map((row) => row.label.trim()).filter(Boolean));

    return (
        <SectionShell
            title="Skills"
            description="One row per category; separate individual skills with commas. Labels are free-form."
        >
            <datalist id={SUGGESTIONS_DATALIST_ID}>
                {SKILL_CATEGORY_SUGGESTIONS.map((suggestion) => (
                    <option key={suggestion} value={suggestion} />
                ))}
            </datalist>

            {rows.map((row, index) => (
                <div key={index} style={entryCardStyle}>
                    <div
                        style={{
                            display: "flex",
                            gap: "0.4rem",
                            alignItems: "center",
                            marginBottom: "0.5rem",
                        }}
                    >
                        <input
                            aria-label={`Skill row ${index + 1} label`}
                            list={SUGGESTIONS_DATALIST_ID}
                            style={{ ...inputStyle, flex: 1 }}
                            type="text"
                            value={row.label}
                            placeholder="Category label (e.g. Languages)"
                            onChange={(event) => commit(renameRow(rows, index, event.target.value))}
                        />
                        <button
                            type="button"
                            style={moveButtonStyle}
                            aria-label={`Move skill row ${index + 1} up`}
                            title="Move row up"
                            disabled={index === 0}
                            onClick={() => commit(moveRow(rows, index, index - 1))}
                        >
                            ↑
                        </button>
                        <button
                            type="button"
                            style={moveButtonStyle}
                            aria-label={`Move skill row ${index + 1} down`}
                            title="Move row down"
                            disabled={index === rows.length - 1}
                            onClick={() => commit(moveRow(rows, index, index + 1))}
                        >
                            ↓
                        </button>
                        <button
                            type="button"
                            style={removeButtonStyle}
                            aria-label={`Remove skill row ${index + 1}`}
                            title="Remove row"
                            onClick={() => commit(removeRow(rows, index))}
                        >
                            Remove
                        </button>
                    </div>
                    <CommaListField
                        id={`skill-row-${index}-values`}
                        label="Skills"
                        value={row.values}
                        placeholder="e.g. React.js, Node.js, Docker"
                        onChange={(values) => commit(setValues(rows, index, values))}
                    />
                </div>
            ))}

            <div style={{ marginTop: "0.25rem" }}>
                <span style={{ ...labelStyle, display: "block", marginBottom: "0.35rem" }}>
                    Quick-add a category
                </span>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "0.4rem" }}>
                    {SKILL_CATEGORY_SUGGESTIONS.filter(
                        (suggestion) => !presentLabels.has(suggestion)
                    ).map((suggestion) => (
                        <button
                            key={suggestion}
                            type="button"
                            style={chipStyle}
                            title={`Add a ${suggestion} row`}
                            onClick={() => commit(addRow(rows, suggestion))}
                        >
                            + {suggestion}
                        </button>
                    ))}
                    <button
                        type="button"
                        style={addButtonStyle}
                        title="Add a blank, custom-labelled row"
                        onClick={() => commit(addRow(rows))}
                    >
                        + Custom row
                    </button>
                </div>
                {DEFAULT_SKILL_CATEGORIES.length > 0 && rows.length === 0 && (
                    <button
                        type="button"
                        style={{ ...addButtonStyle, marginTop: "0.5rem" }}
                        onClick={() => commit(defaultRows())}
                    >
                        Seed default categories
                    </button>
                )}
            </div>
        </SectionShell>
    );
}

/** Small square move button used in a skill row's header. */
const moveButtonStyle: React.CSSProperties = {
    padding: "0.2rem 0.45rem",
    border: "1px solid #d0d5dd",
    borderRadius: 6,
    background: "#fff",
    color: "#667085",
    fontSize: "0.85rem",
    fontWeight: 600,
    cursor: "pointer",
    lineHeight: 1.4,
};

/** Rounded quick-add chip for a suggested category. */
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
