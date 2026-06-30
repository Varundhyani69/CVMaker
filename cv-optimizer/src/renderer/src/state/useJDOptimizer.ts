/**
 * JD_Optimizer ingestion state hook (Task 13.1).
 *
 * Feature: latex-cv-optimizer.
 * Requirements:
 *   6.1 — ingest a CV by extracting from a PDF (via `window.api.extract`).
 *   6.2 — ingest a CV from a saved CV_Library document.
 *   6.3 — store the pasted/uploaded JD text as the optimization target.
 *   6.4 — IF optimization starts without a JD, prompt the user for one.
 *   6.5 — IF PDF extraction produces no valid CV, surface the extraction failure.
 *
 * This hook owns the JD_Optimizer's ingestion state — the ingested
 * {@link CVDocument}, the {@link JDState} optimization target, the PDF-extraction
 * status, and the "needs a JD" prompt — and exposes the ingestion actions the
 * UI ({@link module:renderer/components/JDOptimizer}) calls. It is deliberately
 * separate from the CV_Builder's {@link module:renderer/state/useCVDocument} so
 * Feature 2 can evolve (skill gating in 13.3, optimize wiring in 14.1) without
 * disturbing the builder. JD storage delegates to the pure
 * {@link module:renderer/state/jdStore} so task 13.2 can property-test the
 * round-trip independently.
 *
 * @module renderer/state/useJDOptimizer
 */

import { useCallback, useMemo, useRef, useState } from "react";

import { type CVDocument } from "../../../shared/cv-document";
import { addKeywordsToResume } from "../../../shared/keyword-match";
import { applyTailoredEntries } from "./tailorBullets";
import { buildImportedDocument } from "./usePdfImport";
import type { ComfortLevel, OptimizeResult, TailoredEntry } from "../../../shared/ipc";
import { EMPTY_JD_STATE, hasJD, readJD, storeJD, type JDState } from "./jdStore";
import {
    INITIAL_EXTRACT_PROGRESS,
    reduceExtractProgress,
    reduceExtractStart,
    type ExtractProgressState,
} from "./extractProgressState";
import {
    INITIAL_OPTIMIZE_PROGRESS,
    reduceOptimizeProgress,
    reduceOptimizeStart,
    type OptimizeProgressState,
} from "./optimizeProgressState";
import {
    INITIAL_RECOMMEND_STATE,
    buildComfortMap,
    reduceRecommendError,
    reduceRecommendLoading,
    reduceRecommendSuccess,
    setRecommendationComfort,
    type RecommendState,
} from "./recommendationState";

/** Status of the most recent PDF-extraction attempt (Req 6.1, 6.5). */
export type IngestStatus =
    | { kind: "idle" }
    | { kind: "extracting" }
    | { kind: "error"; message: string };

/** Human-readable message shown when optimization is started without a JD (Req 6.4). */
export const JD_REQUIRED_MESSAGE =
    "Add a job description before starting optimization.";

/** Friendly message surfaced when PDF extraction yields no valid CV (Req 6.5). */
export const EXTRACTION_FAILED_MESSAGE =
    "Could not extract a CV from the selected PDF. Try a different file, or load a saved CV from your library.";

/** Status of the (stubbed-for-13.3) optimize run; full wiring lands in task 14.1. */
export type OptimizeRunStatus =
    | { kind: "idle" }
    | { kind: "running" }
    | { kind: "done"; result: OptimizeResult }
    | { kind: "error"; message: string };

/** Status of the JD bullet-tailoring request (honesty-gated keyword alignment). */
export type TailorStatus =
    | { kind: "idle" }
    | { kind: "loading" }
    /** The LLM proposed changes to these entries (await user review/approval). */
    | { kind: "loaded"; entries: TailoredEntry[] }
    /** The LLM ran but proposed no changes. */
    | { kind: "empty" }
    | { kind: "error"; message: string };

/**
 * The JD_Optimizer ingestion controller returned by {@link useJDOptimizer}.
 * Holds the ingested CV + JD and the ingestion actions; later Feature 2 tasks
 * (skill gating, optimize loop) read {@link JDOptimizerController.cvDocument} and
 * {@link JDOptimizerController.jd}.
 */
