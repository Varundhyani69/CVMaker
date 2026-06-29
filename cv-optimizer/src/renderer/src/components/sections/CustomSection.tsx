/**
 * Custom / entry-list section editor (Feature 3).
 *
 * Feature: latex-cv-optimizer. Requirements: 5.1, 5.4.
 *
 * Edits a `custom` {@link CVSection}: its editable `title` (rendered as
 * `\section{title}`) and its list of structured {@link SectionEntry} items. Each
 * entry mirrors the layout the LaTeX_Renderer emits (`template.ts` →
 * `renderSectionEntry`):
 *   - Heading      → bold primary line
 *   - Subheading   → secondary line
 *   - Link         → `{ label, url }` rendered next to the heading
 *   - Date         → right-aligned date/range text
 *   - Bullets[]    → nested bullet list (add / remove / reorder)
 *   - Tech line    → optional `\textbf{Tech}: …`
 *
 * All edits go through the shared {@link CVDocumentController.updateSection} using
 * the pure {@link module:renderer/state/sectionItems} reducer, so the in-memory
 * CV_Document stays authoritative.
 *
 * @module renderer/components/sections/CustomSection
 */

import type { CVSection, SectionEntry } from "../../../../shared/cv-document";
import {
    addBullet,
    addEntry,
    moveBullet,
    moveEntry,
    removeBullet,
    removeEntry,
    updateBullet,
    updateEntry,
    type SectionItem,
} from "../../state/sectionItems";
import {
    AddEntryButton,
    EntryCard,
    SectionShell,
    TextField,
} from "./fields";
import type { SectionEditorProps } from "./HeaderSection";
import { bulletRowStyle, bulletRemoveStyle, textareaStyle, addButtonStyle, labelStyle } from "./styles";

/** Coerce a possibly-string item into a structured entry for display. */
function asEntry(item: SectionItem): SectionEntry {
    return typeof item === "string" ? { heading: item } : item;
}

