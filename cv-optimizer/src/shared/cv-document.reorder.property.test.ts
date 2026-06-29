/**
 * Property-based test for section reordering.
 *
 * Feature: latex-cv-optimizer
 * Property 6: Reordering is an order-preserving permutation.
 *
 * For any CV_Document and any permutation of its sections, reordering produces a
 * section list whose order equals the requested permutation and whose multiset of
 * sections (by id) is unchanged (no additions, no removals, no mutated content).
 *
 * Validates: Requirements 5.3
 */

import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import {
    reorderSections,
    isSectionOrderContiguousAndUnique,
    type CVSection,
    type SectionKind,
} from './cv-document';

/** The eight section kinds the model supports. */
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
 * Generate a CV_Document section list (with unique ids) together with a full
 * permutation of those ids. `order` values are intentionally non-trivial so the
 * test does not assume the input is already normalized.
 */
const sectionsAndPermutation = fc.integer({ min: 0, max: 8 }).chain((n) => {
    const ids = Array.from({ length: n }, (_, i) => `sec-${i}`);

    const sectionsArb = fc
        .array(
            fc.record({
                kind: fc.constantFrom(...SECTION_KINDS),
                visible: fc.boolean(),
                // Arbitrary starting order values (may have gaps/duplicates) to
                // prove reorder does not rely on a pre-normalized input.
                order: fc.integer({ min: -50, max: 50 }),
            }),
            { minLength: n, maxLength: n },
        )
        .map((metas) =>
            metas.map(
                (m, i): CVSection => ({
                    id: ids[i],
                    kind: m.kind,
                    order: m.order,
                    visible: m.visible,
                }),
            ),
        );

    const permutationArb =
        n === 0
            ? fc.constant<string[]>([])
            : fc.shuffledSubarray(ids, { minLength: n, maxLength: n });

    return fc.record({ sections: sectionsArb, permutation: permutationArb });
});

describe('Feature: latex-cv-optimizer, Property 6: Reordering is an order-preserving permutation', () => {
    it('produces the requested order with an unchanged multiset of sections', () => {
        fc.assert(
            fc.property(sectionsAndPermutation, ({ sections, permutation }) => {
                const result = reorderSections(sections, permutation);

                // 1. The resulting order matches the requested permutation exactly:
                //    section i in the output is the section whose id is permutation[i].
                expect(result.map((s) => s.id)).toEqual([...permutation]);

                // 2. `order` values are contiguous and unique (0..n-1), ascending
                //    to match the output position.
                expect(isSectionOrderContiguousAndUnique(result)).toBe(true);
                result.forEach((s, i) => expect(s.order).toBe(i));

                // 3. The multiset of sections (by id) is unchanged — no additions,
                //    no removals.
                expect([...result].map((s) => s.id).sort()).toEqual(
                    [...sections].map((s) => s.id).sort(),
                );

                // 4. Each section's non-order content is preserved (reorder only
                //    rewrites `order`).
                const before = new Map(sections.map((s) => [s.id, s]));
                for (const after of result) {
                    const original = before.get(after.id)!;
                    expect(after.kind).toBe(original.kind);
                    expect(after.visible).toBe(original.visible);
                    expect(after.title).toBe(original.title);
                    expect(after.items).toBe(original.items);
                }
            }),
            { numRuns: 100 },
        );
    });

    it('is idempotent: reordering by the resulting order reproduces the same list', () => {
        fc.assert(
            fc.property(sectionsAndPermutation, ({ sections, permutation }) => {
                const once = reorderSections(sections, permutation);
                const twice = reorderSections(once, once.map((s) => s.id));
                expect(twice.map((s) => s.id)).toEqual(once.map((s) => s.id));
                expect(twice.map((s) => s.order)).toEqual(once.map((s) => s.order));
            }),
            { numRuns: 100 },
        );
    });
});
