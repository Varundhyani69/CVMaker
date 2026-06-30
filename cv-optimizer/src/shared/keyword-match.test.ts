/**
 * Unit tests for the deterministic JD ↔ CV keyword matcher.
 *
 * Feature: latex-cv-optimizer (JD keyword optimization). These pin down the
 * pure logic the Keyword-match panel relies on: JD keyword extraction (with
 * aliases, boundaries, and frequency), resume coverage, the match report, and
 * the honesty-gated deterministic insertion.
 */

import { describe, it, expect } from "vitest";

import type { JSONResume } from "./cv-document";
import {
    addKeywordsToResume,
    computeKeywordMatch,
    extractJdKeywords,
    extractResumeKeywords,
} from "./keyword-match";

describe("extractJdKeywords", () => {
    it("detects known keywords and their aliases", () => {
        const jd = "We need React and TypeScript, plus Node.js and Postgres experience.";
        const displays = extractJdKeywords(jd).map((k) => k.display);
        expect(displays).toContain("React.js");
        expect(displays).toContain("TypeScript");
        expect(displays).toContain("Node.js");
        expect(displays).toContain("PostgreSQL");
    });

    it("respects word boundaries (no false positives inside larger words)", () => {
        // "react" must not match inside "reactive"; "java" not inside "javascript".
        const jd = "A reactive system written in JavaScript.";
        const displays = extractJdKeywords(jd).map((k) => k.display);
        expect(displays).not.toContain("React.js");
        expect(displays).toContain("JavaScript");
        expect(displays).not.toContain("Java");
    });

    it("does not match 'js' inside 'node.js'", () => {
        const displays = extractJdKeywords("Backend in Node.js only.").map((k) => k.display);
        expect(displays).toContain("Node.js");
        expect(displays).not.toContain("JavaScript");
    });

    it("counts frequency and sorts by it (descending)", () => {
        const jd = "Docker, Docker, Docker. Also some Redis.";
        const found = extractJdKeywords(jd);
        const docker = found.find((k) => k.display === "Docker");
        const redis = found.find((k) => k.display === "Redis");
        expect(docker?.frequency).toBe(3);
        expect(redis?.frequency).toBe(1);
        // Docker (freq 3) sorts before Redis (freq 1).
        expect(found.findIndex((k) => k.display === "Docker")).toBeLessThan(
            found.findIndex((k) => k.display === "Redis")
        );
    });

    it("returns nothing for empty/keyword-less JD text", () => {
        expect(extractJdKeywords("")).toEqual([]);
        expect(extractJdKeywords("   ")).toEqual([]);
        expect(extractJdKeywords("We value teamwork and curiosity.")).toEqual([]);
    });
});

describe("extractResumeKeywords", () => {
    it("collects keywords across skills, projects, and work", () => {
        const resume: JSONResume = {
            skills: [{ name: "Languages", keywords: ["JavaScript", "Java"] }],
            projects: [{ name: "X", technologies: ["React.js", "MongoDB"] }],
            work: [{ position: "Intern", highlights: ["Built REST APIs with Express"] }],
        };
        const present = extractResumeKeywords(resume);
        expect(present.has("JavaScript")).toBe(true);
        expect(present.has("React.js")).toBe(true);
        expect(present.has("MongoDB")).toBe(true);
        expect(present.has("Express.js")).toBe(true);
        expect(present.has("REST API Design")).toBe(true);
    });

    it("returns an empty set for a null/empty resume", () => {
        expect(extractResumeKeywords(null).size).toBe(0);
        expect(extractResumeKeywords({}).size).toBe(0);
    });
});