export interface JDOptimizerController {
    /** The ingested CV_Document, or `null` until a CV is provided (Req 6.1, 6.2). */
    cvDocument: CVDocument | null;
    /** The JD optimization-target store (Req 6.3). */
    jd: JDState;
    /** Status of the most recent PDF extraction (Req 6.1, 6.5). */
    ingestStatus: IngestStatus;
    /**
     * Determinate per-section progress for the in-flight PDF extraction, folded
     * from the `/extract-stream` progress events (Req 6.1). `active` is `false`
     * (and the UI hidden) outside an import; before the first event arrives it is
     * `active` but indeterminate so the UI can fall back to an indeterminate bar.
     */
    extractProgress: ExtractProgressState;
    /**
     * Seconds elapsed since the current PDF extraction started (`0` when idle).
     * Drives the elapsed-time indicator shown alongside the progress bar.
     */
    extractElapsedSeconds: number;
    /** Set when optimization was requested without a JD (Req 6.4); else `null`. */
    jdPrompt: string | null;

    /** The Skill_Recommendation + Comfort_Level gating state (Req 7.1, 7.2). */
    recommend: RecommendState;
    /**
     * The `{ skill: Comfort_Level }` map built from the user's selections
     * (Req 7.2), ready to hand to `window.api.optimize(...)` in task 14.1.
     */
    comfortMap: Record<string, ComfortLevel>;
    /** Status of the (stubbed) optimize run; full presentation lands in task 14.1. */
    optimizeRun: OptimizeRunStatus;

    /** Status of the JD bullet-tailoring request (keyword alignment of bullets). */
    tailor: TailorStatus;

    /**
     * Determinate per-iteration progress for the in-flight optimization, folded
     * from the `/optimize-stream` progress events (Req 8.1, 8.4). `active` is
     * `false` (and the UI hidden) outside a run; before the first event arrives
     * it is `active` but indeterminate so the UI can fall back to an
     * indeterminate bar.
     */
    optimizeProgress: OptimizeProgressState;
    /**
     * Seconds elapsed since the current optimization started (`0` when idle).
     * Drives the elapsed-time indicator shown alongside the progress bar.
     */
    optimizeElapsedSeconds: number;

    /** Ingest a CV by extracting from a PDF the user picks (Req 6.1, 6.5). */
    ingestFromPdf: () => Promise<void>;
    /** Ingest a CV from a saved CV_Library document by id or path (Req 6.2). */
    ingestFromLibrary: (idOrPath: string) => Promise<void>;
    /** Use an already-loaded CV_Document directly (e.g. handed over from the builder). */
    setCvDocument: (doc: CVDocument | null) => void;
    /**
     * Add user-confirmed JD keywords into the ingested CV's Skills section
     * (deterministic, honesty-gated insertion). No-op when no CV is ingested.
     * The keyword-match report recomputes from the updated CV automatically.
     */
    applyKeywords: (displays: readonly string[]) => void;
    /** Store the JD text as the optimization target (Req 6.3). Clears any JD prompt. */
    setJD: (text: string) => void;
    /**
     * Attempt to begin optimization. Returns `true` when ingestion is complete
     * (a CV and a non-empty JD are present); when no JD is present it sets
     * {@link JDOptimizerController.jdPrompt} (Req 6.4) and returns `false`. The
     * actual optimize→score loop is wired in task 14.1.
     */
    requestOptimize: () => boolean;
    /**
     * Request Skill_Recommendations for the ingested CV against the stored JD
     * (Req 7.1). Requires a CV and a non-empty JD; with no JD it sets the JD
     * prompt (Req 6.4) and does not call the service.
     */
    getRecommendations: () => Promise<void>;
    /** Assign a Comfort_Level to a recommendation, updating the comfort map (Req 7.2). */
    setComfort: (skill: string, comfort: ComfortLevel) => void;
    /**
     * Ask the Agent_Service to rephrase the CV's project/experience bullets so
     * they mirror the JD's terminology (honesty-preserving). Requires a CV and a
     * non-empty JD; populates {@link JDOptimizerController.tailor} with the
     * proposed before/after changes for the user to review.
     */
    tailorBullets: () => Promise<void>;
    /**
     * Apply the user-approved tailored entries back into the ingested CV
     * (replacing those entries' bullets), and clear the tailor state.
     */
    applyTailored: (approved: readonly TailoredEntry[]) => void;
    /** Discard the current tailor proposals without applying any. */
    dismissTailor: () => void;
    /**
     * Stub for task 14.1: hand the CV + JD + comfort map to `window.api.optimize`
     * and store the {@link OptimizeResult}. The full results presentation (history,
     * non-regression comparison, re-render) is task 14.x.
     */
    runOptimize: () => Promise<void>;
}

