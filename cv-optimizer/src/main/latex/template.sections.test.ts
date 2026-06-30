/**
 * Example (by-example) tests for section-field rendering (Task 10.5).
 *
 * Feature: latex-cv-optimizer.
 * Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7.
 *
 * These are EXAMPLE tests (companion to the Property 7 ordering test in
 * `template.property.test.ts`, which this file deliberately does NOT duplicate).
 * For each template section, we build a CV_Document carrying representative,
 * realistic field values for exactly the fields the section editors (Task 10.4)
 * expose, render it through the parameterized template (`template.ts`), and
 * assert that those field values actually appear in the produced LaTeX, escaped
 * the way the renderer escapes them (`escapeLatex` for body text, `escapeLatexUrl`
 * for `\href` targets).
 *
 * THREE KNOWN MODEL/TEMPLATE GAPS (flagged by Task 10.4) are asserted against
 * the ACTUAL implemented behavior rather than the idealized requirement wording.
 * Each is documented inline at its test:
 *   (1) Projects (Req 4.3): the JSON Resume `Project` model carries a SINGLE
 *       `url`, so one link is emitted per project; the template auto-labels it
 *       "GitHub" for github.com hosts and "Live" otherwise. There is no separate
 *       GitHub-link + Live-link pair, so we verify the single-link auto-labeling.
 *   (2) Other Experiences (Req 4.6): `Work` has no dedicated skills field; the
 *       "skills line" is authored as a `Skills: …` highlight bullet, which is
 *       what the renderer emits. We assert it renders as a highlight bullet.
 *   (3) Education (Req 4.7): the JSON Resume `Education` model has NO location
 *       field and the renderer emits no institution location, so we do not assert
 *       a location; we verify institution, degree/area, score, and dates.
 *
 * This task does NOT modify the model or the template — it only documents and
 * tests what `template.ts` genuinely emits today.
 */

import { describe, it, expect } from "vitest";
import { renderCVDocumentToLatex } from "./template";
import { escapeLatex, escapeLatexUrl } from "../../shared/latex-escape";
import type { CVDocument, JSONResume, SectionKind } from "../../shared/cv-document";

/* ────────────────────────────────────────────────────────────────────────────
 * Helpers
 * ──────────────────────────────────────────────────────────────────────────── */

/**
 * Render a CV_Document containing a single visible section of `kind` (carrying
 * `resume`), returning the produced LaTeX. Mirrors how `renderCVDocumentToLatex`
 * dispatches per-kind, isolating the section under test.
 */
function renderSectionLatex(kind: SectionKind, resume: JSONResume, title?: string): string {
    const doc: CVDocument = {
        resume,
        sections: [{ id: kind, kind, order: 0, visible: true, ...(title ? { title } : {}) }],
        meta: { id: "doc", name: "Test", updatedAt: "2025-01-01T00:00:00.000Z" },
    };
    return renderCVDocumentToLatex(doc);
}

/** Reproduce the renderer's `\href{escapedTarget}{escapedLabel}` exactly. */
function href(target: string, label: string): string {
    return `\\href{${escapeLatexUrl(target)}}{${escapeLatex(label)}}`;
}

/* ────────────────────────────────────────────────────────────────────────────
 * Req 4.1 — Header: name, LinkedIn, Email, GitHub, Mobile
 * ──────────────────────────────────────────────────────────────────────────── */

describe("Feature: latex-cv-optimizer, Task 10.5 — Header section rendering (Req 4.1)", () => {
    const resume: JSONResume = {
        basics: {
            name: "Varun Dhyani",
            email: "varun@example.com",
            phone: "+91-7830635110",
            profiles: [
                { network: "LinkedIn", url: "https://www.linkedin.com/in/varun-dhyani/" },
                { network: "GitHub", url: "https://github.com/varun-dhyani" },
            ],
        },
    };
    const output = renderSectionLatex("header", resume);

    it("renders the name in the header title", () => {
        expect(output).toContain(
            `{\\Huge \\textbf{\\textcolor{sectioncolor}{${escapeLatex("Varun Dhyani")}}}}`
        );
    });

    it("renders the LinkedIn profile as a labelled link", () => {
        const url = "https://www.linkedin.com/in/varun-dhyani/";
        expect(output).toContain(`LinkedIn: ${href(url, url)}`);
    });

    it("renders the GitHub profile as a labelled link", () => {
        const url = "https://github.com/varun-dhyani";
        expect(output).toContain(`GitHub: ${href(url, url)}`);
    });

    it("renders the email as a mailto link", () => {
        expect(output).toContain(
            `Email: ${href("mailto:varun@example.com", "varun@example.com")}`
        );
    });

    it("renders the mobile number", () => {
        expect(output).toContain(
            `Mobile: \\textcolor{sectioncolor}{${escapeLatex("+91-7830635110")}}`
        );
    });
});

