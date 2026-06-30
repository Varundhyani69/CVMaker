/**
 * CV_Document data model and section schema.
 *
 * Feature: latex-cv-optimizer (Task 8.1)
 * Requirements: 2.1 (persisted CV_Document model), 4.2 (fixed Skills categories).
 *
 * This module is INTENTIONALLY self-contained and dependency-free. It defines:
 *   1. TypeScript interfaces that mirror the Python JSON Resume schema in
 *      `models.py` (`JSONResume`, `Basics`, `Work`, ...) field-for-field so the
 *      `resume` object round-trips byte-for-byte with the Python Agent_Service.
 *   2. The presentation-ordering `CVSection` / `CVDocument` types from design.md.
 *   3. The fixed Skills categories constant (Req 4.2).
 *   4. Small PURE helpers for building / normalizing the section render plan.
 *
 * FIELD PARITY NOTE: every interface below is a direct mirror of the matching
 * Pydantic model in `models.py`. Pydantic `Optional[...]` fields are modeled as
 * optional TS properties (`?`) typed as `T | null` because Pydantic serializes
 * unset optionals as JSON `null` (and accepts `null` on read). Required Pydantic
 * fields (`Basics.name`, `Profile.url`) are NON-optional here. See the parity
 * table in the doc comment at the bottom of this file.
 */

/* ────────────────────────────────────────────────────────────────────────────
 * JSON Resume schema — exact mirror of models.py
 * Field names MUST match models.py verbatim (camelCase preserved):
 * postalCode, countryCode, studyType, startDate, endDate, releaseDate, keywords,
 * highlights, technologies, courses, etc.
 * ──────────────────────────────────────────────────────────────────────────── */

/** Mirrors models.py `Location` (all fields Optional). */
export interface Location {
    address?: string | null;
    postalCode?: string | null;
    city?: string | null;
    countryCode?: string | null;
    region?: string | null;
}

/** Mirrors models.py `Profile` (`url` is REQUIRED; network/username Optional). */
export interface Profile {
    network?: string | null;
    username?: string | null;
    url: string;
}

/** Mirrors models.py `Basics` (`name` is REQUIRED; the rest Optional). */
export interface Basics {
    name: string;
    email?: string | null;
    phone?: string | null;
    url?: string | null;
    summary?: string | null;
    location?: Location | null;
    profiles?: Profile[] | null;
}

/** Mirrors models.py `Work` (all fields Optional). */
export interface Work {
    name?: string | null;
    position?: string | null;
    url?: string | null;
    startDate?: string | null;
    endDate?: string | null;
    summary?: string | null;
    highlights?: string[] | null;
}

/** Mirrors models.py `Volunteer` (all fields Optional). */
export interface Volunteer {
    organization?: string | null;
    position?: string | null;
    url?: string | null;
    startDate?: string | null;
    endDate?: string | null;
    summary?: string | null;
    highlights?: string[] | null;
}

/** Mirrors models.py `Education` (all fields Optional). */
export interface Education {
    institution?: string | null;
    url?: string | null;
    area?: string | null;
    studyType?: string | null;
    startDate?: string | null;
    endDate?: string | null;
    score?: string | null;
    courses?: string[] | null;
}

/** Mirrors models.py `Award` (all fields Optional). */
export interface Award {
    title?: string | null;
    date?: string | null;
    awarder?: string | null;
    summary?: string | null;
}

/** Mirrors models.py `Certificate` (all fields Optional). */
export interface Certificate {
    name?: string | null;
    date?: string | null;
    issuer?: string | null;
    url?: string | null;
}

/** Mirrors models.py `Publication` (all fields Optional). */
export interface Publication {
    name?: string | null;
    publisher?: string | null;
    releaseDate?: string | null;
    url?: string | null;
    summary?: string | null;
}

/** Mirrors models.py `Skill` (all fields Optional). */
export interface Skill {
    name?: string | null;
    level?: string | null;
    keywords?: string[] | null;
}

/** Mirrors models.py `Language` (all fields Optional). */
export interface Language {
    language?: string | null;
    fluency?: string | null;
}

/** Mirrors models.py `Interest` (all fields Optional). */
export interface Interest {
    name?: string | null;
    keywords?: string[] | null;
}

/** Mirrors models.py `Reference` (all fields Optional). */
export interface Reference {
    name?: string | null;
    reference?: string | null;
}

/** Mirrors models.py `Project` (all fields Optional). */
export interface Project {
    name?: string | null;
    startDate?: string | null;
    endDate?: string | null;
    description?: string | null;
    highlights?: string[] | null;
    url?: string | null;
    /** Dedicated repository link (rendered as a "GitHub" link). */
    githubUrl?: string | null;
    /** Dedicated live/demo link (rendered as a "Live" link). */
    liveUrl?: string | null;
    technologies?: string[] | null;
    skills?: string[] | null;
}

