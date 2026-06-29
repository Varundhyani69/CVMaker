/**
 * Shared base64 → PDF object-URL helper for the live previews.
 *
 * Feature: latex-cv-optimizer. Requirements: 3.3, 8.5.
 *
 * Both the CV_Builder preview ({@link module:renderer/components/PreviewPane})
 * and the JD_Optimizer final-result preview
 * ({@link module:renderer/components/OptimizeResults}) display the PDF the
 * LaTeX_Renderer returns as base64 (`RenderResult.pdfBase64`) inside an
 * `<iframe>`. This decodes that payload into a `Blob` object URL the iframe can
 * load. Centralized here so both previews render through the SAME path.
 *
 * @module renderer/state/pdfPreview
 */

/**
 * Decode a base64-encoded PDF payload into an object URL suitable for an
 * `<iframe src>`. The caller OWNS the returned URL and must
 * `URL.revokeObjectURL(...)` it when it changes or unmounts to avoid leaking
 * the underlying `Blob`.
 *
 * @param base64 - The base64 PDF bytes (as produced by the LaTeX_Renderer).
 * @returns A `blob:` object URL pointing at an `application/pdf` blob.
 */
export function base64ToPdfUrl(base64: string): string {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: "application/pdf" });
    return URL.createObjectURL(blob);
}
