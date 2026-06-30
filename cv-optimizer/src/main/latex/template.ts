/**
 * Parameterized LaTeX template renderer for the LaTeX_Renderer (Task 7.3).
 *
 * Feature: latex-cv-optimizer.
 * Requirements: 3.3 (render the CV_Document through the CV_Template),
 *               5.4 (render sections in the CV_Document's section order).
 * Design: "LaTeX templating and escaping" — `base_cv_template.tex` is converted
 *         into a parameterized template by replacing the hard-coded content
 *         blocks (header fields, skills rows, project/certification/achievement/
 *         experience/education items) with code that GENERATES those blocks from
 *         a {@link CVDocument}, while preserving every preamble line, macro,
 *         color, spacing, and `fontspec`/Arial setup VERBATIM.
 *
 * Rendering is STRUCTURE-DRIVEN by the `sections` array: visible sections are
 * emitted in ascending `order`, so the model's section order equals the output
 * order (Property 7 / Req 5.4). The `header` section emits the header block (no
 * `\section{...}` title); every other built-in kind emits its titled `\section`
 * block; `custom` sections emit `\section{title}` rendering their `items`.
 *
 * All user-supplied text is escaped with {@link escapeLatex} and every `\href`
 * target with {@link escapeLatexUrl} before insertion (Req 3.3/3.4) so content
 * like `C# & .NET (50%)`, `R&D`, `a_b`, or `100%` cannot break the XeLaTeX
 * compile or silently change the output.
 *
 * The exported {@link renderCVDocumentToLatex} is a PURE function: its output
 * depends only on its input and it performs no I/O. Actual XeLaTeX compilation
 * is Task 7.5.
 *
 * @module main/latex/template
 */

import type {
    Award,
    Basics,
    Certificate,
    CVDocument,
    CVSection,
    Education,
    JSONResume,
    Profile,
    Project,
    SectionEntry,
    Skill,
    Work,
} from "../../shared/cv-document";
import { resolveSectionTitle } from "../../shared/cv-document";
import { escapeLatex, escapeLatexUrl } from "../../shared/latex-escape";

/* ────────────────────────────────────────────────────────────────────────────
 * Preamble — copied VERBATIM from cv-optimizer/templates/base_cv_template.tex.
 * Every line (documentclass, fontspec/Arial, geometry, hyperref, xcolor
 * sectioncolor RGB 72,58,146, enumitem, titlesec, array, tabularx,
 * fontawesome5, titleformat/titlespacing, spacing macros) is preserved exactly
 * so the rendered Arial output matches the university format. DO NOT EDIT.
 * ──────────────────────────────────────────────────────────────────────────── */

/** The verbatim template preamble up to and including `\begin{document}`. */
export const LATEX_PREAMBLE: string = [
    "\\documentclass[a4paper,9.5pt]{article}",
    "\\usepackage{fontspec}",
    "\\setmainfont{Arial}",
    "\\usepackage[top=0.3in, bottom=0.15in, left=0.3in, right=0.3in]{geometry}",
    "\\usepackage{hyperref}",
    "\\usepackage{xcolor}",
    "\\usepackage{enumitem}",
    "\\usepackage{titlesec}",
    "\\usepackage{array}",
    "\\usepackage{tabularx}",
    "\\usepackage{fontawesome5}",
    "\\definecolor{sectioncolor}{RGB}{72, 58, 146}",
    "\\hypersetup{colorlinks=true, urlcolor=sectioncolor, linkcolor=sectioncolor}",
    "\\setlength{\\parindent}{0pt}",
    "\\titleformat{\\section}{\\color{sectioncolor}\\large\\bfseries}{}{0em}{}[\\color{black}\\titlerule]",
    "\\titlespacing{\\section}{0pt}{4pt}{2pt}",
    "\\pagestyle{empty}",
    "\\begin{document}",
].join("\n");

/** Closing line of the document, copied verbatim. */
export const LATEX_POSTAMBLE = "\\end{document}";

