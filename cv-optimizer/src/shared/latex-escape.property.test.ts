/**
 * Property-based tests for the LaTeX escaping/unescaping utilities.
 *
 * Feature: latex-cv-optimizer
 * Property 8: LaTeX escaping is safe and reversible.
 *
 * For any user-supplied string, escaping it produces output containing no
 * unescaped LaTeX special characters, and unescaping the result recovers the
 * original string.
 *
 * Validates: Requirements 3.3, 3.4
 */

import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { escapeLatex, unescapeLatex, escapeLatexUrl } from './latex-escape';

/** The LaTeX special characters that must never appear unescaped in output. */
const SPECIAL_CHARS = ['&', '%', '$', '#', '_', '{', '}', '~', '^', '\\'];

/**
 * The full set of escape tokens that {@link escapeLatex} can emit, ordered
 * longest-first so a left-to-right strip consumes multi-character control
 * sequences (e.g. `\textbackslash{}`) before single-character escapes.
 */
const ESCAPE_TOKENS = [
    '\\textbackslash{}',
    '\\textasciitilde{}',
    '\\textasciicircum{}',
    '\\&',
    '\\%',
    '\\$',
    '\\#',
    '\\_',
    '\\{',
    '\\}',
].sort((a, b) => b.length - a.length);

/**
 * Remove every known escape token from `escaped`, scanning left-to-right with
 * a longest-match rule. Whatever LaTeX special characters remain afterwards are
 * "bare" / unescaped specials, which the safety property forbids.
 */
function stripEscapeTokens(escaped: string): string {
    let out = '';
    let i = 0;
    while (i < escaped.length) {
        let matched = false;
        for (const token of ESCAPE_TOKENS) {
            if (escaped.startsWith(token, i)) {
                i += token.length;
                matched = true;
                break;
            }
        }
        if (!matched) {
            out += escaped[i];
            i += 1;
        }
    }
    return out;
}

describe('Feature: latex-cv-optimizer, Property 8: LaTeX escaping is safe and reversible', () => {
    it('round-trips any string: unescapeLatex(escapeLatex(s)) === s', () => {
        fc.assert(
            fc.property(fc.string(), (s) => {
                expect(unescapeLatex(escapeLatex(s))).toBe(s);
            }),
            { numRuns: 100 },
        );
    });

    it('round-trips strings that already contain control-sequence text', () => {
        // Bias the generator toward LaTeX-significant fragments so we exercise
        // inputs like "\textbackslash{}", "\&", "100%", "a_b", "$x$", "R&D".
        const fragment = fc.constantFrom(
            '\\textbackslash{}',
            '\\textasciitilde{}',
            '\\textasciicircum{}',
            '\\&',
            '\\%',
            '\\#',
            '\\_',
            '\\{',
            '\\}',
            '&',
            '%',
            '$',
            '#',
            '_',
            '{',
            '}',
            '~',
            '^',
            '\\',
            'C# & .NET (50%)',
            'R&D',
            'a_b',
            '$x$',
            'plain text',
        );
        const trickyString = fc.array(fragment, { maxLength: 12 }).map((parts) => parts.join(''));

        fc.assert(
            fc.property(trickyString, (s) => {
                expect(unescapeLatex(escapeLatex(s))).toBe(s);
            }),
            { numRuns: 100 },
        );
    });

    it('escapeLatex output contains no unescaped LaTeX special characters', () => {
        fc.assert(
            fc.property(fc.string(), (s) => {
                const escaped = escapeLatex(s);
                const residual = stripEscapeTokens(escaped);
                for (const special of SPECIAL_CHARS) {
                    expect(residual.includes(special)).toBe(false);
                }
            }),
            { numRuns: 100 },
        );
    });

    it('escapeLatexUrl protects backslash, #, and % while preserving other characters', () => {
        fc.assert(
            fc.property(fc.string(), (s) => {
                const escaped = escapeLatexUrl(s);

                // No bare backslash, #, or % survives once their escape tokens
                // are stripped.
                const residual = escaped
                    .split('\\textbackslash{}').join('')
                    .split('\\#').join('')
                    .split('\\%').join('');
                expect(residual.includes('\\')).toBe(false);
                expect(residual.includes('#')).toBe(false);
                expect(residual.includes('%')).toBe(false);

                // Characters other than \, #, % are preserved verbatim and in
                // order: dropping the three protected characters from both the
                // raw and escaped (token-stripped) strings must agree.
                const drop = (t: string) =>
                    [...t].filter((c) => c !== '\\' && c !== '#' && c !== '%').join('');
                expect(drop(residual)).toBe(drop(s));
            }),
            { numRuns: 100 },
        );
    });
});