/**
 * Mirrors models.py `JSONResume` (all sections Optional).
 * This is the exact schema sent to the Agent_Service `/score` and returned by
 * `/extract`, so it must round-trip with the Python side unchanged.
 */
export interface JSONResume {
    basics?: Basics | null;
    work?: Work[] | null;
    volunteer?: Volunteer[] | null;
    education?: Education[] | null;
    awards?: Award[] | null;
    certificates?: Certificate[] | null;
    publications?: Publication[] | null;
    skills?: Skill[] | null;
    languages?: Language[] | null;
    interests?: Interest[] | null;
    references?: Reference[] | null;
    projects?: Project[] | null;
}

/* ────────────────────────────────────────────────────────────────────────────
 * Presentation ordering — CVSection / CVDocument (design.md → Data Models)
 * ──────────────────────────────────────────────────────────────────────────── */

/**
 * Section kinds. Built-in kinds map to the template sections in
 * `base_cv_template.tex`; `custom` sections carry their own `title` and `items`.
 *
 * section-kind → template mapping (see "section-kind → template mapping" doc
 * at the bottom of this file for full detail):
 *   header         → header block (name, contact, profile links)
 *   skills         → Skills category table (Req 4.2)
 *   projects       → Projects section
 *   experience     → Experience section, titled "EXPERIENCE", from `resume.work`
 *                    (same layout as the template's OTHER EXPERIENCES block)
 *   certifications → Certifications section
 *   achievements   → Achievements / Awards section
 *   other          → Other Experiences section (e.g. internships/work)
 *   education       → Education section
 *   custom          → user-defined \section{title} rendering `items`
 */
export type SectionKind =
    | "header"
    | "skills"
    | "projects"
    | "experience"
    | "certifications"
    | "achievements"
    | "other"
    | "education"
    | "custom";

/**
 * The default heading text for each built-in section kind. These are the
 * conventional uppercase headings the university LaTeX template ships with.
 * `header` has no `\section{...}` heading and `custom` carries its own
 * user-supplied title, so both default to an empty string.
 *
 * Any section may OVERRIDE its heading via {@link CVSection.title} (per-session
 * customizable headings); {@link resolveSectionTitle} resolves the effective
 * heading, preferring an explicit `title` and falling back to the default here.
 */
export const DEFAULT_SECTION_TITLES: Record<SectionKind, string> = {
    header: "",
    skills: "SKILLS",
    projects: "PROJECTS",
    experience: "EXPERIENCE",
    certifications: "CERTIFICATIONS",
    achievements: "ACHIEVEMENTS",
    other: "OTHER EXPERIENCES",
    education: "EDUCATION",
    custom: "",
};

/**
 * Resolve a section's effective heading text (per-session customizable
 * headings). Returns the section's explicit {@link CVSection.title} when it is a
 * non-blank string, otherwise the built-in default for its `kind`
 * ({@link DEFAULT_SECTION_TITLES}). Pure; never mutates its input.
 *
 * The `header` section has no heading (returns ""); a `custom` section with no
 * title also returns "" (the renderer falls back to a generic placeholder).
 *
 * @param section - The section whose heading to resolve.
 * @returns The heading text to render (may be empty for `header`/untitled custom).
 */
export function resolveSectionTitle(section: CVSection): string {
    const explicit = section.title?.trim();
    if (explicit && explicit.length > 0) {
        return explicit;
    }
    return DEFAULT_SECTION_TITLES[section.kind] ?? "";
}

/**
 * A structured entry for an extra/custom section (e.g. Training, Experience,
 * Extra-Curricular). Mirrors the project/experience layout the LaTeX renderer
 * emits: a bold `heading`, an optional `subheading`, an optional `link`, a
 * right-aligned `date`, a nested list of `bullets`, and an optional `tech` line.
 *
 * All fields are optional so a partially-filled entry still renders. A
 * `CVSection.items` array may mix these structured entries with plain strings
 * (which render as simple bullets) — see {@link CVSection.items}.
 */
export interface SectionEntry {
    /** Optional stable id (UI keying); not rendered. */
    id?: string;
    /** Bold primary line (e.g. role, course, project name). */
    heading?: string;
    /** Secondary line / organization (e.g. employer, institution). */
    subheading?: string;
    /** Optional hyperlink rendered next to the heading. */
    link?: { label: string; url: string };
    /** Right-aligned date or date-range text (rendered verbatim). */
    date?: string;
    /** Nested bullet points. */
    bullets?: string[];
    /** Optional comma-joined technologies line (`\textbf{Tech}: ...`). */
    tech?: string;
}

/**
 * A single entry in the ordered render plan. `order` is contiguous and unique
 * across a document's sections (enforced by `normalizeSectionOrder`).
 */
