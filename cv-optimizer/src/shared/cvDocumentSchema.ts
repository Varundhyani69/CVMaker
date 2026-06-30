/**
 * Runtime validation (zod) for the CV_Document data model.
 *
 * Feature: latex-cv-optimizer (Task 8.1)
 * Requirements: 2.1 (persisted CV_Document model), 4.2 (fixed Skills categories).
 *
 * This module provides the RUNTIME counterpart to the compile-time interfaces in
 * `./cv-document.ts`. Task 8.2 (CV_Library read) uses {@link JSONResumeSchema} to
 * validate the `resume` field of a CV_Document on read, raising on schemas that
 * do not conform so an `InvalidCVDocumentError` can be surfaced (design Req 2.5).
 *
 * PARITY: every schema below mirrors the matching Pydantic model in
 * `e:/CVMaker/models.py` and the matching TS interface in `./cv-document.ts`.
 * Pydantic `Optional[...]` fields are modeled with `.optional().nullable()` because
 * Pydantic serializes unset optionals as JSON `null` (and the key may also be
 * absent). Required Pydantic fields (`Basics.name`, `Profile.url`) are required
 * here too. A compile-time `satisfies`/`Equal` cross-check at the bottom of this
 * file asserts the inferred zod types match the hand-written interfaces.
 *
 * UNKNOWN-KEY POLICY: schemas use the zod default (strip unknown keys) rather than
 * `.strict()`, so a `resume` carrying extra JSON-Resume fields not modeled in
 * models.py still validates (forward-compatible) while the recognized fields are
 * type-checked. The structural shape (types of known fields) is still enforced.
 */

import { z } from "zod";
import type {
    Location,
    Profile,
    Basics,
    Work,
    Volunteer,
    Education,
    Award,
    Certificate,
    Publication,
    Skill,
    Language,
    Interest,
    Reference,
    Project,
    JSONResume,
    SectionKind,
    SectionEntry,
    CVSection,
    Meta,
    CVDocument,
} from "./cv-document";
import { SKILL_CATEGORIES } from "./cv-document";

/* ────────────────────────────────────────────────────────────────────────────
 * Small reusable building blocks
 * ──────────────────────────────────────────────────────────────────────────── */

/** An optional, nullable string: matches Pydantic `Optional[str]` on the wire. */
const optStr = z.string().optional().nullable();
/** An optional, nullable list of strings: matches Pydantic `Optional[List[str]]`. */
const optStrArr = z.array(z.string()).optional().nullable();

/* ────────────────────────────────────────────────────────────────────────────
 * JSON Resume schema — exact mirror of models.py / cvDocument.ts
 * ──────────────────────────────────────────────────────────────────────────── */

/** Mirrors models.py `Location` (all fields Optional). */
export const LocationSchema = z.object({
    address: optStr,
    postalCode: optStr,
    city: optStr,
    countryCode: optStr,
    region: optStr,
});

/** Mirrors models.py `Profile` (`url` REQUIRED; network/username Optional). */
export const ProfileSchema = z.object({
    network: optStr,
    username: optStr,
    url: z.string(),
});

/** Mirrors models.py `Basics` (`name` REQUIRED; the rest Optional). */
export const BasicsSchema = z.object({
    name: z.string(),
    email: optStr,
    phone: optStr,
    url: optStr,
    summary: optStr,
    location: LocationSchema.optional().nullable(),
    profiles: z.array(ProfileSchema).optional().nullable(),
});

/** Mirrors models.py `Work` (all fields Optional). */
export const WorkSchema = z.object({
    name: optStr,
    position: optStr,
    url: optStr,
    startDate: optStr,
    endDate: optStr,
    summary: optStr,
    highlights: optStrArr,
});

/** Mirrors models.py `Volunteer` (all fields Optional). */
export const VolunteerSchema = z.object({
    organization: optStr,
    position: optStr,
    url: optStr,
    startDate: optStr,
    endDate: optStr,
    summary: optStr,
    highlights: optStrArr,
});

