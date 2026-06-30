/**
 * Deterministic JD ↔ CV keyword matching (ATS keyword optimization).
 *
 * Feature: latex-cv-optimizer (JD keyword optimization).
 *
 * Real-world ATS systems mostly score a resume by how many of the job
 * description's keywords it contains. The hiring-agent scorer wired into this
 * app measures resume *quality* (open-source / projects / production / skills),
 * NOT JD-keyword overlap — so this module adds the missing piece: a PURE,
 * no-LLM, near-instant keyword-coverage analysis the UI shows alongside the
 * quality score and uses to suggest honest, gap-closing additions.
 *
 * What it does:
 *   1. {@link extractJdKeywords}    — find known tech keywords present in a JD.
 *   2. {@link extractResumeKeywords}— find the same keywords present in a CV.
 *   3. {@link computeKeywordMatch}  — coverage report (match %, matched, missing).
 *   4. {@link addKeywordsToResume}  — honesty-gated, deterministic insertion of
 *      user-confirmed keywords into the right Skills category.
 *
 * It is intentionally dictionary-driven (a curated catalog of tech skills with
 * aliases) rather than free-text NLP: tech keyword matching is exactly what ATS
 * keyword filters do, and a dictionary makes the result deterministic,
 * explainable, and testable. The module is PURE and dependency-light so it can
 * run in the renderer with zero network/LLM latency.
 *
 * @module shared/keyword-match
 */

import type { JSONResume, Skill } from "./cv-document";

/**
 * One known skill/keyword: its canonical display form, the Skills category it
 * belongs in (aligned with the template's skill rows), and the lowercased
 * surface forms that should count as a match. `display` is always treated as an
 * alias too (callers need not repeat it).
 */
export interface SkillKeyword {
    /** Canonical display label, e.g. "React.js", "PostgreSQL", "CI/CD". */
    display: string;
    /** Skills category this keyword lands in when inserted (e.g. "Frontend"). */
    category: string;
    /** Extra lowercased surface forms to match (display is always included). */
    aliases: string[];
}

/** A single JD keyword and how often it appears (used to rank gaps). */
export interface JdKeyword {
    /** Canonical display label of the matched keyword. */
    display: string;
    /** Skills category for insertion. */
    category: string;
    /** Number of distinct alias occurrences found in the JD (importance proxy). */
    frequency: number;
}

/** Coverage report for a CV against a JD. */
export interface KeywordMatchReport {
    /** Weighted coverage as an integer percentage 0–100. */
    score: number;
    /** JD keywords present in the CV (canonical display), sorted by frequency. */
    matched: JdKeyword[];
    /** JD keywords absent from the CV (canonical display), sorted by frequency. */
    missing: JdKeyword[];
    /** Total distinct JD keywords detected (matched + missing). */
    total: number;
}

/* ────────────────────────────────────────────────────────────────────────────
 * The skill dictionary. Curated for software/engineering roles. Each entry maps
 * a canonical display label to its category and alternate surface forms. Add
 * freely — matching is alias-driven, so more aliases = better recall.
 * ──────────────────────────────────────────────────────────────────────────── */
