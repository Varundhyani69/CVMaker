/**
 * CV_Builder validation hook — score the current CV_Document (Task 11.1).
 *
 * Feature: latex-cv-optimizer. Requirements: 9.1.
 *
 * Req 9.1: the CV_Builder's "Validate" action scores the current CV_Document
 * with the Scorer and RECORDS the resulting ATS_Score. This hook is the small,
 * typed handler behind that action: it calls `window.api.score(document)` (the
 * main process forwards the document's `resume` to the Agent_Service `/score`),
 * tracks a loading/error/scored phase, and records the returned ATS_Score plus
 * a readable breakdown.
 *
 * All reconciliation lives in the pure {@link reduceScoring} / {@link reduceScoreSuccess}
 * / {@link reduceScoreError} helpers in `scoreState`, so this hook only wires the
 * IPC call to React state. A `cancelled` guard drops a stale response that lands
 * after a newer validate (or after unmount).
 *
 * @module renderer/state/useScore
 */

import { useCallback, useEffect, useRef, useState } from "react";

import type { CVDocument } from "../../../shared/cv-document";
import {
    INITIAL_SCORE_STATE,
    reduceScoreError,
    reduceScoreSuccess,
    reduceScoring,
    type ScoreState,
} from "./scoreState";

/** The controller returned by {@link useScore}. */
export interface ScoreController {
    /** The current validation state (status, recorded ATS_Score, breakdown, error). */
    state: ScoreState;
    /**
     * Validate (score) the given CV_Document against the Scorer and record the
     * resulting ATS_Score (Req 9.1). Safe to call repeatedly; only the latest
     * call's result is applied.
     */
    validate: (document: CVDocument) => void;
}

/**
 * Own the CV_Builder validation state and expose a `validate` action that scores
 * a CV_Document via the Agent_Service `/score` and records the ATS_Score.
 */
export function useScore(): ScoreController {
    const [state, setState] = useState<ScoreState>(INITIAL_SCORE_STATE);

    // Monotonic request id so only the newest validate's result is applied; also
    // bumped on unmount so an in-flight response is ignored.
    const requestIdRef = useRef(0);
    useEffect(() => {
        return () => {
            requestIdRef.current += 1;
        };
    }, []);

    const validate = useCallback((document: CVDocument) => {
        if (!window.api?.score) {
            setState((prev) => reduceScoreError(prev, "Scoring is unavailable."));
            return;
        }

        const requestId = requestIdRef.current + 1;
        requestIdRef.current = requestId;

        setState((prev) => reduceScoring(prev));

        window.api
            .score(document)
            .then((result) => {
                if (requestIdRef.current !== requestId) {
                    return;
                }
                setState(reduceScoreSuccess(result));
            })
            .catch((error: unknown) => {
                if (requestIdRef.current !== requestId) {
                    return;
                }
                const message = error instanceof Error ? error.message : String(error);
                setState((prev) => reduceScoreError(prev, message));
            });
    }, []);

    return { state, validate };
}
