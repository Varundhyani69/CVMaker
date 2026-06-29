/**
 * Example tests for the fictional one-page mock CV seed.
 *
 * Feature: latex-cv-optimizer (enhancement).
 *
 * Verifies that {@link mockCVDocument}:
 *   1. validates against the runtime {@link CVDocumentSchema}, and
 *   2. renders (via {@link renderCVDocumentToLatex}) to LaTeX that contains the
 *      expected section headings and contains NO empty `itemize` environment
 *      (the renderer must never emit `\begin{itemize}...\end{itemize}` with no
 *      `\item` between them, which is invalid LaTeX).
 *
 * The one-page page-count check is performed separately with a real XeLaTeX
 * compile; this permanent test asserts only the pure, deterministic properties.
 */

import { describe, it, expect } from "vitest";
import { mockCVDocument } from "../../shared/cv-document";
import { CVDocumentSchema } from "../../shared/cvDocumentSchema";
import { renderCVDocumentToLatex } from "./template";

describe("Feature: latex-cv-optimizer — mockCVDocument seed", () => {
    it("validates against CVDocumentSchema", () => {
        const result = CVDocumentSchema.safeParse(mockCVDocument());
        expect(result.success).toBe(true);
    });

    it("uses a custom library name when provided", () => {
        expect(mockCVDocument("My Demo CV").meta.name).toBe("My Demo CV");
    });

    it("renders the expected section headings", () => {
        const latex = renderCVDocumentToLatex(mockCVDocument());
        for (const marker of [
            "% HEADER",
            "\\section{SKILLS}",
            "\\section{PROJECTS}",
            "\\section{EXPERIENCE}",
            "\\section{CERTIFICATIONS}",
            "\\section{ACHIEVEMENTS}",
            "\\section{EDUCATION}",
        ]) {
            expect(latex).toContain(marker);
        }
    });

    it("emits no empty itemize environment", () => {
        const latex = renderCVDocumentToLatex(mockCVDocument());
        // No `\begin{itemize}[...]` immediately followed (ignoring whitespace) by
        // `\end{itemize}` — i.e. every itemize has at least one item.
        expect(/\\begin\{itemize\}[^\n]*\n\s*\\end\{itemize\}/.test(latex)).toBe(false);
    });
});