export interface CVSection {
    id: string;
    kind: SectionKind;
    order: number;
    visible: boolean;
    title?: string;
    /**
     * Free-form section content. Each item is either a plain string (rendered as
     * a simple bullet) or a structured {@link SectionEntry} (rendered with a bold
     * heading, optional link, right-aligned date, nested bullets, and an optional
     * Tech line). Backward-compatible with the prior string-only items.
     */
    items?: (string | SectionEntry)[];
}

/**
 * Alias for {@link CVSection}. The task contract and some call sites refer to an
 * ordered render-plan entry as a `SectionDescriptor`; it is the exact same shape
 * (`{ id, kind, order, visible, title?, items? }`). Both names are exported so
 * either spelling type-checks identically.
 */
export type SectionDescriptor = CVSection;

/**
 * Library metadata for a persisted CV_Document. Mirrors design.md → Data Models.
 */
export interface Meta {
    id: string;
    name: string;
    /** ISO-8601 timestamp (e.g. produced by `new Date().toISOString()`). */
    updatedAt: string;
}

/**
 * The persisted CV: a superset of `JSONResume` plus presentation ordering and
 * library metadata. Stored as a single JSON file in `saved-cvs/`.
 */
export interface CVDocument {
    resume: JSONResume;
    sections: CVSection[];
    meta: Meta;
}

/* ────────────────────────────────────────────────────────────────────────────
 * Fixed Skills categories (Req 4.2)
 * ──────────────────────────────────────────────────────────────────────────── */

/**
 * The catalog of SUGGESTED Skills category labels. These are the eight labels
 * the university template shipped with; the UI offers them as suggestions, but
 * the Skills section is fully dynamic — any label may be added, removed,
 * renamed, or reordered (see {@link buildSkillsSection}/{@link readSkillsSection}).
 *
 * The category label maps to `Skill.name` and the values map to the comma-joined
 * `Skill.keywords`. Example:
 *   { name: "Languages", keywords: ["Python", "TypeScript", "C++"] }
 * renders the row:  Languages: Python, TypeScript, C++
 *
 * Declared `as const` so it is a readonly tuple of string literals.
 */
export const SKILL_CATEGORY_SUGGESTIONS = [
    "Languages",
    "CS Fundamentals",
    "Frontend",
    "Backend",
    "Databases",
    "AI & LLMs",
    "Tools & Platforms",
    "Concepts",
] as const;

/**
 * Backward-compatible alias of {@link SKILL_CATEGORY_SUGGESTIONS}. Existing
 * imports/tests reference `SKILL_CATEGORIES`; it remains the suggestion list.
 */
export const SKILL_CATEGORIES = SKILL_CATEGORY_SUGGESTIONS;

/**
 * The "most important by default" categories — the subset surfaced first / used
 * to seed a new CV. A strict subset of {@link SKILL_CATEGORY_SUGGESTIONS}.
 */
export const DEFAULT_SKILL_CATEGORIES = [
    "Languages",
    "Frontend",
    "Backend",
    "Databases",
    "Tools & Platforms",
] as const;

/** Union of the suggested skill-category labels. */
export type SkillCategory = (typeof SKILL_CATEGORY_SUGGESTIONS)[number];

/**
 * A per-category map of skill values. Labels are arbitrary strings (the Skills
 * section is dynamic); the suggested labels in {@link SKILL_CATEGORY_SUGGESTIONS}
 * are just conventional keys. Each value is the ordered list of individual
 * skills for that category (e.g. `{ Languages: ["Python", "TypeScript"] }`).
 */
export type SkillCategoryMap = Record<string, readonly string[]>;

/**
 * Type guard: is `name` one of the suggested {@link SKILL_CATEGORY_SUGGESTIONS}
 * labels? (Useful for UI affordances; the model accepts ANY label.)
 */
export function isSkillCategory(name: string | null | undefined): name is SkillCategory {
    return name != null && (SKILL_CATEGORY_SUGGESTIONS as readonly string[]).includes(name);
}

/**
 * Build the Skills section's {@link Skill}[] from a per-category map (Req 4.2).
 *
 * Each provided category becomes one `Skill` whose `name` is the (arbitrary)
 * category label and whose `keywords` is the (copied) list of values. Labels are
 * emitted in the map's own key order, so callers control row order. Categories
 * whose value is `undefined` are skipped. Pure: never mutates the input.
 *
 * Round-trips with {@link readSkillsSection}: `readSkillsSection(buildSkillsSection(m))`
 * reproduces `m`'s values for every category present in `m`.
 *
 * @param values - Per-category skill lists (any labels, any count).
 * @returns A fresh `Skill[]` suitable for `JSONResume.skills`.
 */