/* ────────────────────────────────────────────────────────────────────────────
 * Req 4.2 — Skills: the eight fixed categories
 * ──────────────────────────────────────────────────────────────────────────── */

describe("Feature: latex-cv-optimizer, Task 10.5 — Skills section rendering (Req 4.2)", () => {
    // One representative value list per fixed template category. "AI & LLMs"
    // intentionally contains an ampersand to confirm category labels are escaped.
    const categories: Array<{ name: string; keywords: string[] }> = [
        { name: "Languages", keywords: ["Python", "TypeScript", "C++"] },
        { name: "CS Fundamentals", keywords: ["Data Structures", "Algorithms", "OS"] },
        { name: "Frontend", keywords: ["React.js", "Tailwind"] },
        { name: "Backend", keywords: ["Node.js", "Spring Boot"] },
        { name: "Databases", keywords: ["PostgreSQL", "MongoDB"] },
        { name: "AI & LLMs", keywords: ["LangChain", "Ollama"] },
        { name: "Tools & Platforms", keywords: ["Docker", "Git"] },
        { name: "Concepts", keywords: ["REST", "CI/CD"] },
    ];
    const output = renderSectionLatex("skills", { skills: categories });

    it.each(categories)("renders the $name category row with its joined keywords", (category) => {
        const label = `\\textbf{\\textcolor[RGB]{46,48,146}{${escapeLatex(`${category.name}:`)}}}`;
        const values = escapeLatex(category.keywords.join(", "));
        expect(output).toContain(`${label} & ${values} \\\\`);
    });

    it("escapes the ampersand in the 'AI & LLMs' category label", () => {
        expect(output).toContain("AI \\& LLMs:");
    });
});

/* ────────────────────────────────────────────────────────────────────────────
 * Req 4.3 — Projects: title, links (GitHub + Live), date range, bullets, Tech line
 *
 * A project carries dedicated `githubUrl` and `liveUrl` fields so it can show
 * BOTH a repo and a live/demo link. The legacy single `url` is still honored as
 * a fallback (auto-labelled "GitHub" for github.com hosts, "Live" otherwise) for
 * older saved CVs. We verify both the dual-link path and the legacy fallback.
 * ──────────────────────────────────────────────────────────────────────────── */

