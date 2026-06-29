/**
 * JD (job description) optimization-target store (Task 13.1).
 *
 * Feature: latex-cv-optimizer. Requirements: 6.3 (store the JD text as the
 * optimization target), 6.4 (gate optimization when no JD is present).
 *
 * The JD store is intentionally a small, PURE, dependency-free module so it can
 * be reasoned about and property-tested in isolation. Task 13.2 property-tests
 * the round-trip (Property 9: "the stored optimization target equals the
 * provided text"), so {@link storeJD}/{@link readJD} MUST preserve the user's
 * text verbatim — no trimming, normalization, or transformation of the stored
 * value. (Trimming is used ONLY by {@link hasJD} for the gating decision, never
 * to mutate what is stored.)
 *
 * @module renderer/state/jdStore
 */

/** The JD optimization target the JD_Optimizer holds for an optimize run. */
export interface JDState {
    /**
     * The JD text stored verbatim as the optimization target (Req 6.3). This is
     * exactly what the user pasted/uploaded — never trimmed or normalized.
     */
    text: string;
}

/** The initial, empty JD store (no optimization target provided yet). */
export const EMPTY_JD_STATE: JDState = { text: "" };

/**
 * Store JD text as the optimization target (Req 6.3).
 *
 * Pure: returns a NEW {@link JDState} whose `text` equals `text` exactly, so
 * {@link readJD} round-trips it byte-for-byte (Property 9). The input state is
 * never mutated.
 *
 * @param _state - The previous JD state (its prior text is replaced).
 * @param text - The JD text the user provided (stored verbatim).
 */
export function storeJD(_state: JDState, text: string): JDState {
    return { text };
}

/**
 * Read back the stored optimization target. Round-trips with {@link storeJD}:
 * `readJD(storeJD(s, t)) === t` for any string `t`.
 */
export function readJD(state: JDState): string {
    return state.text;
}

/**
 * Whether a usable JD has been provided — the gate for starting optimization
 * (Req 6.4). A JD counts as present only when it has non-whitespace content;
 * an empty or whitespace-only target is treated as "no JD" so the JD_Optimizer
 * prompts the user for one. This inspects the stored value WITHOUT mutating it.
 */
export function hasJD(state: JDState): boolean {
    return state.text.trim().length > 0;
}
