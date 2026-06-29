/**
 * Pure view-model for the Sessions panel (Feature 4).
 *
 * Feature: latex-cv-optimizer. Requirements: 2.x (CV_Library persistence).
 *
 * The Sessions panel lists saved CV_Documents from `window.api.library.list()`
 * and lets the user open / delete / save them and switch the storage folder. The
 * presentation decisions — sort newest-first, mark which entry is the currently
 * open document, and format the "updated" timestamp — are captured here as pure
 * functions so the list is unit-testable without React or the IPC bridge.
 *
 * @module renderer/state/sessionsView
 */

import type { LibraryEntry } from "../../../shared/ipc";

/** A presentation-ready Sessions list row. */
export interface SessionListItem {
    id: string;
    name: string;
    /** Pre-formatted "updated" label (locale date-time, or "—" when unknown). */
    updatedLabel: string;
    /** The raw ISO timestamp (or `undefined`), retained for tooltips/sorting. */
    updatedAt?: string;
    /** True when this entry is the document currently open in the builder. */
    isCurrent: boolean;
}

/** Parse an ISO timestamp to epoch ms, or `0` when missing/invalid (sorts last). */
function toEpoch(updatedAt?: string): number {
    if (!updatedAt) {
        return 0;
    }
    const ms = Date.parse(updatedAt);
    return Number.isNaN(ms) ? 0 : ms;
}

/** Format an ISO timestamp for display, falling back to the raw value or "—". */
export function formatUpdatedAt(updatedAt?: string): string {
    if (!updatedAt) {
        return "—";
    }
    const ms = Date.parse(updatedAt);
    if (Number.isNaN(ms)) {
        return updatedAt;
    }
    return new Date(ms).toLocaleString();
}

/**
 * Build the Sessions list rows from raw library entries (Req 2.x).
 *
 * Sorts newest-first by `updatedAt` (entries without a timestamp sort last,
 * ties broken by case-insensitive name), marks the row whose id equals
 * `currentId` as the open document, and pre-formats the timestamp. Pure: never
 * mutates `entries`.
 *
 * @param entries - Raw `library.list()` results.
 * @param currentId - The id of the document open in the builder (or `null`).
 */
export function toSessionListItems(
    entries: readonly LibraryEntry[],
    currentId: string | null
): SessionListItem[] {
    return [...entries]
        .sort((a, b) => {
            const diff = toEpoch(b.updatedAt) - toEpoch(a.updatedAt);
            if (diff !== 0) {
                return diff;
            }
            return (a.name ?? "").localeCompare(b.name ?? "", undefined, { sensitivity: "base" });
        })
        .map((entry) => ({
            id: entry.id,
            name: entry.name?.trim() ? entry.name : "(untitled)",
            updatedLabel: formatUpdatedAt(entry.updatedAt),
            updatedAt: entry.updatedAt,
            isCurrent: currentId != null && entry.id === currentId,
        }));
}
