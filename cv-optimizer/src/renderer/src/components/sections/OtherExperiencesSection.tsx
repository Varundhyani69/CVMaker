/**
 * Other Experiences section editor (Task 10.4).
 *
 * Feature: latex-cv-optimizer. Requirements: 4.6.
 *
 * Edits each entry of `resume.work` with the fields `template.ts` →
 * `renderOtherExperiences` reads:
 *   - Role         → `position`
 *   - Organization → `name`
 *   - Link         → `url`
 *   - Date range   → `startDate` / `endDate`
 *   - Bullets      → `highlights[]`
 *
 * The renderer prints `\textbf{role} -- \href{url}{organization} \hfill dates`
 * followed by the highlight bullets.
 *
 * MODEL NOTE (skills line): the JSON Resume `Work` model has no dedicated skills
 * field, and the renderer emits only `highlights` for a work entry. The "skills
 * line" the template shows (e.g. `Skills: Adobe After Effects, …`) is therefore
 * authored as a highlight bullet — which is how the renderer reads the model.
 *
 * @module renderer/components/sections/OtherExperiencesSection
 */

import type { Work } from "../../../../shared/cv-document";
import {
    AddEntryButton,
    BulletListEditor,
    EntryCard,
    SectionShell,
    TextField,
} from "./fields";
import type { SectionEditorProps } from "./HeaderSection";
import {
    appendEntry,
    appendHighlight,
    orNull,
    removeEntry,
    removeHighlight,
} from "./arrayHelpers";

const KEY = "work" as const;

/** Other Experiences editor (Req 4.6). */
export function OtherExperiencesSection({ controller }: SectionEditorProps): React.JSX.Element {
    const { document, editField } = controller;
    const work: Work[] = document.resume.work ?? [];

    return (
        <SectionShell title="Other Experiences">
            {work.map((entry, index) => (
                <EntryCard
                    key={index}
                    label={`Experience ${index + 1}`}
                    onRemove={() => removeEntry(controller, KEY, index)}
                >
                    <TextField
                        id={`work-${index}-position`}
                        label="Role"
                        value={entry.position}
                        placeholder="Freelance Video Editor"
                        onChange={(value) =>
                            editField(["resume", KEY, index, "position"], orNull(value))
                        }
                    />
                    <TextField
                        id={`work-${index}-name`}
                        label="Organization"
                        value={entry.name}
                        placeholder="Fiverr (Level 2 Seller)"
                        onChange={(value) =>
                            editField(["resume", KEY, index, "name"], orNull(value))
                        }
                    />
                    <TextField
                        id={`work-${index}-url`}
                        label="Link"
                        type="url"
                        value={entry.url}
                        placeholder="https://…"
                        onChange={(value) =>
                            editField(["resume", KEY, index, "url"], orNull(value))
                        }
                    />
                    <TextField
                        id={`work-${index}-start`}
                        label="Start date"
                        value={entry.startDate}
                        placeholder="2023-01"
                        hint="ISO YYYY-MM renders as e.g. Jan '23."
                        onChange={(value) =>
                            editField(["resume", KEY, index, "startDate"], orNull(value))
                        }
                    />
                    <TextField
                        id={`work-${index}-end`}
                        label="End date"
                        value={entry.endDate}
                        placeholder="(blank = Present)"
                        onChange={(value) =>
                            editField(["resume", KEY, index, "endDate"], orNull(value))
                        }
                    />
                    <BulletListEditor
                        idPrefix={`work-${index}-highlight`}
                        label="Highlights (add a 'Skills: …' bullet for the skills line)"
                        bullets={entry.highlights}
                        placeholder="Describe an accomplishment, or 'Skills: …'"
                        onChangeBullet={(bulletIndex, value) =>
                            editField(["resume", KEY, index, "highlights", bulletIndex], value)
                        }
                        onAddBullet={() => appendHighlight(controller, KEY, index)}
                        onRemoveBullet={(bulletIndex) =>
                            removeHighlight(controller, KEY, index, bulletIndex)
                        }
                    />
                </EntryCard>
            ))}
            <AddEntryButton
                label="Add experience"
                onClick={() => appendEntry<Work>(controller, KEY, {})}
            />
        </SectionShell>
    );
}