export const SKILL_DICTIONARY: readonly SkillKeyword[] = [
    // Languages
    { display: "JavaScript", category: "Languages", aliases: ["js", "ecmascript"] },
    { display: "TypeScript", category: "Languages", aliases: ["ts"] },
    { display: "Python", category: "Languages", aliases: [] },
    { display: "Java", category: "Languages", aliases: [] },
    { display: "Go", category: "Languages", aliases: ["golang"] },
    { display: "C++", category: "Languages", aliases: ["cpp"] },
    { display: "C#", category: "Languages", aliases: ["c sharp", "csharp"] },
    { display: "Rust", category: "Languages", aliases: [] },
    { display: "Ruby", category: "Languages", aliases: [] },
    { display: "PHP", category: "Languages", aliases: [] },
    { display: "Swift", category: "Languages", aliases: [] },
    { display: "Kotlin", category: "Languages", aliases: [] },
    { display: "Scala", category: "Languages", aliases: [] },
    { display: "SQL", category: "Languages", aliases: [] },
    { display: "Bash", category: "Languages", aliases: ["shell scripting", "shell"] },
    { display: "Dart", category: "Languages", aliases: [] },

    // Frontend
    { display: "React.js", category: "Frontend", aliases: ["react", "reactjs"] },
    { display: "Next.js", category: "Frontend", aliases: ["nextjs"] },
    { display: "Redux Toolkit", category: "Frontend", aliases: ["redux"] },
    { display: "Tailwind CSS", category: "Frontend", aliases: ["tailwind", "tailwindcss"] },
    { display: "Vue.js", category: "Frontend", aliases: ["vue", "vuejs"] },
    { display: "Angular", category: "Frontend", aliases: ["angularjs"] },
    { display: "Svelte", category: "Frontend", aliases: ["sveltekit"] },
    { display: "HTML", category: "Frontend", aliases: ["html5"] },
    { display: "CSS", category: "Frontend", aliases: ["css3"] },
    { display: "Sass", category: "Frontend", aliases: ["scss"] },
    { display: "Vite", category: "Frontend", aliases: [] },
    { display: "Webpack", category: "Frontend", aliases: [] },
    { display: "Zustand", category: "Frontend", aliases: [] },
    { display: "jQuery", category: "Frontend", aliases: [] },

    // Backend
    { display: "Node.js", category: "Backend", aliases: ["node", "nodejs"] },
    { display: "Express.js", category: "Backend", aliases: ["express", "expressjs"] },
    { display: "Spring Boot", category: "Backend", aliases: ["spring", "springboot"] },
    { display: "Spring Security", category: "Backend", aliases: [] },
    { display: "Django", category: "Backend", aliases: [] },
    { display: "Flask", category: "Backend", aliases: [] },
    { display: "FastAPI", category: "Backend", aliases: [] },
    { display: "NestJS", category: "Backend", aliases: ["nest.js"] },
    { display: ".NET", category: "Backend", aliases: ["dotnet", "asp.net"] },
    { display: "GraphQL", category: "Backend", aliases: [] },
    { display: "gRPC", category: "Backend", aliases: [] },
    { display: "Socket.IO", category: "Backend", aliases: ["socketio"] },
    { display: "Nginx", category: "Backend", aliases: [] },
    { display: "Celery", category: "Backend", aliases: [] },

    // Databases
    { display: "MongoDB", category: "Databases", aliases: ["mongo"] },
    { display: "PostgreSQL", category: "Databases", aliases: ["postgres", "postgresql"] },
    { display: "MySQL", category: "Databases", aliases: [] },
    { display: "Redis", category: "Databases", aliases: [] },
    { display: "SQLite", category: "Databases", aliases: [] },
    { display: "Elasticsearch", category: "Databases", aliases: ["elastic search", "elk"] },
    { display: "DynamoDB", category: "Databases", aliases: ["dynamo"] },
    { display: "Cassandra", category: "Databases", aliases: [] },
    { display: "Firebase", category: "Databases", aliases: ["firestore"] },
    { display: "Prisma", category: "Databases", aliases: [] },

    // AI & LLMs
    { display: "Machine Learning", category: "AI & LLMs", aliases: ["ml"] },
    { display: "Deep Learning", category: "AI & LLMs", aliases: [] },
    { display: "TensorFlow", category: "AI & LLMs", aliases: [] },
    { display: "PyTorch", category: "AI & LLMs", aliases: ["torch"] },
    { display: "LLM Integration", category: "AI & LLMs", aliases: ["llm", "llms", "large language models"] },
    { display: "Prompt Engineering", category: "AI & LLMs", aliases: [] },
    { display: "LangChain", category: "AI & LLMs", aliases: [] },
    { display: "OpenAI", category: "AI & LLMs", aliases: ["gpt"] },
    { display: "NLP", category: "AI & LLMs", aliases: ["natural language processing"] },
    { display: "Pandas", category: "AI & LLMs", aliases: [] },
    { display: "NumPy", category: "AI & LLMs", aliases: ["numpy"] },

    // Tools & Platforms
    { display: "Git", category: "Tools & Platforms", aliases: [] },
    { display: "GitHub", category: "Tools & Platforms", aliases: [] },
    { display: "GitLab", category: "Tools & Platforms", aliases: [] },
    { display: "Docker", category: "Tools & Platforms", aliases: ["containerization", "containers"] },
    { display: "Kubernetes", category: "Tools & Platforms", aliases: ["k8s"] },
    { display: "AWS", category: "Tools & Platforms", aliases: ["amazon web services", "ec2", "s3", "lambda"] },
    { display: "Azure", category: "Tools & Platforms", aliases: [] },
    { display: "GCP", category: "Tools & Platforms", aliases: ["google cloud", "google cloud platform"] },
    { display: "Terraform", category: "Tools & Platforms", aliases: [] },
    { display: "Jenkins", category: "Tools & Platforms", aliases: [] },
    { display: "Kafka", category: "Tools & Platforms", aliases: ["apache kafka"] },
    { display: "RabbitMQ", category: "Tools & Platforms", aliases: [] },
    { display: "Prometheus", category: "Tools & Platforms", aliases: [] },
    { display: "Grafana", category: "Tools & Platforms", aliases: [] },
    { display: "Postman", category: "Tools & Platforms", aliases: [] },
    { display: "Jira", category: "Tools & Platforms", aliases: [] },
    { display: "Linux", category: "Tools & Platforms", aliases: ["unix"] },

    // Concepts
    { display: "REST API Design", category: "Concepts", aliases: ["rest", "rest api", "rest apis", "restful"] },
    { display: "Microservices", category: "Concepts", aliases: ["microservice"] },
    { display: "System Design", category: "Concepts", aliases: [] },
    { display: "JWT Authentication", category: "Concepts", aliases: ["jwt", "json web token"] },
    { display: "OAuth", category: "Concepts", aliases: ["oauth2", "oauth 2.0"] },
    { display: "CI/CD", category: "Concepts", aliases: ["ci cd", "continuous integration", "continuous deployment"] },
    { display: "Agile", category: "Concepts", aliases: ["scrum"] },
    { display: "TDD", category: "Concepts", aliases: ["test driven development", "test-driven development"] },
    { display: "Data Structures and Algorithms", category: "Concepts", aliases: ["dsa", "data structures", "algorithms"] },
    { display: "Object-Oriented Programming", category: "Concepts", aliases: ["oop", "object oriented programming"] },
    { display: "Operating Systems", category: "Concepts", aliases: ["os"] },
    { display: "Computer Networks", category: "Concepts", aliases: ["networking", "computer networking"] },
    { display: "DBMS", category: "Concepts", aliases: ["database management"] },
    { display: "RBAC", category: "Concepts", aliases: ["role-based access control", "role based access control"] },
    { display: "Unit Testing", category: "Concepts", aliases: ["unit tests"] },
    { display: "WebSockets", category: "Concepts", aliases: ["websocket", "web sockets"] },
    { display: "Real-Time Systems", category: "Concepts", aliases: ["real-time systems", "real time systems", "realtime"] },
];

