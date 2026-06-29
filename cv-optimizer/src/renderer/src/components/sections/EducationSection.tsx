/**
 * Education section editor (Task 10.4).
 *
 * Feature: latex-cv-optimizer. Requirements: 4.7.
 *
 * Edits each entry of `resume.education` with the fields `template.ts` →
 * `renderEducation` reads:
 *   - Institution → `institution`
 *   - Degree      → `studyType`  (e.g. "Bachelor of Technology")
 *   - Field/Area  → `area`       (e.g. "Computer Science and Engineering")
 *   - Score       → `score`      (e.g. "CGPA: 7.7")
 *   - Date range  → `startDate` / `endDate`
 *
 * The renderer prints the bold institution, then `studyType -- area; score`
 * with the date range right-aligned.
 *
 * MODEL NOTE (location): the JSON Resume `Education` model has no location
 * field, and the renderer does not emit an institution location. Location is
 * therefore not editable here without a model + renderer extension (tracked
 * outside this task); the editor exposes the fields the template renders.
 *
 * @module renderer/components/sections/EducationSection
 */

import type { Education } from "../../../../shared/cv-document";
import { AddEntryButton, EntryCard, SectionShell, TextField } from "./fields";
import type { SectionEditorProps } from "./HeaderSection";
import { appendEntry, orNull, removeEntry } from "./arrayHelpers";

const KEY = "education" as const;

/** Education editor (Req 4.7). */
export function EducationSection({ controller }: SectionEditorProps): React.JSX.Element {
    const { document, editField } = controller;
    const education: Education[] = document.resume.education ?? [];

    return (
        <SectionShell title="Education">
            {education.map((edu, index) => (
                <EntryCard
                    key={index}
                    label={`Education ${index + 1}`}
                    onRemove={() => removeEntry(controller, KEY, index)}
                >
                    <TextField
                        id={`edu-${index}-institution`}
                        label="Institution"
                        value={edu.institution}
                        placeholder="Lovely Professional University"
                        onChange={(value) =>
                            editField(["resume", KEY, index, "institution"], orNull(value))
                        }
                    />
                    <TextField
                        id={`edu-${index}-studyType`}
                        label="Degree"
                        value={edu.studyType}
                        placeholder="Bachelor of Technology"
                        onChange={(value) =>
                            editField(["resume", KEY, index, "studyType"], orNull(value))
                        }
                    />
                    <TextField
                        id={`edu-${index}-area`}
                        label="Field / Area"
                        value={edu.area}
                        placeholder="Computer Science and Engineering"
                        onChange={(value) =>
                            editField(["resume", KEY, index, "area"], orNull(value))
                        }
                    />
                    <TextField
                        id={`edu-${index}-score`}
                        label="Score"
                        value={edu.score}
                        placeholder="CGPA: 7.7"
                        onChange={(value) =>
                            editField(["resume", KEY, index, "score"], orNull(value))
                        }
                    />
                    <TextField
                        id={`edu-${index}-start`}
                        label="Start date"
                        value={edu.startDate}
                        placeholder="2023-08"
                        hint="ISO YYYY-MM renders as e.g. Aug '23."
                        onChange={(value) =>
                            editField(["resume", KEY, index, "startDate"], orNull(value))
                        }
                    />
                    <TextField
                        id={`edu-${index}-end`}
                        label="End date"
                        value={edu.endDate}
                        placeholder="(blank = Present)"
                        onChange={(value) =>
                            editField(["resume", KEY, index, "endDate"], orNull(value))
                        }
                    />
                </EntryCard>
            ))}
            <AddEntryButton
                label="Add education"
                onClick={() => appendEntry<Education>(controller, KEY, {})}
            />
        </SectionShell>
    );
}