/** Mirrors models.py `Education` (all fields Optional). */
export const EducationSchema = z.object({
    institution: optStr,
    url: optStr,
    area: optStr,
    studyType: optStr,
    startDate: optStr,
    endDate: optStr,
    score: optStr,
    courses: optStrArr,
});

/** Mirrors models.py `Award` (all fields Optional). */
export const AwardSchema = z.object({
    title: optStr,
    date: optStr,
    awarder: optStr,
    summary: optStr,
});

/** Mirrors models.py `Certificate` (all fields Optional). */
export const CertificateSchema = z.object({
    name: optStr,
    date: optStr,
    issuer: optStr,
    url: optStr,
});

/** Mirrors models.py `Publication` (all fields Optional). */
export const PublicationSchema = z.object({
    name: optStr,
    publisher: optStr,
    releaseDate: optStr,
    url: optStr,
    summary: optStr,
});

/** Mirrors models.py `Skill` (all fields Optional). */
export const SkillSchema = z.object({
    name: optStr,
    level: optStr,
    keywords: optStrArr,
});

/** Mirrors models.py `Language` (all fields Optional). */
export const LanguageSchema = z.object({
    language: optStr,
    fluency: optStr,
});

/** Mirrors models.py `Interest` (all fields Optional). */
export const InterestSchema = z.object({
    name: optStr,
    keywords: optStrArr,
});

/** Mirrors models.py `Reference` (all fields Optional). */
export const ReferenceSchema = z.object({
    name: optStr,
    reference: optStr,
});

/** Mirrors models.py `Project` (all fields Optional). */
export const ProjectSchema = z.object({
    name: optStr,
    startDate: optStr,
    endDate: optStr,
    description: optStr,
    highlights: optStrArr,
    url: optStr,
    githubUrl: optStr,
    liveUrl: optStr,
    technologies: optStrArr,
    skills: optStrArr,
});

/**
 * Mirrors models.py `JSONResume` (all sections Optional). This is the schema
 * task 8.2 validates the `resume` field against on read.
 */
export const JSONResumeSchema = z.object({
    basics: BasicsSchema.optional().nullable(),
    work: z.array(WorkSchema).optional().nullable(),
    volunteer: z.array(VolunteerSchema).optional().nullable(),
    education: z.array(EducationSchema).optional().nullable(),
    awards: z.array(AwardSchema).optional().nullable(),
    certificates: z.array(CertificateSchema).optional().nullable(),
    publications: z.array(PublicationSchema).optional().nullable(),
    skills: z.array(SkillSchema).optional().nullable(),
    languages: z.array(LanguageSchema).optional().nullable(),
    interests: z.array(InterestSchema).optional().nullable(),
    references: z.array(ReferenceSchema).optional().nullable(),
    projects: z.array(ProjectSchema).optional().nullable(),
});

/* ────────────────────────────────────────────────────────────────────────────
 * Presentation ordering — CVSection / Meta / CVDocument
 * ──────────────────────────────────────────────────────────────────────────── */

/** The section kinds (built-ins + `custom`). */
export const SectionKindSchema = z.enum([
    "header",
    "skills",
    "projects",
    "experience",
    "certifications",
    "achievements",
    "other",
    "education",
    "custom",
]);

/**
 * Mirrors `SectionEntry` in cv-document.ts: a structured entry for extra/custom
 * sections. All fields optional; `items` may mix these with plain strings.
 */
export const SectionEntrySchema = z.object({
    id: z.string().optional(),
    heading: z.string().optional(),
    subheading: z.string().optional(),
    link: z.object({ label: z.string(), url: z.string() }).optional(),
    date: z.string().optional(),
    bullets: z.array(z.string()).optional(),
    tech: z.string().optional(),
});

/** Mirrors `CVSection` in cv-document.ts. */
export const CVSectionSchema = z.object({
    id: z.string(),
    kind: SectionKindSchema,
    order: z.number().int(),
    visible: z.boolean(),
    title: z.string().optional(),
    items: z.array(z.union([z.string(), SectionEntrySchema])).optional(),
});

/** Mirrors `Meta` in cv-document.ts. `updatedAt` is an ISO-8601 string. */
export const MetaSchema = z.object({
    id: z.string(),
    name: z.string(),
    updatedAt: z.string(),
});