/** Best-effort friendly message for an extraction failure (Req 6.5). */
function describeExtractionError(error: unknown): string {
    // The Agent_Service signals an empty/failed extraction with a 409
    // `extraction_failed`; any reject here means we could not produce a CV.
    void error;
    return EXTRACTION_FAILED_MESSAGE;
}

/**
 * Own the JD_Optimizer's ingestion state (Req 6.1–6.5).
 *
 * @param initial - Optional starting CV_Document (e.g. handed over from the
 *                  CV_Builder); defaults to no CV ingested yet.
 */
export function useJDOptimizer(initial?: CVDocument | null): JDOptimizerController {
    const [cvDocument, setCvDocumentState] = useState<CVDocument | null>(initial ?? null);
    const [jd, setJdState] = useState<JDState>(EMPTY_JD_STATE);
    const [ingestStatus, setIngestStatus] = useState<IngestStatus>({ kind: "idle" });
    const [extractProgress, setExtractProgress] = useState<ExtractProgressState>(
        INITIAL_EXTRACT_PROGRESS
    );
    const [extractElapsedSeconds, setExtractElapsedSeconds] = useState(0);
    const [jdPrompt, setJdPrompt] = useState<string | null>(null);
    const [recommend, setRecommend] = useState<RecommendState>(INITIAL_RECOMMEND_STATE);
    const [optimizeRun, setOptimizeRun] = useState<OptimizeRunStatus>({ kind: "idle" });
    const [tailor, setTailor] = useState<TailorStatus>({ kind: "idle" });
    const [optimizeProgress, setOptimizeProgress] = useState<OptimizeProgressState>(
        INITIAL_OPTIMIZE_PROGRESS
    );
    const [optimizeElapsedSeconds, setOptimizeElapsedSeconds] = useState(0);

    // Monotonic request id so only the newest "Get recommendations" result is
    // applied; a stale response landing after a newer request is dropped.
    const recommendRequestIdRef = useRef(0);

    // Interval handle for the elapsed-seconds timer shown during PDF extraction.
    const extractTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

    // Stop and clear the extraction elapsed-time interval, if running.
    const stopExtractTimer = useCallback(() => {
        if (extractTimerRef.current !== null) {
            clearInterval(extractTimerRef.current);
            extractTimerRef.current = null;
        }
    }, []);

    // Interval handle for the elapsed-seconds timer shown during optimization.
    const optimizeTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

    // Stop and clear the optimization elapsed-time interval, if running.
    const stopOptimizeTimer = useCallback(() => {
        if (optimizeTimerRef.current !== null) {
            clearInterval(optimizeTimerRef.current);
            optimizeTimerRef.current = null;
        }
    }, []);

    const setCvDocument = useCallback((doc: CVDocument | null) => {
        setCvDocumentState(doc);
    }, []);

    const applyKeywords = useCallback((displays: readonly string[]) => {
        if (!displays || displays.length === 0) {
            return;
        }
        setCvDocumentState((previous) =>
            previous
                ? { ...previous, resume: addKeywordsToResume(previous.resume, displays) }
                : previous
        );
    }, []);

    const setJD = useCallback((text: string) => {
        // Store verbatim as the optimization target (Req 6.3).
        setJdState((previous) => storeJD(previous, text));
        // Providing a JD clears any outstanding "needs a JD" prompt (Req 6.4).
        setJdPrompt(null);
    }, []);

    const ingestFromPdf = useCallback(async () => {
        if (!window.api?.openPdfDialog || !window.api?.extract) {
            setIngestStatus({ kind: "error", message: EXTRACTION_FAILED_MESSAGE });
            return;
        }
        const pdfPath = await window.api.openPdfDialog();
        if (!pdfPath) {
            // User cancelled the file dialog — leave the current state untouched.
            return;
        }
        setIngestStatus({ kind: "extracting" });

        // Begin determinate-progress tracking + an elapsed-seconds timer for the
        // long, local-LLM extraction (Req 6.1). Progress events arrive over the
        // main→renderer bridge; if none arrive (older buffered path) the UI shows
        // an indeterminate indicator while this state stays active-but-empty.
        setExtractProgress(reduceExtractStart());
        setExtractElapsedSeconds(0);
        const startedAt = Date.now();
        stopExtractTimer();
        extractTimerRef.current = setInterval(() => {
            setExtractElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000));
        }, 1000);

        let unsubscribeProgress: (() => void) | undefined;
        if (window.api.onExtractProgress) {
            unsubscribeProgress = window.api.onExtractProgress((payload) => {
                setExtractProgress((previous) => reduceExtractProgress(previous, payload));
            });
        }

        try {
            const result = await window.api.extract(pdfPath);
            const resume = result?.cv_document;
            if (!resume) {
                setIngestStatus({ kind: "error", message: EXTRACTION_FAILED_MESSAGE });
                return;
            }
            // Preserve the user's original section headings (e.g. "OTHER
            // EXPERIENCES") captured during extraction, the same way the Builder
            // import does — so the JD-Optimizer doesn't relabel sections.
            setCvDocumentState(buildImportedDocument(resume, result?.section_titles));
            setIngestStatus({ kind: "idle" });
        } catch (error) {
            // Surface the extraction failure with a clear message (Req 6.5).
            setIngestStatus({ kind: "error", message: describeExtractionError(error) });
        } finally {
            // Clear the progress UI on success/error and tear down the timer +
            // progress subscription.
            unsubscribeProgress?.();
            stopExtractTimer();
            setExtractProgress(INITIAL_EXTRACT_PROGRESS);
        }
    }, [stopExtractTimer]);

    const ingestFromLibrary = useCallback(async (idOrPath: string) => {
        if (!window.api?.library?.read) {
            setIngestStatus({ kind: "error", message: "The CV library is unavailable." });
            return;
        }
        setIngestStatus({ kind: "extracting" });
        try {
            const doc = await window.api.library.read(idOrPath);
            setCvDocumentState(doc);
            setIngestStatus({ kind: "idle" });
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            setIngestStatus({ kind: "error", message });
        }
    }, []);

    const requestOptimize = useCallback((): boolean => {
        if (!hasJD(jd)) {
            // Prompt for a JD instead of starting the loop (Req 6.4).
            setJdPrompt(JD_REQUIRED_MESSAGE);
            return false;
        }
        setJdPrompt(null);
        // Optimize-loop wiring lands in task 14.1; readiness is reported here.
        return cvDocument !== null;
    }, [jd, cvDocument]);

    const getRecommendations = useCallback(async () => {
        // Recommendations need both a CV and a JD; gate on the JD (Req 6.4).
        if (!hasJD(jd)) {
            setJdPrompt(JD_REQUIRED_MESSAGE);
            return;
        }
        setJdPrompt(null);
        if (!cvDocument) {
            setRecommend(reduceRecommendError("Import or load a CV before requesting recommendations."));
            return;
        }
        if (!window.api?.recommend) {
            setRecommend(reduceRecommendError("Skill recommendations are unavailable."));
            return;
        }

        const requestId = recommendRequestIdRef.current + 1;
        recommendRequestIdRef.current = requestId;
        setRecommend(reduceRecommendLoading());

        try {
            const result = await window.api.recommend(cvDocument, readJD(jd));
            if (recommendRequestIdRef.current !== requestId) {
                return;
            }
            setRecommend(reduceRecommendSuccess(result));
        } catch (error) {
            if (recommendRequestIdRef.current !== requestId) {
                return;
            }
            const message = error instanceof Error ? error.message : String(error);
            setRecommend(reduceRecommendError(message));
        }
    }, [jd, cvDocument]);

    const setComfort = useCallback((skill: string, comfort: ComfortLevel) => {
        // Assign the Comfort_Level to the matching recommendation (Req 7.2).
        setRecommend((previous) => ({
            ...previous,
            recommendations: setRecommendationComfort(previous.recommendations, skill, comfort),
        }));
    }, []);

    const tailorBullets = useCallback(async () => {
        if (!hasJD(jd)) {
            setJdPrompt(JD_REQUIRED_MESSAGE);
            return;
        }
        setJdPrompt(null);
        if (!cvDocument) {
            setTailor({ kind: "error", message: "Import or load a CV before tailoring bullets." });
            return;
        }
        if (!window.api?.tailorBullets) {
            setTailor({ kind: "error", message: "Bullet tailoring is unavailable." });
            return;
        }
        setTailor({ kind: "loading" });
        try {
            const result = await window.api.tailorBullets(cvDocument, readJD(jd));
            const entries = result?.entries ?? [];
            setTailor(entries.length === 0 ? { kind: "empty" } : { kind: "loaded", entries });
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            setTailor({ kind: "error", message });
        }
    }, [jd, cvDocument]);

    const applyTailored = useCallback((approved: readonly TailoredEntry[]) => {
        if (!approved || approved.length === 0) {
            setTailor({ kind: "idle" });
            return;
        }
        setCvDocumentState((previous) =>
            previous
                ? { ...previous, resume: applyTailoredEntries(previous.resume, approved) }
                : previous
        );
        setTailor({ kind: "idle" });
    }, []);

    const dismissTailor = useCallback(() => {
        setTailor({ kind: "idle" });
    }, []);

    // The `{ skill: Comfort_Level }` map handed to `/optimize` (Req 7.2, task 14.1).
    const comfortMap = useMemo(
        () => buildComfortMap(recommend.recommendations),
        [recommend.recommendations]
    );

    const runOptimize = useCallback(async () => {
        // Gate on a JD (Req 6.4) before attempting the optimize loop.
        if (!hasJD(jd)) {
            setJdPrompt(JD_REQUIRED_MESSAGE);
            return;
        }
        setJdPrompt(null);
        if (!cvDocument) {
            setOptimizeRun({ kind: "error", message: "Import or load a CV before optimizing." });
            return;
        }
        if (!window.api?.optimize) {
            setOptimizeRun({ kind: "error", message: "Optimization is unavailable." });
            return;
        }

        setOptimizeRun({ kind: "running" });

        // Begin determinate-progress tracking + an elapsed-seconds timer for the
        // long, many-call local-LLM loop (Req 8.1, 8.4). Progress events arrive
        // over the main→renderer bridge; if none arrive (older buffered path) the
        // UI shows an indeterminate indicator while this state stays active.
        setOptimizeProgress(reduceOptimizeStart());
        setOptimizeElapsedSeconds(0);
        const startedAt = Date.now();
        stopOptimizeTimer();
        optimizeTimerRef.current = setInterval(() => {
            setOptimizeElapsedSeconds(Math.floor((Date.now() - startedAt) / 1000));
        }, 1000);

        let unsubscribeProgress: (() => void) | undefined;
        if (window.api.onOptimizeProgress) {
            unsubscribeProgress = window.api.onOptimizeProgress((payload) => {
                setOptimizeProgress((previous) => reduceOptimizeProgress(previous, payload));
            });
        }

        try {
            // Task 14.1 owns the full results presentation; here we simply pass the
            // comfort map through and store the result.
            const result = await window.api.optimize(cvDocument, readJD(jd), comfortMap);
            setOptimizeRun({ kind: "done", result });
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            setOptimizeRun({ kind: "error", message });
        } finally {
            // Clear the progress UI on success/error and tear down the timer +
            // progress subscription (same lifecycle as the extract progress).
            unsubscribeProgress?.();
            stopOptimizeTimer();
            setOptimizeProgress(INITIAL_OPTIMIZE_PROGRESS);
        }
    }, [jd, cvDocument, comfortMap, stopOptimizeTimer]);

    return useMemo(
        () => ({
            cvDocument,
            jd,
            ingestStatus,
            extractProgress,
            extractElapsedSeconds,
            jdPrompt,
            recommend,
            comfortMap,
            optimizeRun,
            tailor,
            optimizeProgress,
            optimizeElapsedSeconds,
            ingestFromPdf,
            ingestFromLibrary,
            setCvDocument,
            applyKeywords,
            setJD,
            requestOptimize,
            getRecommendations,
            setComfort,
            tailorBullets,
            applyTailored,
            dismissTailor,
            runOptimize,
        }),
        [
            cvDocument,
            jd,
            ingestStatus,
            extractProgress,
            extractElapsedSeconds,
            jdPrompt,
            recommend,
            comfortMap,
            optimizeRun,
            tailor,
            optimizeProgress,
            optimizeElapsedSeconds,
            ingestFromPdf,
            ingestFromLibrary,
            setCvDocument,
            applyKeywords,
            setJD,
            requestOptimize,
            getRecommendations,
            setComfort,
            tailorBullets,
            applyTailored,
            dismissTailor,
            runOptimize,
        ]
    );
}
