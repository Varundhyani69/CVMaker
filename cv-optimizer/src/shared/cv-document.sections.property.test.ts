/**
 * Property-based tests for the pure section add/remove operations.
 *
 * Feature: latex-cv-optimizer
 * Property 5: Section add then remove is identity.
 *
 * For any CV_Document and any new CV_Section, adding the section makes it
 * present (and increases the section count by exactly one), and removing it
 * returns the section list to its original contents and order.
 *
 * Validates: Requirements 5.1, 5.2
 */

import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import {
    addSection,
    removeSection,
    normalizeSectionOrder,
    isSectionOrderContiguousAndUnique,
    type CVSection,
    type SectionKind,
} from './cv-document';

/** The section kinds a generated section may take. */
const SECTION_KINDS: readonly SectionKind[] = [
    'header',
    'skills',
    'projects',
    'certifications',
    'achievements',
    'other',
    'education',
    'custom',
];

/**
 * Generate a single {@link CVSection} with a caller-supplied id. `order` is a
 * placeholder here — the operations under test renumber it — so any integer is
 * fine. `visible`, `title`, and `items` are varied to exercise field copying.
 */
function sectionArb(id: string): fc.Arbitrary<CVSection> {
    return fc.record({
        id: fc.constant(id),
        kind: fc.constantFrom(...SECTION_KINDS),
        order: fc.integer({ min: -5, max: 50 }),
        visible: fc.boolean(),
        title: fc.option(fc.string(), { nil: undefined }),
        items: fc.option(fc.array(fc.string(), { maxLength: 3 }), { nil: undefined }),
    });
}

/**
 * Generate an arbitrary starting section list together with a fresh section
 * whose id is guaranteed NOT to collide with any existing section. We first
 * pick a set of UNIQUE ids (so the starting list itself has no duplicate ids),
 * then derive a distinct new id for the section to be added.
 */
const scenarioArb = fc
    .uniqueArray(fc.string(), { minLength: 0, maxLength: 8 })
    .chain((ids) => {
        const sections = fc.tuple(...ids.map((id) => sectionArb(id)));
        // A new id distinct from every existing id.
        const newId = fc
            .string()
            .filter((candidate) => !ids.includes(candidate));
        return fc.record({
            sections,
            newSection: newId.chain((id) => sectionArb(id)),
        });
    });

/** Compare two section lists by (id, order) pairs, in array order. */
function sameContentsAndOrder(a: CVSection[], b: CVSection[]): boolean {
    if (a.length !== b.length) {
        return false;
    }
    return a.every(
        (section, index) =>
            section.id === b[index].id && section.order === b[index].order,
    );
}

describe('Feature: latex-cv-optimizer, Property 5: Section add then remove is identity', () => {
    it('addSection makes the new section present and increases the count by exactly one', () => {
        fc.assert(
            fc.property(scenarioArb, ({ sections, newSection }) => {
                const added = addSection(sections, newSection);

                // Count increases by exactly one.
                expect(added.length).toBe(sections.length + 1);

                // The new section is present (by id).
                expect(added.some((s) => s.id === newSection.id)).toBe(true);

                // The result keeps the contiguous/unique order invariant.
                expect(isSectionOrderContiguousAndUnique(added)).toBe(true);
            }),
            { numRuns: 100 },
        );
    });

    it('removeSection after addSection restores the original contents and order', () => {
        fc.assert(
            fc.property(scenarioArb, ({ sections, newSection }) => {
                // The operations normalize order, so the identity is against the
                // normalized form of the original list.
                const original = normalizeSectionOrder(sections);

                const roundTrip = removeSection(
                    addSection(sections, newSection),
                    newSection.id,
                );

                expect(sameContentsAndOrder(roundTrip, original)).toBe(true);
                expect(isSectionOrderContiguousAndUnique(roundTrip)).toBe(true);
            }),
            { numRuns: 100 },
        );
    });
});