export function buildSkillsSection(values: SkillCategoryMap): Skill[] {
    return Object.keys(values)
        .filter((label) => values[label] !== undefined)
        .map((label) => ({
            name: label,
            keywords: [...(values[label] ?? [])],
        }));
}

/**
 * Read a Skills section's {@link Skill}[] back into a per-category map (Req 4.2).
 *
 * Returns an entry for EVERY category actually present in `skills`, in their
 * original order (not a fixed set of eight). Skills with a missing/blank `name`
 * are ignored; `keywords` are copied so the result never aliases the input.
 * Later duplicate labels overwrite earlier ones. Pure.
 *
 * @param skills - The `JSONResume.skills` array (or `null`/`undefined`).
 * @returns A map from each present category label to its (possibly empty) values.
 */
export function readSkillsSection(
    skills: readonly Skill[] | null | undefined
): Record<string, string[]> {
    const result: Record<string, string[]> = {};
    if (!skills) {
        return result;
    }
    for (const skill of skills) {
        const name = skill?.name;
        if (typeof name === "string" && name.trim().length > 0) {
            result[name] = skill.keywords ? [...skill.keywords] : [];
        }
    }
    return result;
}

/**
 * Join a {@link Skill}'s `keywords` into the comma-separated line the template
 * renders for a skills row (e.g. `"Python, TypeScript, C++"`). Pure; returns an
 * empty string when there are no keywords. Note: this returns RAW text — LaTeX
 * escaping is applied later by the LaTeX_Renderer (task 7), not here.
 *
 * @param skill - The skill/category entry to render.
 * @param separator - The join separator (defaults to `", "`).
 */
export function joinSkillKeywords(skill: Skill, separator = ", "): string {
    return (skill.keywords ?? []).join(separator);
}

/* ────────────────────────────────────────────────────────────────────────────
 * Pure helpers (no input mutation)
 * ──────────────────────────────────────────────────────────────────────────── */

/**
 * The canonical built-in section render order, mapping each kind to a stable id.
 * Order here defines the default 0..n ordering produced by `defaultSections`.
 */
const BUILTIN_SECTIONS: ReadonlyArray<{ id: string; kind: SectionKind }> = [
    { id: "header", kind: "header" },
    { id: "skills", kind: "skills" },
    { id: "projects", kind: "projects" },
    { id: "experience", kind: "experience" },
    { id: "certifications", kind: "certifications" },
    { id: "achievements", kind: "achievements" },
    { id: "education", kind: "education" },
];

/**
 * Returns the canonical built-in section list with contiguous `order` 0..n.
 * All sections are visible by default. Pure: returns fresh objects each call.
 */
export function defaultSections(): CVSection[] {
    return BUILTIN_SECTIONS.map((s, index) => ({
        id: s.id,
        kind: s.kind,
        order: index,
        visible: true,
    }));
}

/**
 * Returns a COPY of `sections` with `order` reassigned contiguously 0..n-1 while
 * preserving the current sort order (sorted by existing `order`, ties broken by
 * original array index to keep the result stable). The input array and its
 * elements are never mutated.
 */
export function normalizeSectionOrder(sections: CVSection[]): CVSection[] {
    return sections
        .map((section, index) => ({ section, index }))
        .sort((a, b) => {
            if (a.section.order !== b.section.order) {
                return a.section.order - b.section.order;
            }
            return a.index - b.index;
        })
        .map(({ section }, newOrder) => ({ ...section, order: newOrder }));
}

/**
 * Predicate verifying that a section list's `order` values form a contiguous,
 * unique range `0..n-1` (one entry per integer, no gaps, no duplicates). This
 * is the invariant that {@link normalizeSectionOrder} establishes; use it to
 * assert/validate a list without rewriting it.
 *
 * @param sections - The section list to check.
 * @returns `true` iff the `order` values are exactly `{0, 1, ..., n-1}`.
 */
export function isSectionOrderContiguousAndUnique(sections: CVSection[]): boolean {
    const seen = new Set<number>();
    for (const section of sections) {
        if (!Number.isInteger(section.order)) {
            return false;
        }
        if (section.order < 0 || section.order >= sections.length) {
            return false;
        }
        if (seen.has(section.order)) {
            return false;
        }
        seen.add(section.order);
    }
    // Set size equals length ⇒ every order in 0..n-1 is present exactly once.
    return seen.size === sections.length;
}

/**
 * Dependency-free identifier generator (RFC-4122-style v4 string) used as a
 * fallback for {@link emptyCVDocument} when the caller does not supply an `id`.
 * It avoids importing `crypto`/DOM lib typings so this module stays portable
 * across the main process, the renderer, and plain test runners. The id only
 * needs to be unique within the local CV_Library, so `Math.random` suffices.
 */
function generateId(): string {
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        const v = c === "x" ? r : (r & 0x3) | 0x8;
        return v.toString(16);
    });
}

