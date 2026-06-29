/**
 * LaTeX escaping / unescaping utilities.
 *
 * This is a **self-contained, dependency-free, framework-agnostic** module so
 * it can be imported by the Electron main-process LaTeX_Renderer and the React
 * renderer alike, and unit/property-tested in complete isolation.
 *
 * All user-supplied values must be LaTeX-escaped before they are inserted into
 * the parameterized `base_cv_template.tex`. Content such as `C# & .NET (50%)`,
 * `R&D`, `a_b`, `100%`, or `$x$` would otherwise break the XeLaTeX compile or
 * silently change the rendered output (Requirements 3.3, 3.4).
 *
 * Every function in this module is **pure**: no side effects, output depends
 * only on input. {@link escapeLatex} and {@link unescapeLatex} form a faithful
 * round-trip — `unescapeLatex(escapeLatex(s)) === s` for *any* string `s`,
 * including strings that already contain literal control-sequence text such as
 * `"\textbackslash{}"` (Design Property 8).
 *
 * @module shared/latex-escape
 */

/**
 * Ordered list of `[specialChar, escapedReplacement]` pairs.
 *
 * The backslash entry is listed first to document the "escape backslash first"
 * rule from the design. Correctness does not actually depend on this ordering
 * because {@link escapeLatex} makes a single left-to-right pass over the
 * *input* characters and emits replacement text directly to the output, so the
 * braces and backslashes introduced by replacements like `\textbackslash{}`
 * are never re-scanned or re-escaped. The ordering is kept for clarity and to
 * match the design's stated rule.
 */
const ESCAPE_PAIRS: ReadonlyArray<readonly [string, string]> = [
    ['\\', '\\textbackslash{}'],
    ['&', '\\&'],
    ['%', '\\%'],
    ['$', '\\$'],
    ['#', '\\#'],
    ['_', '\\_'],
    ['{', '\\{'],
    ['}', '\\}'],
    ['~', '\\textasciitilde{}'],
    ['^', '\\textasciicircum{}'],
];

/** Lookup map from a single special character to its escaped replacement. */
const ESCAPE_MAP: Readonly<Record<string, string>> = Object.fromEntries(ESCAPE_PAIRS);

/**
 * Decoding tokens for {@link unescapeLatex}, sorted by escaped length in
 * descending order so a longest-match scan is unambiguous.
 *
 * The multi-character control-sequence replacements (`\textbackslash{}`,
 * `\textasciitilde{}`, `\textasciicircum{}`) MUST be matched before the
 * single-character escapes (`\{`, `\}`, ...) so that, for example, the `{` and
 * `}` inside `\textbackslash{}` are consumed as part of that token rather than
 * being mistaken for an escaped brace. This ordering is what guarantees true
 * invertibility even when the original input contained literal sequences like
 * `"\textbackslash{}"`.
 */
const UNESCAPE_TOKENS: ReadonlyArray<readonly [string, string]> = [...ESCAPE_PAIRS]
    .map(([raw, escaped]) => [escaped, raw] as const)
    .sort((a, b) => b[0].length - a[0].length);

/**
 * Escape a user-supplied string for safe insertion into a LaTeX document body.
 *
 * Maps each LaTeX special character to its escaped form:
 *
 * ```
 * \  -> \textbackslash{}      &  -> \&        %  -> \%
 * $  -> \$                     #  -> \#        _  -> \_
 * {  -> \{                     }  -> \}        ~  -> \textasciitilde{}
 * ^  -> \textasciicircum{}
 * ```
 *
 * The implementation scans the input once and writes each character's
 * replacement (or the character itself) to the output. Because replacement
 * text is emitted directly and never re-scanned, backslashes are effectively
 * escaped first and the braces/backslashes inside replacements are never
 * double-escaped.
 *
 * @param input - The raw, user-supplied string.
 * @returns The LaTeX-escaped string, containing no unescaped special characters.
 */
export function escapeLatex(input: string): string {
    let out = '';
    for (const ch of input) {
        out += ESCAPE_MAP[ch] ?? ch;
    }
    return out;
}

/**
 * Reverse {@link escapeLatex}, recovering the original string exactly.
 *
 * Performs a single left-to-right, longest-match scan: at each backslash it
 * matches the longest known escape token and emits the original character;
 * all other characters (and any backslash that does not begin a known token)
 * are copied through verbatim.
 *
 * For any string `s`, `unescapeLatex(escapeLatex(s)) === s` (Property 8).
 *
 * @param input - A string previously produced by {@link escapeLatex}.
 * @returns The original, unescaped string.
 */
export function unescapeLatex(input: string): string {
    let out = '';
    let i = 0;
    while (i < input.length) {
        if (input[i] === '\\') {
            let matched = false;
            for (const [escaped, raw] of UNESCAPE_TOKENS) {
                if (input.startsWith(escaped, i)) {
                    out += raw;
                    i += escaped.length;
                    matched = true;
                    break;
                }
            }
            if (!matched) {
                // A lone backslash that is not part of a known token: copy verbatim.
                out += input[i];
                i += 1;
            }
        } else {
            out += input[i];
            i += 1;
        }
    }
    return out;
}

/**
 * Escape a URL for use as the target of `\href{...}{...}`.
 *
 * URLs must NOT be run through the full {@link escapeLatex} mapping, which
 * would mangle legitimate address characters (`~`, `_`, `%`-encoded octets,
 * etc.) by turning them into control sequences and breaking the link. Instead,
 * only the characters that would actually break an `\href` target are
 * protected:
 *
 * ```
 * \  -> \textbackslash{}      #  -> \#        %  -> \%
 * ```
 *
 * `%` and `#` are LaTeX-special (comment start and parameter marker) and a raw
 * `\` would start an unintended control sequence inside the argument. Every
 * other character in the address is preserved exactly so the link still works.
 *
 * NOTE: this transform is intentionally **not** the inverse-able round-trip
 * that {@link escapeLatex}/{@link unescapeLatex} provide. URLs are treated as
 * already-encoded addresses; there is no `unescapeLatexUrl` because the raw URL
 * is what the caller already holds. Order matters here too: backslashes are
 * handled first so the `\#`/`\%` we introduce are not themselves re-escaped.
 *
 * @param input - The raw URL / `\href` target.
 * @returns The URL with `\`, `#`, and `%` escaped for LaTeX, otherwise unchanged.
 */
export function escapeLatexUrl(input: string): string {
    let out = '';
    for (const ch of input) {
        if (ch === '\\') {
            out += '\\textbackslash{}';
        } else if (ch === '#') {
            out += '\\#';
        } else if (ch === '%') {
            out += '\\%';
        } else {
            out += ch;
        }
    }
    return out;
}
