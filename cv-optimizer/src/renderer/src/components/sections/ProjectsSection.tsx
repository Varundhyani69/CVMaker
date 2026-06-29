/**
 * Projects section editor (Task 10.4).
 *
 * Feature: latex-cv-optimizer. Requirements: 4.3.
 *
 * Edits each entry of `resume.projects` with the fields `template.ts` →
 * `renderProjects` reads:
 *   - Title      → `name`
 *   - Link       → `url`  (rendered "GitHub" for github.com targets, else "Live")
 *   - Date range → `startDate` / `endDate`
 *   - Bullets    → `highlights[]`
 *   - Tech line  → `technologies[]`
 *
 * MODEL NOTE (GitHub vs Live): the JSON Resume `Project` model carries a single
 * `url`, so one link is stored per project and the template derives its label
 * (GitHub/Live) from the host — matching how the renderer reads the model. A
 * project needing both a repo and a live link is a model extension tracked
 * outside this task; the editor exposes the one link the template renders.
 *
 * Scalar fields edit path-precisely via `editField` (Req 3.2); adding/removing a
 * project or a bullet is a structural change via the shared array helpers.
 *
 * @module renderer/components/sections/ProjectsSection
 */

import type { Project } from "../../../../shared/cv-document";
import {
    AddEntryButton,
    BulletListEditor,
    CommaListField,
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

const KEY = "projects" as const;

/** Label a project's single link as GitHub or Live, matching the renderer. */
function linkHint(url: string | null | undefined): string {
    if (url && /github\.com/i.test(url)) {
        return 'Renders as a "GitHub" link.';
    }
    if (url && url.trim() !== "") {
        return 'Renders as a "Live" link.';
    }
    return 'github.com URLs render as "GitHub"; others render as "Live".';
}

/** Projects editor (Req 4.3). */
export function ProjectsSection({ controller }: SectionEditorProps): React.JSX.Element {
    const { document, editField } = controller;
    const projects: Project[] = document.resume.projects ?? [];

    return (
        <SectionShell title="Projects">
            {projects.map((project, index) => (
                <EntryCard
                    key={index}
                    label={`Project ${index + 1}`}
                    onRemove={() => removeEntry(controller, KEY, index)}
                >
                    <TextField
                        id={`project-${index}-name`}
                        label="Title"
                        value={project.name}
                        placeholder="RetailPOS | Full-Stack Billing System"
                        onChange={(value) =>
                            editField(["resume", KEY, index, "name"], orNull(value))
                        }
                    />
                    <TextField
                        id={`project-${index}-url`}
                        label="Link (GitHub / Live)"
                        type="url"
                        value={project.url}
                        placeholder="https://github.com/you/project"
                        hint={linkHint(project.url)}
                        onChange={(value) =>
                            editField(["resume", KEY, index, "url"], orNull(value))
                        }
                    />
                    <TextField
                        id={`project-${index}-start`}
                        label="Start date"
                        value={project.startDate}
                        placeholder="2025-06"
                        hint="ISO YYYY-MM renders as e.g. Jun '25."
                        onChange={(value) =>
                            editField(["resume", KEY, index, "startDate"], orNull(value))
                        }
                    />
                    <TextField
                        id={`project-${index}-end`}
                        label="End date"
                        value={project.endDate}
                        placeholder="(blank = Present)"
                        onChange={(value) =>
                            editField(["resume", KEY, index, "endDate"], orNull(value))
                        }
                    />
                    <BulletListEditor
                        idPrefix={`project-${index}-highlight`}
                        label="Highlights"
                        bullets={project.highlights}
                        placeholder="Describe an accomplishment…"
                        onChangeBullet={(bulletIndex, value) =>
                            editField(
                                ["resume", KEY, index, "highlights", bulletIndex],
                                value
                            )
                        }
                        onAddBullet={() => appendHighlight(controller, KEY, index)}
                        onRemoveBullet={(bulletIndex) =>
                            removeHighlight(controller, KEY, index, bulletIndex)
                        }
                    />
                    <CommaListField
                        id={`project-${index}-tech`}
                        label="Tech line"
                        value={project.technologies}
                        placeholder="Java, Spring Boot, React.js, Docker"
                        onChange={(values) =>
                            editField(
                                ["resume", KEY, index, "technologies"],
                                values.length === 0 ? null : values
                            )
                        }
                    />
                </EntryCard>
            ))}
            <AddEntryButton
                label="Add project"
                onClick={() => appendEntry<Project>(controller, KEY, {})}
            />
        </SectionShell>
    );
}
