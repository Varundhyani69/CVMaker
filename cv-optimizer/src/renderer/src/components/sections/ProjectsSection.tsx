/**
 * Projects section editor (Task 10.4).
 *
 * Feature: latex-cv-optimizer. Requirements: 4.3.
 *
 * Edits each entry of `resume.projects` with the fields `template.ts` →
 * `renderProjects` reads:
 *   - Title      → `name`
 *   - GitHub     → `githubUrl`  (rendered as a "GitHub" link)
 *   - Live       → `liveUrl`    (rendered as a "Live" link)
 *   - Date range → `startDate` / `endDate`
 *   - Bullets    → `highlights[]`
 *   - Tech line  → `technologies[]`
 *
 * MODEL NOTE (GitHub vs Live): a project carries dedicated `githubUrl` and
 * `liveUrl` fields so it can show BOTH a repository and a live/demo link. The
 * legacy single `url` is still honored by the renderer as a fallback (labelled
 * by host) for older saved CVs, but the editor exposes the two explicit fields.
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
                        id={`project-${index}-github`}
                        label="GitHub URL"
                        type="url"
                        value={project.githubUrl}
                        placeholder="https://github.com/you/project"
                        hint='Rendered as a "GitHub" link.'
                        onChange={(value) =>
                            editField(["resume", KEY, index, "githubUrl"], orNull(value))
                        }
                    />
                    <TextField
                        id={`project-${index}-live`}
                        label="Live / Demo URL"
                        type="url"
                        value={project.liveUrl}
                        placeholder="https://your-project.live"
                        hint='Rendered as a "Live" link.'
                        onChange={(value) =>
                            editField(["resume", KEY, index, "liveUrl"], orNull(value))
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