/* ────────────────────────────────────────────────────────────────────────────
 * Small pure formatting helpers
 * ──────────────────────────────────────────────────────────────────────────── */

const MONTHS = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
] as const;

/** True when a value is a non-empty (after trim) string. */
function hasText(value: string | null | undefined): value is string {
    return typeof value === "string" && value.trim().length > 0;
}

/**
 * Format a single date for display. ISO `YYYY-MM` / `YYYY-MM-DD` becomes the
 * template's `Mon 'YY` form (e.g. `2025-06` → `Jun '25`); any other non-empty
 * string is returned unchanged (it is escaped by the caller). Empty/missing
 * input yields `""`.
 */
function formatDate(raw: string | null | undefined): string {
    if (!hasText(raw)) {
        return "";
    }
    const s = raw.trim();
    const m = /^(\d{4})-(\d{2})(?:-\d{2})?$/.exec(s);
    if (m) {
        const month = parseInt(m[2], 10);
        if (month >= 1 && month <= 12) {
            return `${MONTHS[month - 1]} '${m[1].slice(2)}`;
        }
    }
    return s;
}

/**
 * Build a `START -- END` date range. A present start with a missing end yields
 * `START -- Present`. Returns `""` when neither date is present. The `--`
 * separator survives {@link escapeLatex}, so callers escape the whole result.
 */
function formatDateRange(start: string | null | undefined, end: string | null | undefined): string {
    const s = formatDate(start);
    const e = hasText(end) ? formatDate(end) : hasText(start) ? "Present" : "";
    if (s && e) {
        return `${s} -- ${e}`;
    }
    return s || e;
}

/** `\href{escapedTarget}{escapedLabel}` with URL-safe target escaping. */
function href(target: string, label: string): string {
    return `\\href{${escapeLatexUrl(target)}}{${escapeLatex(label)}}`;
}

/** A `\hfill DATES` suffix (escaped), or `""` when there are no dates. */
function hfillDates(range: string): string {
    return range ? `\\hfill ${escapeLatex(range)}` : "";
}

/** Comment banner matching the template's section separators. */
function banner(title: string): string {
    return ["%-----------------------------", `% ${title}`, "%-----------------------------"].join(
        "\n"
    );
}

/* ────────────────────────────────────────────────────────────────────────────
 * Section block generators
 * ──────────────────────────────────────────────────────────────────────────── */

/** Options for the outer `itemize` environment (matches the template variants). */
function openItemize(itemsep: string): string {
    return `\\begin{itemize}[leftmargin=1em, itemsep=${itemsep}, topsep=1pt, parsep=0pt, label=\\textbullet]`;
}

const CLOSE_ITEMIZE = "\\end{itemize}";

/**
 * HEADER block (no `\section` title): name row plus paired contact rows in the
 * template's `tabular*` (profiles on the left, Email/Mobile on the right).
 */
function renderHeader(basics: Basics | null | undefined): string {
    const name = basics?.name ?? "";
    const left: string[] = [];
    for (const profile of basics?.profiles ?? []) {
        const p = profile as Profile;
        if (!hasText(p?.url)) {
            continue;
        }
        const label = hasText(p.network) ? p.network : "Link";
        left.push(`${escapeLatex(label)}: ${href(p.url, p.url)}`);
    }
    if (hasText(basics?.url)) {
        left.push(`Website: ${href(basics.url, basics.url)}`);
    }

    const right: string[] = [];
    if (hasText(basics?.email)) {
        right.push(`Email: ${href(`mailto:${basics.email}`, basics.email)}`);
    }
    if (hasText(basics?.phone)) {
        right.push(`Mobile: \\textcolor{sectioncolor}{${escapeLatex(basics.phone)}}`);
    }

    const lines: string[] = [
        banner("HEADER"),
        "\\noindent",
        "\\begin{tabular*}{\\textwidth}{@{}l@{\\extracolsep{\\fill}}r@{}}",
        `{\\Huge \\textbf{\\textcolor{sectioncolor}{${escapeLatex(name)}}}} & \\\\[6pt]`,
    ];
    const rowCount = Math.max(left.length, right.length);
    for (let i = 0; i < rowCount; i += 1) {
        lines.push(`${left[i] ?? ""} & ${right[i] ?? ""} \\\\`);
    }
    lines.push("\\end{tabular*}", "\\vspace{4pt}");
    return lines.join("\n");
}

