/**
 * LaTeX escaping / unescaping utilities for the LaTeX_Renderer.
 *
 * The canonical, framework-agnostic implementation lives in
 * {@link module:shared/latex-escape} so it can be shared by the Electron
 * main-process renderer and the React renderer, and property-tested in
 * isolation. This module re-exports it to preserve the
 * `main/latex/escape` import path used elsewhere in the main process.
 *
 * @module main/latex/escape
 */

export { escapeLatex, unescapeLatex, escapeLatexUrl } from '../../shared/latex-escape';
