/**
 * Integration test for the XeLaTeX compile + error paths (Task 7.6).
 *
 * Feature: latex-cv-optimizer.
 * Validates Requirements:
 *   1.3 — invoke the locally installed XeLaTeX engine to render the CV_Template.
 *   1.6 — IF the XeLaTeX engine is not available, surface an error identifying
 *         the missing engine and DO NOT attempt to compile.
 *   3.5 — IF the compile fails, surface the captured compilation log.
 *
 * Unlike the unit/property suites (which never shell out), this suite exercises
 * the REAL system `xelatex`:
 *   • Happy path  — render a representative CV_Document through the parameterized
 *     base template and compile it to a genuine `%PDF` byte stream (Req 1.3).
 *     This test SKIPS gracefully when no xelatex is on the system so the suite
 *     stays green on machines without TeX; on a TeX-equipped machine it actually
 *     produces a PDF.
 *   • Missing-engine path — point the compiler at a bogus binary and assert it
 *     rejects with {@link MissingXeLaTeXError} and produces NO PDF (Req 1.6).
 *   • Compile-error path — feed deliberately broken `.tex` and assert it rejects
 *     with {@link CompileError} carrying a non-empty captured log (Req 3.5).
 *
 * The happy-path compile is given a generous per-test timeout because a cold
 * MiKTeX/TeX Live may auto-install packages (fontspec, fontawesome5, …) on the
 * first run, which can take a while.
 *
 * @module main/latex/compile.integration.test
 */

import { beforeAll, describe, expect, it } from "vitest";
import {
    CompileError,
    MissingXeLaTeXError,
    compileLatexToPdf,
    detectXeLaTeX,
    isXeLaTeXAvailable,
    renderCVDocumentToPdf,
} from "./compile";
import { renderCVDocumentToLatex } from "./template";
import type { CVDocument } from "../../shared/cv-document";

/** Generous timeout: a cold TeX install may fetch packages on first compile. */
const COMPILE_TIMEOUT_MS = 180_000;

/** A binary name that cannot resolve on PATH, to drive the missing-engine path. */
const BOGUS_ENGINE = "xelatex-does-not-exist-cvopt-7p6";

/** Whether a real XeLaTeX engine is available on this machine (set in beforeAll). */
let xelatexAvailable = false;

/**
 * A representative CV_Document exercising every built-in section (header,
 * skills, projects, certifications, achievements, other, education) plus LaTeX
 * special characters that MUST be escaped by the renderer to compile cleanly:
 * `%` (percent), `&` (ampersand), and `_` (underscore). This mirrors the shape
 * of `templates/base_cv_template.tex` while staying small enough to compile fast.
 */
function buildSampleCVDocument(): CVDocument {
    return {
        resume: {
            basics: {
                name: "Ada Lovelace",
                email: "ada_lovelace@example.com",
                phone: "+1-555-0100",
                url: "https://ada.example.com",
                profiles: [
                    {
                        network: "GitHub",
                        username: "ada",
                        url: "https://github.com/ada_lovelace",
                    },
                    {
                        network: "LinkedIn",
                        username: "ada",
                        url: "https://www.linkedin.com/in/ada/",
                    },
                ],
            },
            skills: [
                { name: "Languages", keywords: ["C#", "C++", "Python"] },
                {
                    name: "AI & LLMs",
                    keywords: ["Prompt Engineering", "R&D workflows"],
                },
                { name: "Concepts", keywords: ["REST_API design", "100% test coverage"] },
            ],
            projects: [
                {
                    name: "RetailPOS — Billing & Inventory",
                    url: "https://github.com/ada_lovelace/retail_pos",
                    startDate: "2025-06",
                    endDate: "2025-09",
                    highlights: [
                        "Cut manual effort by 55% via automated invoicing.",
                        "Designed 8+ schemas with JPA/Hibernate & UUID keys.",
                    ],
                    technologies: ["Java", "Spring Boot", "MySQL", "AWS (EC2 & S3)"],
                },
                {
                    name: "Scripify",
                    url: "https://www.scripify.example.com/",
                    startDate: "2025-09",
                    highlights: ["Integrated AI across 5+ content workflows."],
                    technologies: ["React.js", "Node.js"],
                },
            ],
            certificates: [
                {
                    name: "Machine Learning & Deep Learning",
                    issuer: "NPTEL",
                    url: "https://example.com/cert?id=abc_123",
                    date: "2025-11",
                },
                { name: "Data Science Professional", issuer: "IBM", date: "2025-08" },
            ],
            awards: [
                {
                    title: "Solved 250+ problems with a 75% acceptance rate",
                    date: "2026-06",
                },
            ],
            work: [
                {
                    name: "Fiverr",
                    position: "Freelance Video Editor",
                    url: "https://www.fiverr.com/ada",
                    startDate: "2023-01",
                    highlights: [
                        "Delivered content for 50+ clients with a 4.9/5 rating.",
                        "Owned timelines, revisions & quality end-to-end.",
                    ],
                },
            ],
            education: [
                {
                    institution: "Analytical Engine University",
                    studyType: "Bachelor of Technology",
                    area: "Computer Science & Engineering",
                    score: "CGPA: 7.7",
                    startDate: "2023-08",
                },
            ],
        },
        sections: [
            { id: "header", kind: "header", order: 0, visible: true },
            { id: "skills", kind: "skills", order: 1, visible: true },
            { id: "projects", kind: "projects", order: 2, visible: true },
            { id: "certifications", kind: "certifications", order: 3, visible: true },
            { id: "achievements", kind: "achievements", order: 4, visible: true },
            { id: "other-exp", kind: "other", order: 5, visible: true },
            { id: "education", kind: "education", order: 6, visible: true },
        ],
        meta: {
            id: "integration-7p6",
            name: "Integration sample CV",
            updatedAt: "2025-01-01T00:00:00.000Z",
        },
    };
}