/** SKILLS block: one `tabular` row per skill category (Req 4.2). */
function renderSkills(
    skills: readonly Skill[] | null | undefined,
    title = "SKILLS"
): string {
    // Only categories with a label produce a row; an empty tabular is invalid
    // LaTeX, so when there are no rows we emit just the section heading.
    const rows = (skills ?? []).filter((s) => hasText(s?.name));
    if (rows.length === 0) {
        return [banner(title), `\\section{${escapeLatex(title)}}`].join("\n");
    }
    const lines: string[] = [banner(title), `\\section{${escapeLatex(title)}}`, "\\begin{tabular}{p{3.8cm} p{14cm}}"];
    for (const skill of rows) {
        const values = (skill.keywords ?? []).filter(hasText).join(", ");
        lines.push(
            `\\textbf{\\textcolor[RGB]{46,48,146}{${escapeLatex(skill.name ?? "")}:}} & ${escapeLatex(values)} \\\\`
        );
    }
    lines.push("\\end{tabular}");
    return lines.join("\n");
}

/**
 * PROJECTS block. Each project renders a bold title, an optional link
 * (labelled `GitHub` for github.com targets, otherwise `Live`), a right-aligned
 * date range, a nested bullet list of highlights, and a `\textbf{Tech}:` line.
 *
 * NOTE: the JSON Resume `Project` model carries a single `url`, so one link is
 * emitted per project; its label is derived from the URL host.
 */
function renderProjects(
    projects: readonly Project[] | null | undefined,
    title = "PROJECTS"
): string {
    const list = projects ?? [];
    // An empty itemize is invalid LaTeX; emit only the heading when there are
    // no projects yet (e.g. a freshly created, unfilled CV).
    if (list.length === 0) {
        return [banner(title), `\\section{${escapeLatex(title)}}`].join("\n");
    }
    const lines: string[] = [banner(title), `\\section{${escapeLatex(title)}}`, openItemize("1pt")];
    list.forEach((project, index) => {
        const title = project?.name ?? "";
        lines.push(`%--- ${title || `Project ${index + 1}`} ---`);
        const range = formatDateRange(project?.startDate, project?.endDate);
        let titleTex = `\\item \\textbf{\\color{sectioncolor}${escapeLatex(title)}}`;
        // Render the project's descriptive subtitle (e.g. "Full-Stack Billing
        // System") after the name, matching the "Name | Subtitle | GitHub | Live"
        // layout of the source template. Stored as `description` by extraction.
        if (hasText(project?.description)) {
            titleTex += ` $|$ \\textbf{${escapeLatex(project.description)}}`;
        }

        // Collect the project's links as (label, url) pairs. The dedicated
        // githubUrl/liveUrl fields take precedence; the legacy single `url` is a
        // fallback (labelled by host) so older saved CVs still render. Each link
        // is appended after the title separated by " $|$ ", matching the
        // template's "Title | GitHub | Live" layout.
        const projectLinks: Array<{ label: string; url: string }> = [];
        if (hasText(project?.githubUrl)) {
            projectLinks.push({ label: "GitHub", url: project.githubUrl });
        }
        if (hasText(project?.liveUrl)) {
            projectLinks.push({ label: "Live", url: project.liveUrl });
        }
        if (projectLinks.length === 0 && hasText(project?.url)) {
            projectLinks.push({
                label: /github\.com/i.test(project.url) ? "GitHub" : "Live",
                url: project.url,
            });
        }

        if (projectLinks.length > 0) {
            const linksTex = projectLinks
                .map((link) => href(link.url, link.label))
                .join(" $|$ ");
            lines.push(`${titleTex} $|$ ${linksTex}${hfillDates(range)}`);
        } else {
            lines.push(`${titleTex}${hfillDates(range)}`);
        }

        const highlights = (project?.highlights ?? []).filter(hasText);
        const techs = (project?.technologies ?? []).filter(hasText);
        if (highlights.length > 0 || techs.length > 0) {
            lines.push(
                "\\begin{itemize}[leftmargin=2em, itemsep=0pt, topsep=0pt, parsep=0pt, label=\\textbullet]"
            );
            for (const h of highlights) {
                lines.push(`\\item ${escapeLatex(h)}`);
            }
            if (techs.length > 0) {
                lines.push(`\\item \\textbf{Tech}: ${escapeLatex(techs.join(", "))}`);
            }
            lines.push(CLOSE_ITEMIZE);
        }
        if (index < list.length - 1) {
            lines.push("\\vspace{1pt}");
        }
    });
    lines.push(CLOSE_ITEMIZE);
    return lines.join("\n");
}

