/**
 * Apply approved JD-tailored bullets back into a resume (Pure).
 *
 * Feature: latex-cv-optimizer (JD keyword optimization — bullet tailoring).
 *
 * The `/tailor-bullets` endpoint returns a set of {@link TailoredEntry} objects
 * (project/work entries whose bullet points were rephrased to mirror the JD's
 * terminology, honesty-preserving). The user reviews each change and approves
 * the truthful ones; this module applies ONLY the approved entries back into the
 * resume, replacing the matching entry's `highlights`.
 *
 * It is PURE: it never mutates its input and never touches entries the user did
 * not approve.
 *
 * @module renderer/state/tailorBullets
 */

import type { JSONResume } from "../../../shared/cv-document";
import type { TailoredEntry } from "../../../shared/ipc";

/**
 * Return a copy of `resume` with each approved entry's `highlights` replaced by
 * its `tailored` bullets. Entries are matched by `kind` + `index`; an entry that
 * no longer maps to a real project/work item is skipped. Pure.
 *
 * @param resume - The resume to update.
 * @param approved - The tailored entries the user approved.
 * @returns A new resume with the approved bullets applied (input untouched).
 */
export function applyTailoredEntries(
    resume: JSONResume,
    approved: readonly TailoredEntry[]
): JSONResume {
    if (!approved || approved.length === 0) {
        return resume;
    }

    const projects = resume.projects ? resume.projects.map((p) => ({ ...p })) : resume.projects;
    const work = resume.work ? resume.work.map((w) => ({ ...w })) : resume.work;

    for (const entry of approved) {
        if (entry.kind === "project" && projects && projects[entry.index]) {
            projects[entry.index] = {
                ...projects[entry.index],
                highlights: [...entry.tailored],
            };
        } else if (entry.kind === "work" && work && work[entry.index]) {
            work[entry.index] = {
                ...work[entry.index],
                highlights: [...entry.tailored],
            };
        }
    }

    return { ...resume, projects, work };
}