/**
 * Mirrors `CVDocument` in cv-document.ts: the persisted superset of JSONResume
 * plus the ordered render plan and library metadata.
 */
export const CVDocumentSchema = z.object({
    resume: JSONResumeSchema,
    sections: z.array(CVSectionSchema),
    meta: MetaSchema,
});

/* ────────────────────────────────────────────────────────────────────────────
 * Validation helpers used by task 8.2 (CV_Library read)
 * ──────────────────────────────────────────────────────────────────────────── */

/**
 * Parse and validate an unknown value as a {@link JSONResume}. Throws a
 * `ZodError` on failure (task 8.2 catches this and raises
 * `InvalidCVDocumentError` naming the offending file).
 */
export function parseJSONResume(value: unknown): JSONResume {
    return JSONResumeSchema.parse(value) as JSONResume;
}

/**
 * Non-throwing validation of a {@link JSONResume}. Returns a zod
 * `SafeParseReturnType` so callers can branch on `.success` and surface
 * `.error.issues` without try/catch.
 */
export function safeParseJSONResume(value: unknown) {
    return JSONResumeSchema.safeParse(value);
}

/**
 * Parse and validate an unknown value as a full {@link CVDocument}. Throws a
 * `ZodError` on failure.
 */
export function parseCVDocument(value: unknown): CVDocument {
    return CVDocumentSchema.parse(value) as CVDocument;
}

/**
 * Non-throwing validation of a full {@link CVDocument}.
 */
export function safeParseCVDocument(value: unknown) {
    return CVDocumentSchema.safeParse(value);
}

/* ────────────────────────────────────────────────────────────────────────────
 * Compile-time parity guard
 *
 * These type-level assertions fail `tsc` if a zod schema ever drifts from its
 * hand-written interface in cvDocument.ts (field added/removed/retyped). They
 * emit no runtime code. `Equal`/`Expect` is the standard structural-equality
 * trick used by type-test libraries.
 * ──────────────────────────────────────────────────────────────────────────── */

type Equal<X, Y> =
    (<T>() => T extends X ? 1 : 2) extends <T>() => T extends Y ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

// One assertion per schema ↔ interface pair. If any drifts, `tsc` errors here.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
type _Checks = [
    Expect<Equal<z.infer<typeof LocationSchema>, Location>>,
    Expect<Equal<z.infer<typeof ProfileSchema>, Profile>>,
    Expect<Equal<z.infer<typeof BasicsSchema>, Basics>>,
    Expect<Equal<z.infer<typeof WorkSchema>, Work>>,
    Expect<Equal<z.infer<typeof VolunteerSchema>, Volunteer>>,
    Expect<Equal<z.infer<typeof EducationSchema>, Education>>,
    Expect<Equal<z.infer<typeof AwardSchema>, Award>>,
    Expect<Equal<z.infer<typeof CertificateSchema>, Certificate>>,
    Expect<Equal<z.infer<typeof PublicationSchema>, Publication>>,
    Expect<Equal<z.infer<typeof SkillSchema>, Skill>>,
    Expect<Equal<z.infer<typeof LanguageSchema>, Language>>,
    Expect<Equal<z.infer<typeof InterestSchema>, Interest>>,
    Expect<Equal<z.infer<typeof ReferenceSchema>, Reference>>,
    Expect<Equal<z.infer<typeof ProjectSchema>, Project>>,
    Expect<Equal<z.infer<typeof JSONResumeSchema>, JSONResume>>,
    Expect<Equal<z.infer<typeof SectionKindSchema>, SectionKind>>,
    Expect<Equal<z.infer<typeof SectionEntrySchema>, SectionEntry>>,
    Expect<Equal<z.infer<typeof CVSectionSchema>, CVSection>>,
    Expect<Equal<z.infer<typeof MetaSchema>, Meta>>,
    Expect<Equal<z.infer<typeof CVDocumentSchema>, CVDocument>>
];

/**
 * Re-export the fixed Skills categories so callers validating/normalizing the
 * Skills section have the canonical category list alongside the schemas (Req 4.2).
 */
export { SKILL_CATEGORIES };