/**
 * Build the default/empty CV_Document: an empty {@link JSONResume}, the seven
 * built-in {@link defaultSections} in template order with contiguous `order`
 * `0..6` (header, skills, projects, certifications, achievements, other,
 * education), and fresh {@link Meta}.
 *
 * Callers may override any `meta` field; unspecified fields default to a freshly
 * generated `id`, an empty `name`, and the current time as an ISO-8601
 * `updatedAt`. Pure aside from the default id/timestamp: returns fresh objects.
 *
 * @param meta - Optional overrides for `id`, `name`, and/or `updatedAt`.
 * @returns A new, schema-valid, render-ready CV_Document.
 */
export function emptyCVDocument(meta: Partial<Meta> = {}): CVDocument {
    return {
        resume: {},
        sections: defaultSections(),
        meta: {
            id: meta.id ?? generateId(),
            name: meta.name ?? "",
            updatedAt: meta.updatedAt ?? new Date().toISOString(),
        },
    };
}

/**
 * Factory for a fresh, named, render-ready CV_Document (the task contract's
 * primary entry point). Yields an empty {@link JSONResume}, the seven built-in
 * {@link defaultSections} in template order with contiguous `order` `0..6`
 * (header, skills, projects, certifications, achievements, other, education), a
 * freshly generated `id`, and the current time as the ISO-8601 `updatedAt`.
 *
 * Thin wrapper over {@link emptyCVDocument} that takes the document `name`
 * positionally, matching the data-model API expected by the CV_Library (task
 * 8.2) and the CV_Builder (task 10.x).
 *
 * @param name - The library display name for the new document.
 * @returns A new, schema-valid CV_Document whose sections satisfy
 *          {@link isSectionOrderContiguousAndUnique}.
 */
export function createEmptyCVDocument(name: string): CVDocument {
    return emptyCVDocument({ name });
}

/**
 * Build a realistic, FICTIONAL one-page CV_Document for demos/seeding.
 *
 * The data is invented (default person: "Jordan Rivera") and tuned — using the
 * university template's density as the reference — to fill roughly one page
 * WITHOUT overflowing to a second: ~5 skill rows, 2 projects (3–4 bullets + a
 * Tech line each), 1 experience entry, 3 certifications, 2 achievements, and 2
 * education entries. The `resume` is a valid {@link JSONResume} (basics, skills,
 * projects, work, certificates, awards, education) so the scorer still works.
 *
 * Sections are the NEW {@link defaultSections} order (header, skills, projects,
 * experience, certifications, achievements, education), all visible.
 *
 * @param name - Optional library display name (defaults to the person's name).
 * @returns A fresh, schema-valid, render-ready CV_Document.
 */