/* ────────────────────────────────────────────────────────────────────────────
 * Matching internals
 * ──────────────────────────────────────────────────────────────────────────── */

/**
 * A character is "tokenish" if it can be part of a tech token: letters, digits,
 * and the symbols `+`/`#` (so `c++` and `c#` stay whole). A `.` is handled
 * specially (see {@link sideOk}) — it separates tokens only *between*
 * alphanumerics (intra-token, as in `node.js`), not at a sentence-ending period.
 */
function isTokenish(ch: string): boolean {
    return /[a-z0-9+#]/.test(ch);
}

/** All lowercased surface forms for an entry (display + aliases), de-duped. */
function matchTerms(entry: SkillKeyword): string[] {
    const terms = new Set<string>();
    terms.add(entry.display.toLowerCase());
    for (const alias of entry.aliases) {
        terms.add(alias.toLowerCase());
    }
    // Drop single alphanumeric-character terms (e.g. a stray "c"/"r"): they are
    // far too noisy to match safely in free text. Multi-char and symbol terms
    // ("c++", "go", "ml") are kept.
    return [...terms].filter((t) => !(t.length === 1 && /[a-z0-9]/.test(t)));
}

/**
 * Is the character just outside a match a valid boundary? `outer` is the index
 * immediately before/after the match; `step` is -1 (left) or +1 (right) to find
 * the char beyond a separating `.`. A boundary is valid unless the adjacent char
 * is tokenish, or is a `.` sitting *between* two tokenish chars (an intra-token
 * dot like the one in `node.js`, which must block `node`/`js` from matching it).
 */
function sideOk(text: string, outer: number, step: number): boolean {
    if (outer < 0 || outer >= text.length) {
        return true;
    }
    const ch = text[outer];
    if (isTokenish(ch)) {
        return false;
    }
    if (ch === ".") {
        const beyond = outer + step;
        if (beyond >= 0 && beyond < text.length && isTokenish(text[beyond])) {
            return false; // intra-token dot (e.g. the "." in "node.js")
        }
    }
    return true;
}

/**
 * Count boundary-respecting occurrences of `term` in already-lowercased
 * `haystack`. `react` matches `react` / `react.` but not `reactive`, and `js`
 * does not match inside `node.js`. Both `term` and `haystack` are lowercased by
 * the callers. Returns the match count (0 = absent).
 */
function countTerm(haystack: string, term: string): number {
    if (!term) {
        return 0;
    }
    let count = 0;
    let from = 0;
    for (; ;) {
        const idx = haystack.indexOf(term, from);
        if (idx === -1) {
            break;
        }
        const end = idx + term.length;
        if (sideOk(haystack, idx - 1, -1) && sideOk(haystack, end, +1)) {
            count++;
        }
        from = idx + 1;
    }
    return count;
}

/** True if any of the entry's terms appears in already-lowercased `text`. */
function entryPresent(text: string, entry: SkillKeyword): boolean {
    return matchTerms(entry).some((term) => countTerm(text, term) > 0);
}

/** Total occurrences of all of the entry's terms in already-lowercased `text`. */
function entryFrequency(text: string, entry: SkillKeyword): number {
    return matchTerms(entry).reduce((sum, term) => sum + countTerm(text, term), 0);
}

/* ────────────────────────────────────────────────────────────────────────────
 * Public extraction / matching API
 * ──────────────────────────────────────────────────────────────────────────── */

/**
 * Extract the known skill keywords present in a job description, with a
 * frequency count (an importance proxy: keywords repeated in a JD tend to be
 * more central). Pure. Returns canonical entries, de-duplicated, sorted by
 * descending frequency then alphabetically.
 */
export function extractJdKeywords(jd: string | null | undefined): JdKeyword[] {
    const text = (jd ?? "").toLowerCase();
    if (!text.trim()) {
        return [];
    }
    const found: JdKeyword[] = [];
    for (const entry of SKILL_DICTIONARY) {
        const frequency = entryFrequency(text, entry);
        if (frequency > 0) {
            found.push({ display: entry.display, category: entry.category, frequency });
        }
    }
    return sortKeywords(found);
}

/**
 * Flatten the resume's keyword-bearing text into a single lowercased blob:
 * skill names + keywords, project names/descriptions/tech/highlights, and work
 * positions/names/summaries/highlights. Pure.
 */
function resumeText(resume: JSONResume): string {
    const parts: string[] = [];
    const push = (v: string | null | undefined): void => {
        if (v) parts.push(v);
    };
    const pushAll = (vs: readonly (string | null | undefined)[] | null | undefined): void => {
        for (const v of vs ?? []) push(v);
    };

    for (const skill of resume.skills ?? []) {
        push(skill.name);
        pushAll(skill.keywords);
    }
    for (const project of resume.projects ?? []) {
        push(project.name);
        push(project.description);
        pushAll(project.highlights);
        pushAll(project.technologies);
        pushAll(project.skills);
    }
    for (const work of resume.work ?? []) {
        push(work.position);
        push(work.name);
        push(work.summary);
        pushAll(work.highlights);
    }
    push(resume.basics?.summary);
    return parts.join("\n").toLowerCase();
}

/** Set of canonical keyword displays the resume already contains. Pure. */
export function extractResumeKeywords(resume: JSONResume | null | undefined): Set<string> {
    const present = new Set<string>();
    if (!resume) {
        return present;
    }
    const text = resumeText(resume);
    for (const entry of SKILL_DICTIONARY) {
        if (entryPresent(text, entry)) {
            present.add(entry.display);
        }
    }
    return present;
}

/** Sort keywords by descending frequency, then alphabetically by display. */
function sortKeywords(keywords: JdKeyword[]): JdKeyword[] {
    return [...keywords].sort((a, b) =>
        b.frequency !== a.frequency
            ? b.frequency - a.frequency
            : a.display.localeCompare(b.display)
    );
}

/**
 * Compute the JD ↔ CV keyword coverage report (Pure).
 *
 * `score` is the integer percentage of distinct JD keywords the CV covers
 * (0–100; 0 when the JD has no recognized keywords). `matched` and `missing`
 * partition the JD's keywords, each sorted by JD frequency so the UI surfaces
 * the most important gaps first.
 */
export function computeKeywordMatch(
    jd: string | null | undefined,
    resume: JSONResume | null | undefined
): KeywordMatchReport {
    const jdKeywords = extractJdKeywords(jd);
    const total = jdKeywords.length;
    if (total === 0) {
        return { score: 0, matched: [], missing: [], total: 0 };
    }
    const present = extractResumeKeywords(resume);
    const matched: JdKeyword[] = [];
    const missing: JdKeyword[] = [];
    for (const kw of jdKeywords) {
        (present.has(kw.display) ? matched : missing).push(kw);
    }
    const score = Math.round((matched.length / total) * 100);
    return { score, matched: sortKeywords(matched), missing: sortKeywords(missing), total };
}

/* ────────────────────────────────────────────────────────────────────────────
 * Honesty-gated, deterministic insertion
 * ──────────────────────────────────────────────────────────────────────────── */

/** Look up a dictionary entry by its canonical display label. */
function entryByDisplay(display: string): SkillKeyword | undefined {
    return SKILL_DICTIONARY.find((e) => e.display === display);
}

/**
 * Insert user-confirmed keywords into the resume's Skills section, grouped into
 * each keyword's dictionary category (Pure; never mutates the input).
 *
 * For each requested keyword (by canonical display) we resolve its category and
 * append it to the matching `Skill` row, creating the category row if it does
 * not yet exist. Keywords already present in that row (case-insensitively) are
 * skipped, so the operation is idempotent. Only the keywords the caller passes
 * are added — the caller is responsible for honesty gating (passing only
 * keywords the user genuinely has). Unknown displays are ignored.
 *
 * This is the deterministic, zero-LLM path to raising JD keyword coverage.
 */
export function addKeywordsToResume(
    resume: JSONResume,
    displays: readonly string[]
): JSONResume {
    if (!displays || displays.length === 0) {
        return resume;
    }

    // Group requested displays by their dictionary category, preserving order
    // and dropping unknown/duplicate displays.
    const byCategory = new Map<string, string[]>();
    const seenDisplay = new Set<string>();
    for (const display of displays) {
        if (seenDisplay.has(display)) continue;
        seenDisplay.add(display);
        const entry = entryByDisplay(display);
        if (!entry) continue;
        const list = byCategory.get(entry.category) ?? [];
        list.push(display);
        byCategory.set(entry.category, list);
    }
    if (byCategory.size === 0) {
        return resume;
    }

    // Copy the existing skills rows (shallow per row) so we never mutate input.
    const skills: Skill[] = (resume.skills ?? []).map((s) => ({
        ...s,
        keywords: s.keywords ? [...s.keywords] : s.keywords,
    }));

    for (const [category, additions] of byCategory) {
        const existing = skills.find((s) => s.name === category);
        if (existing) {
            const current = existing.keywords ?? [];
            const lower = new Set(current.map((k) => k.toLowerCase()));
            for (const add of additions) {
                if (!lower.has(add.toLowerCase())) {
                    current.push(add);
                    lower.add(add.toLowerCase());
                }
            }
            existing.keywords = current;
        } else {
            skills.push({ name: category, keywords: [...additions] });
        }
    }

    return { ...resume, skills };
}