/** CERTIFICATIONS block: `name -- \href{url}{issuer} \hfill date`. */
function renderCertifications(
    certs: readonly Certificate[] | null | undefined,
    title = "CERTIFICATIONS"
): string {
    const list = certs ?? [];
    if (list.length === 0) {
        return [banner(title), `\\section{${escapeLatex(title)}}`].join("\n");
    }
    const lines: string[] = [banner(title), `\\section{${escapeLatex(title)}}`, openItemize("1pt")];
    for (const cert of list) {
        const name = escapeLatex(cert?.name ?? "");
        let issuerPart = "";
        if (hasText(cert?.url) && hasText(cert?.issuer)) {
            issuerPart = ` -- ${href(cert.url, cert.issuer)}`;
        } else if (hasText(cert?.issuer)) {
            issuerPart = ` -- ${escapeLatex(cert.issuer)}`;
        } else if (hasText(cert?.url)) {
            issuerPart = ` -- ${href(cert.url, cert.url)}`;
        }
        const date = hfillDates(formatDate(cert?.date) ? formatDate(cert?.date) : "");
        lines.push(`\\item ${name}${issuerPart} ${date}`.trimEnd());
    }
    lines.push(CLOSE_ITEMIZE);
    return lines.join("\n");
}

/** ACHIEVEMENTS block: `title \hfill date` (title falls back to summary). */
function renderAchievements(
    awards: readonly Award[] | null | undefined,
    title = "ACHIEVEMENTS"
): string {
    const list = awards ?? [];
    if (list.length === 0) {
        return [banner(title), `\\section{${escapeLatex(title)}}`].join("\n");
    }
    const lines: string[] = [banner(title), `\\section{${escapeLatex(title)}}`, openItemize("1pt")];
    for (const award of list) {
        const text = hasText(award?.title) ? award.title : award?.summary ?? "";
        const date = hfillDates(formatDate(award?.date));
        lines.push(`\\item ${escapeLatex(text)} ${date}`.trimEnd());
    }
    lines.push(CLOSE_ITEMIZE);
    return lines.join("\n");
}

/**
 * Shared renderer for a work-derived section (bold role, optional linked
 * organization, right-aligned dates, nested highlight bullets). Used by both the
 * OTHER EXPERIENCES (`other`) and EXPERIENCE (`experience`) sections, which share
 * the template's layout and differ only in the `\section{...}` title.
 */