describe("computeKeywordMatch", () => {
    // Mirrors the real scenario: a JS/React CV against a Go/TS/Kafka JD.
    const resume: JSONResume = {
        skills: [
            { name: "Languages", keywords: ["JavaScript", "Java"] },
            { name: "Frontend", keywords: ["React.js"] },
        ],
    };
    const jd =
        "Looking for Go and TypeScript engineers. Kafka and Prometheus a plus. " +
        "Frontend uses React and Zustand.";

    it("partitions JD keywords into matched and missing", () => {
        const report = computeKeywordMatch(jd, resume);
        const matched = report.matched.map((k) => k.display);
        const missing = report.missing.map((k) => k.display);
        expect(matched).toContain("React.js");
        expect(missing).toContain("Go");
        expect(missing).toContain("TypeScript");
        expect(missing).toContain("Kafka");
        expect(missing).toContain("Prometheus");
        expect(missing).toContain("Zustand");
    });

    it("scores coverage as an integer percentage", () => {
        const report = computeKeywordMatch(jd, resume);
        expect(report.total).toBe(report.matched.length + report.missing.length);
        expect(report.score).toBe(Math.round((report.matched.length / report.total) * 100));
        expect(report.score).toBeGreaterThanOrEqual(0);
        expect(report.score).toBeLessThanOrEqual(100);
    });

    it("returns score 0 / empty when the JD has no recognized keywords", () => {
        const report = computeKeywordMatch("We value passion and grit.", resume);
        expect(report).toEqual({ score: 0, matched: [], missing: [], total: 0 });
    });

    it("reaches 100% when the CV covers every JD keyword", () => {
        const full: JSONResume = {
            skills: [{ name: "Languages", keywords: ["Go", "TypeScript", "Kafka", "Prometheus", "Zustand"] }],
            projects: [{ name: "p", technologies: ["React.js"] }],
        };
        expect(computeKeywordMatch(jd, full).score).toBe(100);
    });
});

describe("addKeywordsToResume", () => {
    it("inserts keywords into their dictionary category, creating rows as needed", () => {
        const resume: JSONResume = {
            skills: [{ name: "Languages", keywords: ["JavaScript"] }],
        };
        const next = addKeywordsToResume(resume, ["Go", "TypeScript", "Kafka"]);
        const languages = next.skills?.find((s) => s.name === "Languages");
        const tools = next.skills?.find((s) => s.name === "Tools & Platforms");
        // Go + TypeScript join the existing Languages row.
        expect(languages?.keywords).toContain("JavaScript");
        expect(languages?.keywords).toContain("Go");
        expect(languages?.keywords).toContain("TypeScript");
        // Kafka creates a new Tools & Platforms row.
        expect(tools?.keywords).toEqual(["Kafka"]);
    });

    it("is idempotent and case-insensitively de-duplicates", () => {
        const resume: JSONResume = { skills: [{ name: "Languages", keywords: ["go"] }] };
        const next = addKeywordsToResume(resume, ["Go"]);
        const languages = next.skills?.find((s) => s.name === "Languages");
        expect(languages?.keywords).toEqual(["go"]);
    });

    it("ignores unknown displays and never mutates the input", () => {
        const resume: JSONResume = { skills: [{ name: "Languages", keywords: ["Java"] }] };
        const frozen = JSON.stringify(resume);
        const next = addKeywordsToResume(resume, ["NotARealSkill"]);
        // Input untouched.
        expect(JSON.stringify(resume)).toBe(frozen);
        // Unknown skill not added anywhere.
        const allKeywords = (next.skills ?? []).flatMap((s) => s.keywords ?? []);
        expect(allKeywords).not.toContain("NotARealSkill");
    });

    it("returns the same resume for an empty additions list", () => {
        const resume: JSONResume = { skills: [{ name: "Languages", keywords: ["Java"] }] };
        expect(addKeywordsToResume(resume, [])).toBe(resume);
    });

    it("raises the match score after inserting owned keywords", () => {
        const resume: JSONResume = { skills: [{ name: "Frontend", keywords: ["React.js"] }] };
        const jd = "Go and TypeScript required.";
        const before = computeKeywordMatch(jd, resume).score;
        const after = computeKeywordMatch(jd, addKeywordsToResume(resume, ["Go", "TypeScript"])).score;
        expect(after).toBeGreaterThan(before);
        expect(after).toBe(100);
    });
});