describe("Feature: latex-cv-optimizer, LaTeX_Renderer — XeLaTeX compile and error paths (Req 1.3, 1.6, 3.5)", () => {
    beforeAll(async () => {
        xelatexAvailable = await isXeLaTeXAvailable();
    });

    it(
        "Req 1.3/3.5 — compiles a representative CV_Document to a non-empty %PDF (skips if xelatex unavailable)",
        async (ctx) => {
            if (!xelatexAvailable) {
                ctx.skip();
                return;
            }

            const doc = buildSampleCVDocument();

            // Sanity: the rendered source must escape the special characters so
            // the compile cannot break on raw % / & / _.
            const tex = renderCVDocumentToLatex(doc);
            expect(tex).toContain("\\begin{document}");
            expect(tex).toContain("\\end{document}");

            const result = await renderCVDocumentToPdf(doc, {
                timeoutMs: COMPILE_TIMEOUT_MS,
            });

            // A genuine PDF: non-empty bytes beginning with the %PDF magic.
            expect(result.pdfBytes.length).toBeGreaterThan(0);
            expect(result.pdfBytes.subarray(0, 4).toString("latin1")).toBe("%PDF");
            expect(result.log.length).toBeGreaterThan(0);

            // Surface the produced size for the task report.
            // eslint-disable-next-line no-console
            console.log(
                `[7.6] Produced PDF: ${result.pdfBytes.length} bytes (exit code ${result.exitCode}).`
            );
        },
        COMPILE_TIMEOUT_MS
    );

    it("Req 1.6 — detectXeLaTeX rejects with MissingXeLaTeXError for a bogus engine", async () => {
        await expect(
            detectXeLaTeX({ xelatexPath: BOGUS_ENGINE, timeoutMs: 15_000 })
        ).rejects.toBeInstanceOf(MissingXeLaTeXError);

        // The error must name the engine it looked for.
        try {
            await detectXeLaTeX({ xelatexPath: BOGUS_ENGINE, timeoutMs: 15_000 });
            throw new Error("expected detectXeLaTeX to reject");
        } catch (err) {
            expect(err).toBeInstanceOf(MissingXeLaTeXError);
            expect((err as MissingXeLaTeXError).engine).toBe(BOGUS_ENGINE);
            expect((err as MissingXeLaTeXError).message).toContain(BOGUS_ENGINE);
        }
    });

    it("Req 1.6 — compileLatexToPdf with a missing engine rejects with MissingXeLaTeXError and produces no PDF", async () => {
        const minimalTex = "\\documentclass{article}\\begin{document}hi\\end{document}";

        await expect(
            compileLatexToPdf(minimalTex, {
                xelatexPath: BOGUS_ENGINE,
                timeoutMs: 15_000,
            })
        ).rejects.toBeInstanceOf(MissingXeLaTeXError);

        // No compile/PDF is produced: the engine-availability probe runs before
        // any filesystem work, so the rejection is NEVER a CompileError.
        try {
            await compileLatexToPdf(minimalTex, {
                xelatexPath: BOGUS_ENGINE,
                timeoutMs: 15_000,
            });
            throw new Error("expected compileLatexToPdf to reject");
        } catch (err) {
            expect(err).toBeInstanceOf(MissingXeLaTeXError);
            expect(err).not.toBeInstanceOf(CompileError);
            expect((err as MissingXeLaTeXError).engine).toBe(BOGUS_ENGINE);
        }
    });

    it(
        "Req 3.5 — broken .tex rejects with CompileError carrying a non-empty captured log (skips if xelatex unavailable)",
        async (ctx) => {
            if (!xelatexAvailable) {
                ctx.skip();
                return;
            }

            // An undefined control sequence triggers a genuine XeLaTeX failure;
            // with -halt-on-error and no usable PDF, this is a CompileError.
            const brokenTex = [
                "\\documentclass{article}",
                "\\begin{document}",
                "\\thisControlSequenceIsUndefined",
                "\\end{document}",
            ].join("\n");

            try {
                await compileLatexToPdf(brokenTex, {
                    skipDetect: true,
                    timeoutMs: COMPILE_TIMEOUT_MS,
                });
                throw new Error("expected compileLatexToPdf to reject with CompileError");
            } catch (err) {
                expect(err).toBeInstanceOf(CompileError);
                const compileErr = err as CompileError;
                expect(compileErr.log.length).toBeGreaterThan(0);
                // The captured log should reference the undefined control sequence.
                expect(compileErr.log).toMatch(/undefined control sequence|thisControlSequenceIsUndefined/i);
            }
        },
        COMPILE_TIMEOUT_MS
    );
});