function renderWorkSection(
    work: readonly Work[] | null | undefined,
    title: string
): string {
    const list = work ?? [];
    if (list.length === 0) {
        return [banner(title), `\\section{${escapeLatex(title)}}`].join("\n");
    }
    const lines: string[] = [banner(title), `\\section{${escapeLatex(title)}}`, openItemize("2pt")];
    for (const entry of list) {
        const role = hasText(entry?.position) ? entry.position : entry?.name ?? "";
        const org = hasText(entry?.position) ? entry?.name : undefined; // name already used as role otherwise
        const range = formatDateRange(entry?.startDate, entry?.endDate);
        let head = `\\item \\textbf{\\color{sectioncolor}${escapeLatex(role)}}`;
        if (hasText(org)) {
            head += hasText(entry?.url) ? ` -- ${href(entry.url, org)}` : ` -- ${escapeLatex(org)}`;
        }
        head += hfillDates(range);
        lines.push(head);

        const highlights = (entry?.highlights ?? []).filter(hasText);
        if (highlights.length > 0) {
            lines.push(
                "\\begin{itemize}[leftmargin=2em, itemsep=0pt, topsep=1pt, parsep=0pt, label=\\textbullet]"
            );
            for (const h of highlights) {
                lines.push(`\\item ${escapeLatex(h)}`);
            }
            lines.push(CLOSE_ITEMIZE);
        }
    }
    lines.push(CLOSE_ITEMIZE);
    return lines.join("\n");
}

/**
 * OTHER EXPERIENCES block from `work` entries: bold role, optional linked
 * organization, right-aligned dates, and a nested bullet list of highlights.
 */
function renderOtherExperiences(
    work: readonly Work[] | null | undefined,
    title = "OTHER EXPERIENCES"
): string {
    return renderWorkSection(work, title);
}

/**
 * EXPERIENCE block from `work` entries — same layout as OTHER EXPERIENCES but
 * titled `\section{EXPERIENCE}` (the built-in `experience` kind).
 */
function renderExperience(
    work: readonly Work[] | null | undefined,
    title = "EXPERIENCE"
): string {
    return renderWorkSection(work, title);
}

/**
 * EDUCATION block: bold institution, then a detail line `studyType -- area;
 * \textbf{score}` with the date range right-aligned.
 *
 * NOTE: the JSON Resume `Education` model has no location field, so the
 * institution line carries no right-aligned location; the dates are placed on
 * the detail line instead.
 */
function renderEducation(
    education: readonly Education[] | null | undefined,
    title = "EDUCATION"
): string {
    const list = education ?? [];
    if (list.length === 0) {
        return [banner(title), `\\section{${escapeLatex(title)}}`].join("\n");
    }
    const lines: string[] = [banner(title), `\\section{${escapeLatex(title)}}`, openItemize("2pt")];
    for (const edu of list) {
        const institution = escapeLatex(edu?.institution ?? "");
        lines.push(`\\item \\textbf{\\color{sectioncolor}${institution}} \\\\`);

        const degreeParts: string[] = [];
        if (hasText(edu?.studyType)) {
            degreeParts.push(escapeLatex(edu.studyType));
        }
        if (hasText(edu?.area)) {
            degreeParts.push(escapeLatex(edu.area));
        }
        let detail = degreeParts.join(" -- ");
        if (hasText(edu?.score)) {
            detail += `${detail ? "; " : ""}\\textbf{${escapeLatex(edu.score)}}`;
        }
        detail += hfillDates(formatDateRange(edu?.startDate, edu?.endDate));
        lines.push(detail);
    }
    lines.push(CLOSE_ITEMIZE);
    return lines.join("\n");
}

/** CUSTOM block: `\section{title}` rendering structured or plain `items`. */
function renderCustom(section: CVSection): string {
    const title = section.title ?? "";
    const lines: string[] = [banner(title.toUpperCase() || "SECTION"), `\\section{${escapeLatex(title)}}`];
    const items = section.items ?? [];
    if (items.length > 0) {
        lines.push(openItemize("2pt"));
        for (const item of items) {
            if (isSectionEntry(item)) {
                renderSectionEntry(item, lines);
            } else {
                lines.push(`\\item ${escapeLatex(stringifyItem(item))}`);
            }
        }
        lines.push(CLOSE_ITEMIZE);
    }
    return lines.join("\n");
}

/** True when a custom item is a structured {@link SectionEntry} object. */
function isSectionEntry(item: unknown): item is SectionEntry {
    return typeof item === "object" && item !== null;
}

