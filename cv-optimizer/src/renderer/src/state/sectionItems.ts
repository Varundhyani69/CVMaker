/**
 * Pure reducer for a custom section's structured entry list (Feature 3).
 *
 * Feature: latex-cv-optimizer. Requirements: 5.1 (custom sections carry their
 * own items), 5.4 (rendered in section order).
 *
 * A `custom` {@link CVSection} owns an `items` array which the LaTeX_Renderer
 * (`template.ts` → `renderCustom`/`renderSectionEntry`) renders as a list of
 * structured {@link SectionEntry} blocks: a bold `heading`, optional `subheading`,
 * optional `link {label,url}`, optional right-aligned `date`, a nested list of
 * `bullets`, and an optional `tech` line. (Items may also be plain strings for
 * backward compatibility; this editor authors structured entries.)
 *
 * This module is the dependency-free, PURE seam the custom editor mutates
 * through: add/remove/update/reorder an entry, and add/remove/update/reorder a
 * bullet inside an entry. Every function returns a fresh array and never mutates
 * its input, so it is trivially unit-testable without React.
 *
 * @module renderer/state/sectionItems
 */

import type { SectionEntry } from "../../../shared/cv-document";

/** A custom section's item: a structured entry or a plain bullet string. */
export type SectionItem = string | SectionEntry;

/** A fresh, empty structured entry. */
export function emptyEntry(): SectionEntry {
    return { heading: "", bullets: [] };
}

/** Append a new empty {@link SectionEntry} to the items list. */
export function addEntry(items: readonly SectionItem[]): SectionItem[] {
    return [...items, emptyEntry()];
}

/** Remove the item at `index` (out-of-range index returns a copy unchanged). */
export function removeEntry(items: readonly SectionItem[], index: number): SectionItem[] {
    return items.filter((_, i) => i !== index);
}

/**
 * Apply a partial patch to the {@link SectionEntry} at `index`. If the item is a
 * plain string it is first promoted to an entry whose `heading` is that string.
 * Out-of-range index returns a copy unchanged.
 */
export function updateEntry(
    items: readonly SectionItem[],
    index: number,
    patch: Partial<SectionEntry>
): SectionItem[] {
    return items.map((item, i) => {
        if (i !== index) {
            return item;
        }
        const entry: SectionEntry = typeof item === "string" ? { heading: item } : { ...item };
        return { ...entry, ...patch };
    });
}

/** Move the entry at `index` to `targetIndex` (clamped). Out-of-range source no-ops. */
export function moveEntry(
    items: readonly SectionItem[],
    index: number,
    targetIndex: number
): SectionItem[] {
    if (index < 0 || index >= items.length) {
        return [...items];
    }
    const next = [...items];
    const to = Math.max(0, Math.min(targetIndex, next.length - 1));
    const [moved] = next.splice(index, 1);
    next.splice(to, 0, moved);
    return next;
}

/** Read an item's bullets as a concrete array (promoting a plain string entry). */
function bulletsOf(item: SectionItem): string[] {
    if (typeof item === "string") {
        return [];
    }
    return item.bullets ? [...item.bullets] : [];
}

/** Append a blank bullet to the entry at `index`. */
export function addBullet(items: readonly SectionItem[], index: number): SectionItem[] {
    return updateEntry(items, index, { bullets: [...bulletsOf(items[index] ?? ""), ""] });
}

/** Edit bullet `bulletIndex` of the entry at `index`. */
export function updateBullet(
    items: readonly SectionItem[],
    index: number,
    bulletIndex: number,
    value: string
): SectionItem[] {
    const bullets = bulletsOf(items[index] ?? "").map((b, i) => (i === bulletIndex ? value : b));
    return updateEntry(items, index, { bullets });
}

/** Remove bullet `bulletIndex` from the entry at `index`. */
export function removeBullet(
    items: readonly SectionItem[],
    index: number,
    bulletIndex: number
): SectionItem[] {
    const bullets = bulletsOf(items[index] ?? "").filter((_, i) => i !== bulletIndex);
    return updateEntry(items, index, { bullets });
}

/** Move bullet `bulletIndex` of the entry at `index` to `targetIndex` (clamped). */
export function moveBullet(
    items: readonly SectionItem[],
    index: number,
    bulletIndex: number,
    targetIndex: number
): SectionItem[] {
    const bullets = bulletsOf(items[index] ?? "");
    if (bulletIndex < 0 || bulletIndex >= bullets.length) {
        return [...items];
    }
    const to = Math.max(0, Math.min(targetIndex, bullets.length - 1));
    const [moved] = bullets.splice(bulletIndex, 1);
    bullets.splice(to, 0, moved);
    return updateEntry(items, index, { bullets });
}
