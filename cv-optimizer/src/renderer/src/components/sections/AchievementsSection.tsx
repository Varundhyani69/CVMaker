/**
 * Achievements section editor (Task 10.4).
 *
 * Feature: latex-cv-optimizer. Requirements: 4.5.
 *
 * Edits each entry of `resume.awards` with the fields `template.ts` →
 * `renderAchievements` reads: the achievement `title` (falling back to
 * `summary` in the renderer) and its `date`. The renderer prints
 * `title \hfill date`.
 *
 * @module renderer/components/sections/AchievementsSection
 */

import type { Award } from "../../../../shared/cv-document";
import { AddEntryButton, EntryCard, SectionShell, TextField } from "./fields";
import type { SectionEditorProps } from "./HeaderSection";
import { appendEntry, orNull, removeEntry } from "./arrayHelpers";

const KEY = "awards" as const;

/** Achievements editor (Req 4.5). */
export function AchievementsSection({ controller }: SectionEditorProps): React.JSX.Element {
    const { document, editField } = controller;
    const awards: Award[] = document.resume.awards ?? [];

    return (
        <SectionShell title="Achievements">
            {awards.map((award, index) => (
                <EntryCard
                    key={index}
                    label={`Achievement ${index + 1}`}
                    onRemove={() => removeEntry(controller, KEY, index)}
                >
                    <TextField
                        id={`award-${index}-title`}
                        label="Achievement"
                        value={award.title}
                        placeholder="Solved 250+ LeetCode problems"
                        onChange={(value) =>
                            editField(["resume", KEY, index, "title"], orNull(value))
                        }
                    />
                    <TextField
                        id={`award-${index}-date`}
                        label="Date"
                        value={award.date}
                        placeholder="2025-11"
                        hint="ISO YYYY-MM renders as e.g. Nov '25."
                        onChange={(value) =>
                            editField(["resume", KEY, index, "date"], orNull(value))
                        }
                    />
                </EntryCard>
            ))}
            <AddEntryButton
                label="Add achievement"
                onClick={() => appendEntry<Award>(controller, KEY, {})}
            />
        </SectionShell>
    );
}
