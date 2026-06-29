/**
 * Pure one-page badge model for the preview pane (Feature 5).
 *
 * Feature: latex-cv-optimizer. Requirements: 3.3 (preview), one-page guardrail.
 *
 * The university wants a one-page CV, but the user may intentionally overflow, so
 * this is a NON-BLOCKING signal, not an error. Given the `pageCount` parsed from
 * a compiled render ({@link RenderResult.pageCount}), this maps to a small badge:
 *   - `pageCount === 1` → green "1 page" (good);
 *   - `pageCount  >  1` → amber "N pages — exceeds one page" (warning);
 *   - unknown/absent     → no badge.
 *
 * Pure and dependency-free so the mapping is unit-testable without React.
 *
 * @module renderer/state/pageBadge
 */

/** The badge descriptor the preview header renders. */
export interface PageBadge {
    /** `"ok"` (green, one page) or `"warn"` (amber, multi-page). */
    tone: "ok" | "warn";
    /** The badge caption. */
    label: string;
}

/**
 * Map a parsed page count to a {@link PageBadge}, or `null` when the count is
 * unknown (no compiled PDF yet, or it could not be parsed).
 *
 * @param pageCount - The render's parsed page count (or `null`/`undefined`).
 */
export function pageBadge(pageCount: number | null | undefined): PageBadge | null {
    if (pageCount == null || !Number.isFinite(pageCount) || pageCount < 1) {
        return null;
    }
    if (pageCount === 1) {
        return { tone: "ok", label: "1 page" };
    }
    return { tone: "warn", label: `${pageCount} pages — exceeds one page` };
}
