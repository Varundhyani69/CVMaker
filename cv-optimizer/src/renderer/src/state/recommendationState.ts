/**
 * Pure Skill_Recommendation + Comfort_Level reconciliation (Task 13.3).
 *
 * Feature: latex-cv-optimizer. Requirements: 7.1, 7.2.
 *
 * Req 7.1: the JD_Optimizer requests Skill_Recommendations for the CV + JD and
 * DISPLAYS them. Req 7.2: the user assigns a Comfort_Level — "I know this" /
 * "somewhat / kind of" / "don't add" — to each recommendation, and that
 * selection is collected into the `{ skill: Comfort_Level }` comfort map the
 * optimize step (task 14.1) passes to `window.api.optimize(...)`.
 *
 * This module owns the SMALL PURE state machine behind the "Get recommendations"
 * action and the comfort-map construction — kept free of React and the IPC
 * bridge (mirroring {@link module:renderer/state/scoreState}) so it can be
 * unit-tested directly. The hook {@link module:renderer/state/useJDOptimizer}
 * wires these reducers to React state and the `recommend`/`optimize` IPC calls.
 *
 * @module renderer/state/recommendationState
 */

import type { ComfortLevel, RecommendResult, SkillRecommendation } from "../../../shared/ipc";

/** A selectable Comfort_Level option for the gating UI (Req 7.2). */
export interface ComfortOption {
    /** The {@link ComfortLevel} stored in the comfort map. */
    value: ComfortLevel;
    /** The user-facing label, matching the wording in Req 7.2. */
    label: string;
}

/**
 * The three Comfort_Level choices offered per recommendation (Req 7.2), in
 * display order. The labels mirror the requirement wording; the `value`s are the
 * `ComfortLevel` keys passed to `/optimize`.
 */
export const COMFORT_OPTIONS: readonly ComfortOption[] = [
    { value: "i_know_this", label: "I know this" },
    { value: "somewhat", label: "Somewhat / kind of" },
    { value: "dont_add", label: "Don't add" },
] as const;

/** The phase of the "Get recommendations" action. */
export type RecommendStatus = "idle" | "loading" | "loaded" | "error";

/** The reconciled recommendation state the JD_Optimizer renders from. */
export interface RecommendState {
    /** Current phase of the recommend action. */
    status: RecommendStatus;
    /**
     * The displayed Skill_Recommendations (Req 7.1), each carrying the user's
     * assigned {@link ComfortLevel} in `comfort` (or `null` until gated, Req 7.2).
     */
    recommendations: SkillRecommendation[];
    /** The recommend-failure message to display, or `null` when not in error. */
    error: string | null;
}

/** The initial recommendation state: nothing requested yet. */
export const INITIAL_RECOMMEND_STATE: RecommendState = {
    status: "idle",
    recommendations: [],
    error: null,
};

/** Fallback message when a recommend failure carries no detail. */
const DEFAULT_RECOMMEND_ERROR = "Could not get skill recommendations.";

/**
 * Move the state into the "loading" phase while a `/recommend-skills` call is in
 * flight. Clears any prior recommendations and error so a fresh request starts
 * from a clean slate.
 */
export function reduceRecommendLoading(): RecommendState {
    return { status: "loading", recommendations: [], error: null };
}

/**
 * Fold a successful {@link RecommendResult} into the state (Req 7.1): display the
 * returned recommendations with their `comfort` left ungated (`null`) unless the
 * service already supplied one. Clears any error.
 *
 * @param result - The `/recommend-skills` result.
 */
export function reduceRecommendSuccess(result: RecommendResult): RecommendState {
    const recommendations = (result?.recommendations ?? []).map((rec) => ({
        ...rec,
        comfort: rec.comfort ?? null,
    }));
    return { status: "loaded", recommendations, error: null };
}

/**
 * Fold a recommend failure into the state, surfacing the message and clearing
 * any stale recommendations.
 *
 * @param message - The failure message to display.
 */
export function reduceRecommendError(message: string): RecommendState {
    return {
        status: "error",
        recommendations: [],
        error: message.trim() || DEFAULT_RECOMMEND_ERROR,
    };
}

/**
 * Assign a {@link ComfortLevel} to the recommendation for `skill` (Req 7.2).
 *
 * Returns a COPY of `recommendations` with the matching entry's `comfort` set;
 * non-matching entries are returned unchanged. Pure: never mutates the input.
 *
 * @param recommendations - The current recommendation list.
 * @param skill - The `skill` of the recommendation to gate.
 * @param comfort - The Comfort_Level to assign.
 */
export function setRecommendationComfort(
    recommendations: SkillRecommendation[],
    skill: string,
    comfort: ComfortLevel
): SkillRecommendation[] {
    return recommendations.map((rec) =>
        rec.skill === skill ? { ...rec, comfort } : rec
    );
}

/**
 * Build the `{ skill: Comfort_Level }` comfort map from the user's per-
 * recommendation selections (Req 7.2) — the map passed to `/optimize` in task
 * 14.1.
 *
 * Only recommendations the user has actually gated (non-`null` `comfort`) are
 * included; un-gated recommendations are omitted so the optimizer is told
 * nothing about skills the user has not yet decided on. When the same `skill`
 * appears more than once, the LAST gated occurrence wins (later UI selections
 * override earlier duplicates). Pure: never mutates the input.
 *
 * @param recommendations - The (possibly partially gated) recommendation list.
 * @returns A map from skill name to the assigned Comfort_Level.
 */
export function buildComfortMap(
    recommendations: SkillRecommendation[]
): Record<string, ComfortLevel> {
    const comfortMap: Record<string, ComfortLevel> = {};
    for (const rec of recommendations) {
        if (rec.comfort !== null && rec.comfort !== undefined) {
            comfortMap[rec.skill] = rec.comfort;
        }
    }
    return comfortMap;
}