/** Custom / entry-list editor (Req 5.1). Requires `section`. */
export function CustomSection({ controller, section }: SectionEditorProps): React.JSX.Element {
    if (!section) {
        return <SectionShell title="Custom section">{null}</SectionShell>;
    }
    const sectionId = section.id;
    const items: SectionItem[] = (section.items ?? []) as SectionItem[];

    /** Commit a new items array for this section. */
    const setItems = (next: SectionItem[]): void => {
        controller.updateSection(sectionId, (s: CVSection) => ({ ...s, items: next }));
    };

    const setTitle = (title: string): void => {
        controller.updateSection(sectionId, (s: CVSection) => ({ ...s, title }));
    };

    return (
        <SectionShell
            title={section.title?.trim() ? section.title : "Custom section"}
            description="A free-form section with its own title and entries."
        >
            <TextField
                id={`custom-${sectionId}-title`}
                label="Section title"
                value={section.title}
                placeholder="e.g. PUBLICATIONS"
                hint="Rendered as the section heading."
                onChange={setTitle}
            />

            {items.map((item, index) => {
                const entry = asEntry(item);
                const bullets = entry.bullets ?? [];
                return (
                    <EntryCard
                        key={index}
                        label={`Entry ${index + 1}`}
                        onRemove={() => setItems(removeEntry(items, index))}
                    >
                        <TextField
                            id={`custom-${sectionId}-${index}-heading`}
                            label="Heading"
                            value={entry.heading}
                            placeholder="Role / title / project name"
                            onChange={(value) => setItems(updateEntry(items, index, { heading: value }))}
                        />
                        <TextField
                            id={`custom-${sectionId}-${index}-subheading`}
                            label="Subheading"
                            value={entry.subheading}
                            placeholder="Organization / institution"
                            onChange={(value) =>
                                setItems(updateEntry(items, index, { subheading: value || undefined }))
                            }
                        />
                        <TextField
                            id={`custom-${sectionId}-${index}-link-label`}
                            label="Link label"
                            value={entry.link?.label}
                            placeholder="e.g. GitHub"
                            onChange={(value) =>
                                setItems(
                                    updateEntry(items, index, {
                                        link: buildLink(value, entry.link?.url),
                                    })
                                )
                            }
                        />
                        <TextField
                            id={`custom-${sectionId}-${index}-link-url`}
                            label="Link URL"
                            type="url"
                            value={entry.link?.url}
                            placeholder="https://…"
                            onChange={(value) =>
                                setItems(
                                    updateEntry(items, index, {
                                        link: buildLink(entry.link?.label, value),
                                    })
                                )
                            }
                        />
                        <TextField
                            id={`custom-${sectionId}-${index}-date`}
                            label="Date"
                            value={entry.date}
                            placeholder="2024 — Present"
                            onChange={(value) =>
                                setItems(updateEntry(items, index, { date: value || undefined }))
                            }
                        />

                        <div style={{ marginBottom: "0.5rem" }}>
                            <span
                                style={{ ...labelStyle, display: "block", marginBottom: "0.35rem" }}
                            >
                                Bullets
                            </span>
                            {bullets.map((bullet, bulletIndex) => (
                                <div key={bulletIndex} style={bulletRowStyle}>
                                    <textarea
                                        id={`custom-${sectionId}-${index}-bullet-${bulletIndex}`}
                                        style={textareaStyle}
                                        value={bullet}
                                        placeholder="Describe an accomplishment…"
                                        onChange={(event) =>
                                            setItems(
                                                updateBullet(items, index, bulletIndex, event.target.value)
                                            )
                                        }
                                    />
                                    <div
                                        style={{ display: "flex", flexDirection: "column", gap: "0.2rem" }}
                                    >
                                        <button
                                            type="button"
                                            style={bulletRemoveStyle}
                                            aria-label={`Move bullet ${bulletIndex + 1} up`}
                                            title="Move bullet up"
                                            disabled={bulletIndex === 0}
                                            onClick={() =>
                                                setItems(
                                                    moveBullet(items, index, bulletIndex, bulletIndex - 1)
                                                )
                                            }
                                        >
                                            ↑
                                        </button>
                                        <button
                                            type="button"
                                            style={bulletRemoveStyle}
                                            aria-label={`Move bullet ${bulletIndex + 1} down`}
                                            title="Move bullet down"
                                            disabled={bulletIndex === bullets.length - 1}
                                            onClick={() =>
                                                setItems(
                                                    moveBullet(items, index, bulletIndex, bulletIndex + 1)
                                                )
                                            }
                                        >
                                            ↓
                                        </button>
                                        <button
                                            type="button"
                                            style={bulletRemoveStyle}
                                            aria-label={`Remove bullet ${bulletIndex + 1}`}
                                            title="Remove bullet"
                                            onClick={() => setItems(removeBullet(items, index, bulletIndex))}
                                        >
                                            ×
                                        </button>
                                    </div>
                                </div>
                            ))}
                            <button
                                type="button"
                                style={addButtonStyle}
                                onClick={() => setItems(addBullet(items, index))}
                            >
                                + Add bullet
                            </button>
                        </div>

                        <TextField
                            id={`custom-${sectionId}-${index}-tech`}
                            label="Tech line"
                            value={entry.tech}
                            placeholder="React.js, Node.js, Docker"
                            hint="Optional comma-separated technologies line."
                            onChange={(value) =>
                                setItems(updateEntry(items, index, { tech: value || undefined }))
                            }
                        />

                        <div style={{ display: "flex", gap: "0.35rem", marginTop: "0.25rem" }}>
                            <button
                                type="button"
                                style={addButtonStyle}
                                aria-label="Move entry up"
                                disabled={index === 0}
                                onClick={() => setItems(moveEntry(items, index, index - 1))}
                            >
                                ↑ Move up
                            </button>
                            <button
                                type="button"
                                style={addButtonStyle}
                                aria-label="Move entry down"
                                disabled={index === items.length - 1}
                                onClick={() => setItems(moveEntry(items, index, index + 1))}
                            >
                                ↓ Move down
                            </button>
                        </div>
                    </EntryCard>
                );
            })}

            <AddEntryButton label="Add entry" onClick={() => setItems(addEntry(items))} />
        </SectionShell>
    );
}

/**
 * Build a `{ label, url }` link from possibly-empty parts, or `undefined` when
 * both are empty (so an emptied link drops out of the model). A link with only
 * one part keeps it (the other defaults to an empty string).
 */
function buildLink(
    label: string | undefined,
    url: string | undefined
): { label: string; url: string } | undefined {
    const l = label ?? "";
    const u = url ?? "";
    if (l === "" && u === "") {
        return undefined;
    }
    return { label: l, url: u };
}