/**
 * Append the LaTeX for one structured {@link SectionEntry} to `lines`, mirroring
 * the project/experience layout: a bold heading line (with optional link and
 * right-aligned date), a nested itemize of bullets, and an optional Tech line.
 * A bullets-only / heading-only entry still renders without an empty itemize.
 */
function renderSectionEntry(entry: SectionEntry, lines: string[]): void {
    const heading = hasText(entry.heading) ? entry.heading : "";
    const range = hasText(entry.date) ? entry.date : "";
    let head = `\\item \\textbf{\\color{sectioncolor}{${escapeLatex(heading)}}}`;
    if (hasText(entry.subheading)) {
        head += ` -- ${escapeLatex(entry.subheading)}`;
    }
    if (entry.link && hasText(entry.link.url)) {
        head += ` $|$ ${href(entry.link.url, hasText(entry.link.label) ? entry.link.label : entry.link.url)}`;
    }
    head += hfillDates(range);
    lines.push(head);

    const bullets = (entry.bullets ?? []).filter(hasText);
    const hasTech = hasText(entry.tech);
    if (bullets.length > 0 || hasTech) {
        lines.push(
            "\\begin{itemize}[leftmargin=2em, itemsep=0pt, topsep=0pt, parsep=0pt, label=\\textbullet]"
        );
        for (const b of bullets) {
            lines.push(`\\item ${escapeLatex(b)}`);
        }
        if (hasTech) {
            lines.push(`\\item \\textbf{Tech}: ${escapeLatex(entry.tech ?? "")}`);
        }
        lines.push(CLOSE_ITEMIZE);
    }
}

/** Best-effort text extraction for a free-form custom item. */
function stringifyItem(item: unknown): string {
    if (typeof item === "string") {
        return item;
    }
    if (item && typeof item === "object") {
        const record = item as Record<string, unknown>;
        for (const key of ["text", "title", "name", "value"]) {
            if (typeof record[key] === "string") {
                return record[key] as string;
            }
        }
    }
    return String(item ?? "");
}

/* ────────────────────────────────────────────────────────────────────────────
 * Public API
 * ──────────────────────────────────────────────────────────────────────────── */

/** Dispatch one section descriptor to its block generator. */
function renderSection(section: CVSection, resume: JSONResume): string {
    // Per-session customizable headings: every built-in kind honors an explicit
    // `section.title` override, falling back to its conventional default.
    const title = resolveSectionTitle(section);
    switch (section.kind) {
        case "header":
            return renderHeader(resume.basics);
        case "skills":
            return renderSkills(resume.skills, title);
        case "projects":
            return renderProjects(resume.projects, title);
        case "experience":
            return renderExperience(resume.work, title);
        case "certifications":
            return renderCertifications(resume.certificates, title);
        case "achievements":
            return renderAchievements(resume.awards, title);
        case "other":
            return renderOtherExperiences(resume.work, title);
        case "education":
            return renderEducation(resume.education, title);
        case "custom":
            return renderCustom(section);
        default: {
            // Exhaustiveness guard: unknown kinds render as an empty custom block.
            return renderCustom(section);
        }
    }
}

/**
 * Render a {@link CVDocument} into complete `.tex` source.
 *
 * The output is the verbatim {@link LATEX_PREAMBLE}, followed by each VISIBLE
 * section emitted in ascending `order` (so model order equals output order —
 * Req 5.4 / Property 7), followed by {@link LATEX_POSTAMBLE}. All user text is
 * LaTeX-escaped and every link target URL-escaped (Req 3.3/3.4). Pure: no I/O,
 * input is never mutated.
 *
 * @param doc - The CV_Document to render.
 * @returns Complete XeLaTeX-ready `.tex` source.
 */
export function renderCVDocumentToLatex(doc: CVDocument): string {
    const resume = doc.resume ?? {};
    const ordered = [...(doc.sections ?? [])]
        .filter((section) => section.visible)
        .sort((a, b) => a.order - b.order);

    const blocks = ordered.map((section) => renderSection(section, resume));
    return [LATEX_PREAMBLE, ...blocks, LATEX_POSTAMBLE].join("\n");
}
