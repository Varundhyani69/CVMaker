/**
 * Section editors barrel + kind→editor dispatch (Task 10.4).
 *
 * Feature: latex-cv-optimizer. Requirements: 4.1–4.7.
 *
 * Re-exports every per-section editor and maps each built-in {@link SectionKind}
 * to its editor component, so the {@link module:renderer/components/FormPane} can
 * render the editors in the CV_Document's section order (the same order the
 * LaTeX_Renderer emits — Req 5.4). The `custom` kind has no dedicated field
 * editor in this task (its free-form items are managed later), so it maps to
 * `null` and is skipped by the form.
 *
 * @module renderer/components/sections
 */

import type { SectionKind } from "../../../../shared/cv-document";
import { AchievementsSection } from "./AchievementsSection";
import { CertificationsSection } from "./CertificationsSection";
import { CustomSection } from "./CustomSection";
import { EducationSection } from "./EducationSection";
import { HeaderSection, type SectionEditorProps } from "./HeaderSection";
import { OtherExperiencesSection } from "./OtherExperiencesSection";
import { ProjectsSection } from "./ProjectsSection";
import { SkillsSection } from "./SkillsSection";

export { HeaderSection } from "./HeaderSection";
export { SkillsSection } from "./SkillsSection";
export { ProjectsSection } from "./ProjectsSection";
export { CertificationsSection } from "./CertificationsSection";
export { AchievementsSection } from "./AchievementsSection";
export { OtherExperiencesSection } from "./OtherExperiencesSection";
export { EducationSection } from "./EducationSection";
export { CustomSection } from "./CustomSection";
export type { SectionEditorProps } from "./HeaderSection";

/** A section editor component (takes the shared {@link SectionEditorProps}). */
export type SectionEditor = (props: SectionEditorProps) => React.JSX.Element;

/**
 * Map each section kind to its editor. Built-in resume-backed kinds map to their
 * editor; `custom` maps to the structured entry-list {@link CustomSection}.
 * `experience` and `other` render from `resume.work`, so they reuse the
 * work-based {@link OtherExperiencesSection} editor.
 */
export const SECTION_EDITORS: Record<SectionKind, SectionEditor | null> = {
    header: HeaderSection,
    skills: SkillsSection,
    projects: ProjectsSection,
    experience: OtherExperiencesSection,
    certifications: CertificationsSection,
    achievements: AchievementsSection,
    other: OtherExperiencesSection,
    education: EducationSection,
    custom: CustomSection,
};