describe("Feature: latex-cv-optimizer, Task 10.5 — Projects section rendering (Req 4.3)", () => {
    const resume: JSONResume = {
        projects: [
            {
                name: "RetailPOS",
                url: "https://github.com/varun/retailpos",
                startDate: "2025-06",
                endDate: "2025-08",
                highlights: ["Built a full-stack billing system", "Cut checkout time by 40%"],
                technologies: ["Java", "Spring Boot", "React.js"],
            },
            {
                name: "Portfolio Site",
                url: "https://varun.dev",
                highlights: ["Deployed a personal portfolio"],
                technologies: ["Astro", "Tailwind"],
            },
        ],
    };
    const output = renderSectionLatex("projects", resume);

    it("renders each project title", () => {
        expect(output).toContain(`\\item \\textbf{\\color{sectioncolor}${escapeLatex("RetailPOS")}}`);
        expect(output).toContain(
            `\\item \\textbf{\\color{sectioncolor}${escapeLatex("Portfolio Site")}}`
        );
    });

    it("auto-labels a github.com legacy url as 'GitHub'", () => {
        expect(output).toContain(href("https://github.com/varun/retailpos", "GitHub"));
    });

    it("auto-labels a non-github legacy url as 'Live'", () => {
        expect(output).toContain(href("https://varun.dev", "Live"));
    });

    it("renders BOTH a GitHub and a Live link when both fields are set", () => {
        const dual = renderSectionLatex("projects", {
            projects: [
                {
                    name: "ShopFlow",
                    githubUrl: "https://github.com/varun/shopflow",
                    liveUrl: "https://shopflow.live",
                    startDate: "2025-06",
                },
            ],
        });
        expect(dual).toContain(href("https://github.com/varun/shopflow", "GitHub"));
        expect(dual).toContain(href("https://shopflow.live", "Live"));
        // Both links are emitted on the title line, separated by " $|$ ".
        expect(dual).toContain(
            `${href("https://github.com/varun/shopflow", "GitHub")} $|$ ${href(
                "https://shopflow.live",
                "Live"
            )}`
        );
    });

    it("prefers the dedicated github/live fields over a legacy url", () => {
        const out = renderSectionLatex("projects", {
            projects: [
                { name: "X", url: "https://legacy.example.com", githubUrl: "https://github.com/x/x" },
            ],
        });
        expect(out).toContain(href("https://github.com/x/x", "GitHub"));
        expect(out).not.toContain("legacy.example.com");
    });

    it("renders the project description as a subtitle after the name", () => {
        const out = renderSectionLatex("projects", {
            projects: [
                {
                    name: "RetailPOS",
                    description: "Full-Stack Billing & Inventory Management System",
                    githubUrl: "https://github.com/varun/retailpos",
                    startDate: "2025-06",
                },
            ],
        });
        // Name (colored) then " $|$ " then the bold subtitle, before the links.
        expect(out).toContain(
            `\\item \\textbf{\\color{sectioncolor}RetailPOS} $|$ \\textbf{${escapeLatex(
                "Full-Stack Billing & Inventory Management System"
            )}}`
        );
    });

    it("renders the project date range", () => {
        // 2025-06 / 2025-08 → "Jun '25 -- Aug '25".
        expect(output).toContain(escapeLatex("Jun '25 -- Aug '25"));
    });

    it("renders each highlight bullet", () => {
        expect(output).toContain(`\\item ${escapeLatex("Built a full-stack billing system")}`);
        expect(output).toContain(`\\item ${escapeLatex("Cut checkout time by 40%")}`);
    });

    it("renders the Tech line from technologies", () => {
        expect(output).toContain(`\\item \\textbf{Tech}: ${escapeLatex("Java, Spring Boot, React.js")}`);
    });
});

/* ────────────────────────────────────────────────────────────────────────────
 * Req 4.4 — Certifications: name, issuer (linked), date
 * ──────────────────────────────────────────────────────────────────────────── */

describe("Feature: latex-cv-optimizer, Task 10.5 — Certifications section rendering (Req 4.4)", () => {
    const resume: JSONResume = {
        certificates: [
            {
                name: "AWS Certified Cloud Practitioner",
                issuer: "Amazon Web Services",
                url: "https://aws.example.com/verify/abc123",
                date: "2024-03",
            },
        ],
    };
    const output = renderSectionLatex("certifications", resume);

    it("renders the certificate name with the linked issuer", () => {
        expect(output).toContain(escapeLatex("AWS Certified Cloud Practitioner"));
        expect(output).toContain(
            href("https://aws.example.com/verify/abc123", "Amazon Web Services")
        );
    });

    it("renders the certificate date", () => {
        // 2024-03 → "Mar '24".
        expect(output).toContain(escapeLatex("Mar '24"));
    });
});

/* ────────────────────────────────────────────────────────────────────────────
 * Req 4.5 — Achievements: title and date
 * ──────────────────────────────────────────────────────────────────────────── */

describe("Feature: latex-cv-optimizer, Task 10.5 — Achievements section rendering (Req 4.5)", () => {
    const resume: JSONResume = {
        awards: [{ title: "Winner, National Hackathon 2024", date: "2024-05" }],
    };
    const output = renderSectionLatex("achievements", resume);

    it("renders the achievement title", () => {
        expect(output).toContain(`\\item ${escapeLatex("Winner, National Hackathon 2024")}`);
    });

    it("renders the achievement date", () => {
        // 2024-05 → "May '24".
        expect(output).toContain(escapeLatex("May '24"));
    });
});

