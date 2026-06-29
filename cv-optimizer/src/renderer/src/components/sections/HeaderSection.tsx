/**
 * Header section editor (Task 10.4).
 *
 * Feature: latex-cv-optimizer. Requirements: 4.1.
 *
 * Edits the Header CV_Section fields the university template renders (see
 * `template.ts` → `renderHeader`):
 *   - Name   → `resume.basics.name`
 *   - Email  → `resume.basics.email`
 *   - Mobile → `resume.basics.phone`
 *   - LinkedIn / GitHub → entries in `resume.basics.profiles` whose `network`
 *     label is `"LinkedIn"` / `"GitHub"` (the template renders each profile as
 *     `<network>: <url>`, so the network is the visible label).
 *
 * Scalar fields are applied path-precisely via `editField` (Req 3.2). The two
 * named profile links are kept in `profiles` by network: editing an existing
 * one is a path-precise `url` edit; creating the first value for a network is a
 * (structural) append via `updateResume`.
 *
 * @module renderer/components/sections/HeaderSection
 */

import type { Basics, CVSection } from "../../../../shared/cv-document";
import type { CVDocumentController } from "../../state/useCVDocument";
import { TextField, SectionShell } from "./fields";
import { orNull } from "./arrayHelpers";

/** Props shared by every section editor: the CV_Document controller. */
export interface SectionEditorProps {
    /** The authoritative CV_Document state controller. */
    controller: CVDocumentController;
    /**
     * The specific section being edited. Optional because the resume-backed
     * editors (Header, Skills, Projects, …) read their data straight from
     * `resume`; the structural editors (e.g. the `custom` entry-list editor) need
     * the section instance to read/write its own `title` and `items`.
     */
    section?: CVSection;
}

/** Networks the template surfaces as labelled header links. */
const LINKEDIN = "LinkedIn";
const GITHUB = "GitHub";

/** Header (Basics) editor: name, LinkedIn, email, GitHub, mobile (Req 4.1). */
export function HeaderSection({ controller }: SectionEditorProps): React.JSX.Element {
    const { document, editField, updateResume } = controller;
    const basics: Basics = document.resume.basics ?? { name: "" };
    const profiles = basics.profiles ?? [];

    /** Current url stored for a named profile network (or "" if none). */
    const profileUrl = (network: string): string =>
        profiles.find((profile) => profile.network === network)?.url ?? "";

    /**
     * Set the url for a named profile. Editing an existing entry is a
     * path-precise `url` edit; the first value for a network appends a new
     * `{ network, url }` profile. Clearing a never-created link is a no-op.
     */
    const setProfile = (network: string, url: string): void => {
        const index = profiles.findIndex((profile) => profile.network === network);
        if (index >= 0) {
            editField(["resume", "basics", "profiles", index, "url"], url);
        } else if (url !== "") {
            updateResume((resume) => {
                const nextBasics: Basics = { ...(resume.basics ?? { name: "" }) };
                nextBasics.profiles = [...(nextBasics.profiles ?? []), { network, url }];
                return { ...resume, basics: nextBasics };
            });
        }
    };

    return (
        <SectionShell title="Header">
            <TextField
                id="basics-name"
                label="Name"
                value={basics.name}
                placeholder="Varun Dhyani"
                onChange={(value) => editField(["resume", "basics", "name"], value)}
            />
            <TextField
                id="basics-linkedin"
                label="LinkedIn"
                type="url"
                value={profileUrl(LINKEDIN)}
                placeholder="https://www.linkedin.com/in/your-handle/"
                onChange={(value) => setProfile(LINKEDIN, value)}
            />
            <TextField
                id="basics-email"
                label="Email"
                type="email"
                value={basics.email}
                placeholder="you@example.com"
                onChange={(value) => editField(["resume", "basics", "email"], orNull(value))}
            />
            <TextField
                id="basics-github"
                label="GitHub"
                type="url"
                value={profileUrl(GITHUB)}
                placeholder="https://github.com/your-handle"
                onChange={(value) => setProfile(GITHUB, value)}
            />
            <TextField
                id="basics-phone"
                label="Mobile"
                type="tel"
                value={basics.phone}
                placeholder="+91-7830635110"
                onChange={(value) => editField(["resume", "basics", "phone"], orNull(value))}
            />
        </SectionShell>
    );
}