export function mockCVDocument(name?: string): CVDocument {
    const personName = "Jordan Rivera";
    const resume: JSONResume = {
        basics: {
            name: personName,
            email: "jordan.rivera@example.com",
            phone: "+1-415-555-0182",
            profiles: [
                { network: "LinkedIn", url: "https://www.linkedin.com/in/jordan-rivera-dev/" },
                { network: "GitHub", url: "https://github.com/jordanrivera-dev" },
            ],
        },
        skills: buildSkillsSection({
            Languages: ["JavaScript", "TypeScript", "Python", "Java"],
            Frontend: ["React.js", "Redux Toolkit", "Tailwind CSS", "Vite"],
            Backend: ["Node.js", "Express.js", "Spring Boot", "Docker", "Socket.IO"],
            Databases: ["PostgreSQL", "MongoDB", "MySQL", "Redis"],
            "Tools & Platforms": ["Git", "GitHub Actions", "AWS (EC2, S3)", "Postman", "Nginx"],
        }),
        projects: [
            {
                name: "ShopFlow | Full-Stack Commerce & Inventory Platform",
                githubUrl: "https://github.com/jordanrivera-dev/shopflow",
                liveUrl: "https://shopflow.example.com",
                startDate: "2025-02",
                endDate: "2025-07",
                highlights: [
                    "Built 12+ role-based REST APIs with Express and JWT, enforcing RBAC for admin and staff roles.",
                    "Modeled 9 relational schemas in PostgreSQL with Prisma, using cascading relations and UUID keys.",
                    "Integrated AWS S3 uploads with multipart handling for 800+ product images and signed URLs.",
                    "Containerized services with multi-stage Docker builds and deployed on EC2 behind Nginx.",
                ],
                technologies: [
                    "Node.js",
                    "Express.js",
                    "PostgreSQL",
                    "Prisma",
                    "React.js",
                    "AWS (EC2, S3)",
                    "Docker",
                    "Nginx",
                ],
            },
            {
                name: "Lumina | AI Study Assistant & Note Summarizer",
                githubUrl: "https://github.com/jordanrivera-dev/lumina",
                liveUrl: "https://lumina-notes.example.com",
                startDate: "2025-08",
                endDate: undefined,
                highlights: [
                    "Engineered REST APIs powering 4 core summarization and flashcard workflows over MongoDB.",
                    "Integrated a local LLM for transcript rewriting, Q&A generation, and topic extraction.",
                    "Implemented JWT auth and session management across 3 backend services with refresh rotation.",
                ],
                technologies: [
                    "React.js",
                    "Node.js",
                    "MongoDB",
                    "Ollama",
                    "REST APIs",
                    "Tailwind CSS",
                ],
            },
        ],
        work: [
            {
                position: "Software Engineering Intern",
                name: "Northwind Labs",
                url: "https://www.northwindlabs.example.com",
                startDate: "2024-06",
                endDate: "2024-12",
                highlights: [
                    "Shipped a React dashboard used by 1,200+ internal users, cutting report time by 35%.",
                    "Added caching and query tuning that reduced p95 API latency from 480ms to 190ms.",
                    "Wrote integration tests raising critical-path coverage from 52% to 86%.",
                ],
            },
        ],
        certificates: [
            {
                name: "AWS Certified Cloud Practitioner",
                issuer: "Amazon Web Services",
                url: "https://www.credly.com/badges/example-aws-ccp",
                date: "2025-04",
            },
            {
                name: "Meta Front-End Developer Professional Certificate",
                issuer: "Coursera",
                url: "https://www.coursera.org/account/accomplishments/verify/example-meta",
                date: "2024-11",
            },
            {
                name: "Data Structures & Algorithms",
                issuer: "NPTEL",
                url: "https://nptel.example.com/verify/example-dsa",
                date: "2024-05",
            },
        ],
        awards: [
            {
                title: "Solved 300+ algorithm problems on LeetCode with a 78% acceptance rate.",
                date: "2025-06",
            },
            {
                title: "1st place, University Hackathon 2024 (40+ competing teams).",
                date: "2024-10",
            },
        ],
        education: [
            {
                institution: "Northgate University",
                studyType: "Bachelor of Technology",
                area: "Computer Science and Engineering",
                score: "CGPA: 8.4",
                startDate: "2022-08",
                endDate: "2026-05",
            },
            {
                institution: "Riverside Senior Secondary School",
                studyType: "Senior Secondary",
                area: "Science (PCM)",
                score: "Percentage: 92",
                startDate: "2020-04",
                endDate: "2022-03",
            },
        ],
    };

    return {
        resume,
        sections: defaultSections(),
        meta: {
            id: generateId(),
            name: name ?? personName,
            updatedAt: new Date().toISOString(),
        },
    };
}

/* ────────────────────────────────────────────────────────────────────────────
 * Section add / remove / reorder (Task 10.6) — PURE operations on a sections
 * array that maintain the contiguous/unique `order` invariant.
 *
 * Requirements: 5.1 (add includes the section), 5.2 (remove deletes it),
 *               5.3 (reorder updates order), 5.4 (renderer reflects the order —
 *               the LaTeX_Renderer emits visible sections in ascending `order`).
 *
 * These functions never mutate their inputs and always return a fresh list whose
 * `order` values form a contiguous, unique `0..n-1` range (verified by
 * {@link isSectionOrderContiguousAndUnique}). They are the seam that Property 5
 * (add-then-remove identity, task 10.7) and Property 6 (reordering is an
 * order-preserving permutation, task 10.8) exercise — designed so:
 *   - addSection(s, x) then removeSection(_, x.id) reproduces a normalized `s`;
 *   - reorderSections(s, perm) yields exactly `perm`'s order with `s`'s multiset.
 * ──────────────────────────────────────────────────────────────────────────── */

/**
 * Build a fresh, render-ready `custom` {@link CVSection} with a generated id.
 *
 * The returned section has `order: 0` as a placeholder; {@link addSection}
 * reassigns it to the end of the list. `items` starts empty. This is the UI's
 * entry point for "add a new section" (Req 5.1).
 *
 * @param title - The section heading (rendered as `\section{title}`).
 * @returns A new visible custom section carrying its own `title` and `items`.
 */
export function createCustomSection(title: string): CVSection {
    return { id: generateId(), kind: "custom", order: 0, visible: true, title, items: [] };
}

/**
 * A user-addable section preset for the CV_Builder's "add section" menu. Each
 * preset has a stable `id`, a human `label`, and a `build()` factory that yields
 * a fresh {@link CVSection} (new id, `visible: true`, `order: 0` — the caller
 * renumbers via {@link addSection}).
 */
export interface SectionPreset {
    /** Stable preset id (menu keying). */
    id: string;
    /** Human-readable menu label. */
    label: string;
    /** Build a fresh section instance (fresh id, visible, order 0). */
    build(): CVSection;
}