/* ────────────────────────────────────────────────────────────────────────────
 * Req 4.6 — Other Experiences: role, organization, link, date, bullets, skills line
 *
 * GAP (2): `Work` has no dedicated skills field; the "skills line" is authored
 * as a `Skills: …` highlight bullet, which is exactly what the renderer emits.
 * We assert it renders as a highlight bullet, not as a distinct skills field.
 * ──────────────────────────────────────────────────────────────────────────── */

describe("Feature: latex-cv-optimizer, Task 10.5 — Other Experiences section rendering (Req 4.6)", () => {
    const resume: JSONResume = {
        work: [
            {
                position: "Freelance Video Editor",
                name: "Fiverr (Level 2 Seller)",
                url: "https://www.fiverr.com/varun",
                startDate: "2023-01",
                endDate: "2023-12",
                highlights: [
                    "Edited 50+ promotional videos for global clients",
                    "Skills: Adobe After Effects, Premiere Pro, DaVinci Resolve",
                ],
            },
        ],
    };
    const output = renderSectionLatex("other", resume);

    it("renders the role as the bold heading", () => {
        expect(output).toContain(
            `\\item \\textbf{\\color{sectioncolor}${escapeLatex("Freelance Video Editor")}}`
        );
    });

    it("renders the organization as a link", () => {
        expect(output).toContain(href("https://www.fiverr.com/varun", "Fiverr (Level 2 Seller)"));
    });

    it("renders the experience date range", () => {
        // 2023-01 / 2023-12 → "Jan '23 -- Dec '23".
        expect(output).toContain(escapeLatex("Jan '23 -- Dec '23"));
    });

    it("renders an ordinary highlight bullet", () => {
        expect(output).toContain(
            `\\item ${escapeLatex("Edited 50+ promotional videos for global clients")}`
        );
    });

    it("renders the skills line as a 'Skills: …' highlight bullet (skills-line gap)", () => {
        expect(output).toContain(
            `\\item ${escapeLatex("Skills: Adobe After Effects, Premiere Pro, DaVinci Resolve")}`
        );
    });
});

/* ────────────────────────────────────────────────────────────────────────────
 * Req 4.7 — Education: institution, degree/area, score, dates
 *
 * GAP (3): the JSON Resume `Education` model has NO location field and the
 * renderer emits no institution location, so location is intentionally NOT
 * asserted here. We verify the fields the template genuinely renders.
 * ──────────────────────────────────────────────────────────────────────────── */

describe("Feature: latex-cv-optimizer, Task 10.5 — Education section rendering (Req 4.7)", () => {
    const resume: JSONResume = {
        education: [
            {
                institution: "Lovely Professional University",
                studyType: "Bachelor of Technology",
                area: "Computer Science & Engineering",
                score: "CGPA: 7.7",
                startDate: "2023-08",
                endDate: "2027-05",
            },
        ],
    };
    const output = renderSectionLatex("education", resume);

    it("renders the institution as the bold heading", () => {
        expect(output).toContain(
            `\\item \\textbf{\\color{sectioncolor}${escapeLatex("Lovely Professional University")}}`
        );
    });

    it("renders the degree and area on the detail line", () => {
        const detail = `${escapeLatex("Bachelor of Technology")} -- ${escapeLatex(
            "Computer Science & Engineering"
        )}`;
        expect(output).toContain(detail);
    });

    it("renders the score in bold", () => {
        expect(output).toContain(`\\textbf{${escapeLatex("CGPA: 7.7")}}`);
    });

    it("renders the education date range", () => {
        // 2023-08 / 2027-05 → "Aug '23 -- May '27".
        expect(output).toContain(escapeLatex("Aug '23 -- May '27"));
    });

    it("does not assert a location field (no model/template support — documented gap)", () => {
        // Sanity guard: the Education model carries no location, so editors expose
        // none and the renderer emits none. This test documents that gap.
        expect(output).not.toContain("\\textit{location}");
    });
});
