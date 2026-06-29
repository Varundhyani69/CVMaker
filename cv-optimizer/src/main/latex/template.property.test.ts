/**
 * Property-based tests for the LaTeX template renderer's section ordering.
 *
 * Feature: latex-cv-optimizer
 * Property 7: Render order matches section order.
 *
 * For any CV_Document, the order in which sections appear in the rendered LaTeX
 * output matches the `order` of the VISIBLE sections in the CV_Document, and
 * non-visible sections do not appear at all.
 *
 * Validates: Requirements 5.4, 8.5
 */

import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { renderCVDocumentToLatex } from "./template";
import type { CVDocument, CVSection, JSONResume, SectionKind } from "../../shared/cv-document";

/**
 * The seven built-in kinds. Each maps to exactly one resume area, so a document
 * contains AT MOST one section of each built-in kind — this keeps every
 * section's output marker unique and unambiguous.
 */
const BUILTIN_KINDS: readonly Exclude<SectionKind, "custom">[] = [
    "header",
    "skills",
    "projects",
    "experience",
    "certifications",
    "achievements",
    "other",
    "education",
];

/**
 * Stable, unique output markers emitted by `template.ts` for each built-in kind.
 * The header emits no `\section{...}` title, so its banner comment line is used;
 * every other built-in emits a titled `\section{...}` with these exact titles.
 */
const BUILTIN_MARKERS: Record<Exclude<SectionKind, "custom">, string> = {
    header: "% HEADER",
    skills: "\\section{SKILLS}",
    projects: "\\section{PROJECTS}",
    experience: "\\section{EXPERIENCE}",
    certifications: "\\section{CERTIFICATIONS}",
    achievements: "\\section{ACHIEVEMENTS}",
    other: "\\section{OTHER EXPERIENCES}",
    education: "\\section{EDUCATION}",
};

/**
 * Fixed, minimal resume content so each built-in section has something to
 * render. Content never affects ordering; it only guarantees the markers are
 * present. Custom-section titles are chosen to be plain (LaTeX-escape identity)
 * and distinct from every built-in title so each custom marker is unique too.
 */
const RESUME: JSONResume = {
    basics: { name: "Jane Doe", email: "jane@example.com", phone: "+1 555 0100" },
    skills: [{ name: "Languages", keywords: ["TypeScript", "Python"] }],
    projects: [{ name: "Optimizer", highlights: ["Did a thing"] }],
    certificates: [{ name: "Cert A", issuer: "Org" }],
    awards: [{ title: "Award A" }],
    work: [{ name: "Acme", position: "Engineer", highlights: ["Built stuff"] }],
    education: [{ institution: "State University", studyType: "BEng", area: "CS" }],
};

/** The output marker that uniquely identifies a section in the rendered LaTeX. */
function markerFor(section: CVSection): string {
    if (section.kind === "custom") {
        // Custom titles are generated plain (alphanumeric + spaces), so
        // escapeLatex is the identity and the marker is the literal section line.
        return `\\section{${section.title ?? ""}}`;
    }
    return BUILTIN_MARKERS[section.kind];
}

/** A full permutation of `0..n-1` as a fast-check arbitrary. */
function permutationOf(n: number): fc.Arbitrary<number[]> {
    if (n === 0) {
        return fc.constant([]);
    }
    const indices = [...Array(n).keys()];
    return fc.shuffledSubarray(indices, { minLength: n, maxLength: n });
}

/**
 * Arbitrary CV_Document with:
 *  - a random subset (any order) of the built-in kinds, each at most once,
 *  - 0..3 custom sections with unique, plain, distinct titles,
 *  - independent random `visible` flags,
 *  - `order` assigned as a permutation of `0..n-1` (contiguous + unique).
 */
const cvDocumentArb: fc.Arbitrary<CVDocument> = fc
    .record({
        builtins: fc.subarray([...BUILTIN_KINDS]),
        customCount: fc.integer({ min: 0, max: 3 }),
    })
    .chain(({ builtins, customCount }) => {
        const base: Array<{ id: string; kind: SectionKind; title?: string }> = [
            ...builtins.map((kind) => ({ id: kind, kind })),
            ...Array.from({ length: customCount }, (_, i) => ({
                id: `custom-${i}`,
                kind: "custom" as const,
                title: `Custom Section ${i}`,
            })),
        ];
        const n = base.length;
        return fc
            .record({
                visibles: fc.array(fc.boolean(), { minLength: n, maxLength: n }),
                order: permutationOf(n),
            })
            .map(({ visibles, order }): CVDocument => {
                const sections: CVSection[] = base.map((spec, i) => ({
                    id: spec.id,
                    kind: spec.kind,
                    order: order[i],
                    visible: visibles[i],
                    ...(spec.kind === "custom" ? { title: spec.title, items: [] } : {}),
                }));
                return {
                    resume: RESUME,
                    sections,
                    meta: { id: "doc-1", name: "Test", updatedAt: "2025-01-01T00:00:00.000Z" },
                };
            });
    });

describe("Feature: latex-cv-optimizer, Property 7: Render order matches section order", () => {
    it("emits visible sections in ascending `order`, and omits non-visible sections (Validates: Requirements 5.4, 8.5)", () => {
        fc.assert(
            fc.property(cvDocumentArb, (doc) => {
                const output = renderCVDocumentToLatex(doc);

                const visibleInOrder = [...doc.sections]
                    .filter((s) => s.visible)
                    .sort((a, b) => a.order - b.order);

                // 1. Every visible section's marker appears, and the indices are
                //    STRICTLY INCREASING in the same sequence as the sorted order.
                let previousIndex = -1;
                for (const section of visibleInOrder) {
                    const index = output.indexOf(markerFor(section));
                    expect(index).toBeGreaterThanOrEqual(0);
                    expect(index).toBeGreaterThan(previousIndex);
                    previousIndex = index;
                }

                // 2. Non-visible sections never appear in the output.
                for (const section of doc.sections) {
                    if (!section.visible) {
                        expect(output.includes(markerFor(section))).toBe(false);
                    }
                }
            }),
            { numRuns: 100 }
        );
    });
});