/**
 * The catalog of addable section presets the UI offers (Req 5.1). Each
 * `build()` returns a fresh section with a generated id, `visible: true`, and
 * `order: 0`; {@link addSection} renumbers `order` on insertion.
 *
 * - Experience          → built-in `experience` kind (renders from `resume.work`).
 * - Training            → `custom`, title "TRAINING", structured entry list.
 * - Extra-Curricular    → `custom`, title "EXTRA-CURRICULAR ACTIVITIES".
 * - Other Experience    → `custom`, title "OTHER EXPERIENCES".
 * - Custom              → `custom`, blank title, structured entry list.
 */
export const SECTION_PRESETS: readonly SectionPreset[] = [
    {
        id: "experience",
        label: "Experience",
        build: (): CVSection => ({
            id: generateId(),
            kind: "experience",
            order: 0,
            visible: true,
            title: "EXPERIENCE",
        }),
    },
    {
        id: "training",
        label: "Training",
        build: (): CVSection => ({
            id: generateId(),
            kind: "custom",
            order: 0,
            visible: true,
            title: "TRAINING",
            items: [],
        }),
    },
    {
        id: "extra-curricular",
        label: "Extra-Curricular",
        build: (): CVSection => ({
            id: generateId(),
            kind: "custom",
            order: 0,
            visible: true,
            title: "EXTRA-CURRICULAR ACTIVITIES",
            items: [],
        }),
    },
    {
        id: "other-experience",
        label: "Other Experience",
        build: (): CVSection => ({
            id: generateId(),
            kind: "custom",
            order: 0,
            visible: true,
            title: "OTHER EXPERIENCES",
            items: [],
        }),
    },
    {
        id: "custom",
        label: "Custom",
        build: (): CVSection => ({
            id: generateId(),
            kind: "custom",
            order: 0,
            visible: true,
            title: "",
            items: [],
        }),
    },
];

/**
 * Add a section to the ordered render plan (Req 5.1).
 *
 * Appends `section` after every existing section (its `order` becomes the new
 * maximum) and returns a COPY of the list renumbered contiguously `0..n` via
 * {@link normalizeSectionOrder}. The incoming `section`'s own `order` is ignored
 * (overwritten), so callers need not compute it. Input is never mutated.
 *
 * Pairs with {@link removeSection} to satisfy Property 5: for a normalized list
 * `s`, `removeSection(addSection(s, x), x.id)` equals `s` (same contents and
 * order) whenever `x.id` is not already present in `s`.
 *
 * @param sections - The current section list.
 * @param section - The section to append (its `order` is reassigned).
 * @returns A fresh, contiguously-ordered list with `section` last.
 */
export function addSection(sections: CVSection[], section: CVSection): CVSection[] {
    const maxOrder = sections.reduce((max, current) => Math.max(max, current.order), -1);
    return normalizeSectionOrder([...sections, { ...section, order: maxOrder + 1 }]);
}

/**
 * Remove the section with the given `id` from the render plan (Req 5.2).
 *
 * Filters out the matching section (if any) and returns a COPY of the remaining
 * sections renumbered contiguously `0..n-1` (preserving their relative order)
 * via {@link normalizeSectionOrder}. Removing an absent id simply returns the
 * normalized input. Input is never mutated.
 *
 * @param sections - The current section list.
 * @param id - The id of the section to remove.
 * @returns A fresh, contiguously-ordered list without the removed section.
 */
export function removeSection(sections: CVSection[], id: string): CVSection[] {
    return normalizeSectionOrder(sections.filter((section) => section.id !== id));
}

/**
 * Reorder the sections to match the supplied id permutation (Req 5.3).
 *
 * Returns a COPY of `sections` whose `order` reflects the position of each id in
 * `orderedIds`. Ids in `orderedIds` that do not exist in `sections` are ignored;
 * any sections NOT named in `orderedIds` are appended after the listed ones in
 * their current ascending-`order` sequence (so a partial list is safe). The
 * multiset of sections is always preserved and `order` is renumbered contiguously
 * `0..n-1`. Input is never mutated.
 *
 * For a full permutation of the existing ids this yields exactly `orderedIds`'s
 * order — the behavior Property 6 checks.
 *
 * @param sections - The current section list.
 * @param orderedIds - The desired id order (full or partial).
 * @returns A fresh, contiguously-ordered list in the requested order.
 */
export function reorderSections(sections: CVSection[], orderedIds: readonly string[]): CVSection[] {
    const byId = new Map(sections.map((section) => [section.id, section]));
    const placed = new Set<string>();
    const result: CVSection[] = [];

    for (const id of orderedIds) {
        const section = byId.get(id);
        if (section && !placed.has(id)) {
            result.push(section);
            placed.add(id);
        }
    }
    // Append any sections not mentioned in `orderedIds`, in their current order.
    for (const section of [...sections].sort((a, b) => a.order - b.order)) {
        if (!placed.has(section.id)) {
            result.push(section);
        }
    }
    return result.map((section, index) => ({ ...section, order: index }));
}

/**
 * Move the section with `id` to a new position in the ordered render plan
 * (Req 5.3) — the UI-friendly primitive behind the "move up"/"move down"
 * controls.
 *
 * Operates on the list sorted by current `order`, relocates the section to
 * `targetIndex` (clamped to `[0, n-1]`), and returns a COPY renumbered
 * contiguously `0..n-1`. If `id` is absent the normalized input is returned.
 * Input is never mutated. Equivalent to a {@link reorderSections} call with the
 * single section moved.
 *
 * @param sections - The current section list.
 * @param id - The id of the section to move.
 * @param targetIndex - The destination index in the ordered list (0-based).
 * @returns A fresh, contiguously-ordered list with the section relocated.
 */
export function moveSection(sections: CVSection[], id: string, targetIndex: number): CVSection[] {
    const ordered = [...sections].sort((a, b) => a.order - b.order);
    const from = ordered.findIndex((section) => section.id === id);
    if (from === -1) {
        return ordered.map((section, index) => ({ ...section, order: index }));
    }
    const to = Math.max(0, Math.min(targetIndex, ordered.length - 1));
    const [moved] = ordered.splice(from, 1);
    ordered.splice(to, 0, moved);
    return ordered.map((section, index) => ({ ...section, order: index }));
}

/*
 * ════════════════════════════════════════════════════════════════════════════
 * FIELD PARITY TABLE — verified against models.py
 * ════════════════════════════════════════════════════════════════════════════
 * Pydantic model  → TS interface : required fields (rest are Optional/`?`)
 *   Location       → Location      : (none required)
 *   Profile        → Profile       : url
 *   Basics         → Basics        : name
 *   Work           → Work          : (none required)
 *   Volunteer      → Volunteer     : (none required)
 *   Education      → Education      : (none required)
 *   Award          → Award         : (none required)
 *   Certificate    → Certificate   : (none required)
 *   Publication    → Publication   : (none required)
 *   Skill          → Skill         : (none required)
 *   Language       → Language      : (none required)
 *   Interest       → Interest      : (none required)
 *   Reference      → Reference     : (none required)
 *   Project        → Project       : (none required)
 *   JSONResume     → JSONResume    : (none required — all sections Optional)
 *
 * camelCase field names mirrored verbatim: postalCode, countryCode, studyType,
 * startDate, endDate, releaseDate, keywords, highlights, technologies, courses,
 * twitter/social via Profile.network+username+url.
 *
 * NOTE: models.py also defines wrapper section models (BasicsSection,
 * WorkSection, EducationSection, SkillsSection, ProjectsSection, AwardsSection)
 * used internally by the extractor, plus scoring models (CategoryScore, Scores,
 * BonusPoints, Deductions, EvaluationData) and GitHubProfile. These are NOT part
 * of the persisted CV_Document `resume` payload and are intentionally excluded
 * from this task (8.1). EvaluationData belongs with `compute_ats_score`
 * (Agent_Service / task 2.x).
 *
 * ────────────────────────────────────────────────────────────────────────────
 * section-kind → template mapping (base_cv_template.tex)
 * ────────────────────────────────────────────────────────────────────────────
 *   header         → header block: Basics.name, contact (email/phone/url) and
 *                    Basics.profiles (LinkedIn/GitHub) links.
 *   skills         → Skills table; one row per SKILL_CATEGORIES entry where the
 *                    category = Skill.name and values = Skill.keywords joined by
 *                    ", " (Req 4.2).
 *   projects       → Projects: JSONResume.projects (name, url, date range from
 *                    startDate/endDate, highlights as bullets, technologies line).
 *   certifications → Certifications: JSONResume.certificates (name, issuer, date).
 *   achievements   → Achievements: JSONResume.awards (title, awarder, date).
 *   other          → Other Experiences: JSONResume.work / volunteer entries.
 *   education       → Education: JSONResume.education (institution, area/studyType,
 *                    score, date range).
 *   custom          → emits \section{CVSection.title} rendering CVSection.items.
 *
 * Render is structure-driven: the renderer emits sections in ascending `order`
 * for `visible` sections only, so model order equals output order (design Req 5.4).
 *
 * FIELDS I WAS UNSURE ABOUT (documented per task instructions):
 *   - Optionality representation: chose `T | null` for optional fields because
 *     Pydantic emits JSON `null` for unset Optionals. If the Python side is later
 *     configured with `exclude_none=True`, plain `T` (key absent) would also be
 *     valid; the `?` modifier already covers the key-absent case, so both forms
 *     round-trip. No field NAME ambiguity was found — all names matched exactly.
 */
