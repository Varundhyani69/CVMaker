/**
 * Two-pane CV_Builder (Task 10.1).
 *
 * Feature: latex-cv-optimizer. Requirements: 3.1, 6.1, 6.5.
 *
 * The CV_Builder is the authoritative owner of the live, in-memory CV_Document.
 * It composes the two-pane layout required by Req 3.1:
 *
 *   ┌──────────────┬───────────────────┐
 *   │  FormPane    │   PreviewPane     │
 *   │ (left, edit) │ (right, preview)  │
 *   └──────────────┴───────────────────┘
 *
 * State lives here (via {@link useCVDocument}) and flows down to both panes, so
 * edits made in the left pane immediately update the shared model the right pane
 * reads. Subsequent tasks attach to this same controller: field editing by path
 * (10.2), section editors (10.4), add/remove/reorder (10.6), and the debounced
 * live PDF preview + export (10.9).
 *
 * A small toolbar above the form pane brings the JD_Optimizer's "Import from
 * PDF" flow to the builder (Req 6.1): the user uploads a current-CV PDF, the
 * local Agent_Service extracts + structures it, and the result REPLACES the
 * builder's document (sections + resume) via `controller.load`, so the form
 * fields populate and the live preview re-renders. Import lifecycle/state lives
 * in {@link usePdfImport}; failures surface inline (Req 6.5).
 *
 * @module renderer/components/CVBuilder
 */

import type { CVDocument } from "../../../shared/cv-document";
import { useCVDocument, type CVDocumentController } from "../state/useCVDocument";
import { usePdfImport } from "../state/usePdfImport";
import { ExtractProgressIndicator } from "./ExtractProgressIndicator";
import { FormPane } from "./FormPane";
import { PreviewPane } from "./PreviewPane";

/** Props for {@link CVBuilder}. */
export interface CVBuilderProps {
    /**
     * The shared CV_Document controller, owned by the app shell so the Sessions
     * panel can load/replace the document. When omitted, the builder owns its own
     * controller (seeded from `initialDocument` or a fresh empty document) — kept
     * for standalone use/tests.
     */
    controller?: CVDocumentController;
    /**
     * Optional initial document (e.g. a CV loaded from the CV_Library). Only used
     * when `controller` is not supplied. Defaults to a fresh, empty, render-ready
     * CV_Document.
     */
    initialDocument?: CVDocument;
}

/**
 * The two-pane CV_Builder shell: a left editable {@link FormPane} (with a PDF
 * import toolbar) and a right {@link PreviewPane}, sharing one authoritative
 * in-memory CV_Document.
 */
export function CVBuilder({ controller, initialDocument }: CVBuilderProps): React.JSX.Element {
    // A standalone fallback controller for when the shell does not supply one.
    // Hooks must run unconditionally, so always create it and prefer the prop.
    const ownController = useCVDocument(initialDocument);
    const active = controller ?? ownController;

    return (
        <div
            style={{
                display: "grid",
                gridTemplateColumns: "minmax(320px, 420px) 1fr",
                height: "100%",
                minHeight: 0,
            }}
        >
            <div
                style={{
                    display: "flex",
                    flexDirection: "column",
                    minHeight: 0,
                    borderRight: "1px solid #e4e7ec",
                }}
            >
                <ImportToolbar controller={active} />
                <div style={{ flex: 1, minHeight: 0 }}>
                    <FormPane controller={active} />
                </div>
            </div>
            <PreviewPane document={active.document} />
        </div>
    );
}

/**
 * Toolbar above the form pane offering "Import from PDF" (Req 6.1). On success it
 * REPLACES the builder's current document so the form repopulates and the preview
 * re-renders; on failure it shows an inline error banner (Req 6.5). The button is
 * disabled while an import is in flight, and a determinate progress indicator
 * (with an indeterminate fallback) is shown during extraction.
 */
function ImportToolbar({ controller }: { controller: CVDocumentController }): React.JSX.Element {
    const { importing, progress, elapsedSeconds, error, importedName, importFromPdf } =
        usePdfImport();

    const handleImport = (): void => {
        // Importing REPLACES the current document (sections + resume) so the form
        // fields populate and the live preview re-renders (Req 3.1).
        void importFromPdf((doc) => controller.load(doc));
    };

    return (
        <div style={toolbarStyle}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.6rem" }}>
                <button
                    type="button"
                    style={importButtonStyle(importing)}
                    onClick={handleImport}
                    disabled={importing}
                >
                    {importing ? "Importing…" : "Import from PDF"}
                </button>
                <span style={toolbarHintStyle}>
                    Upload a current CV PDF to fill the builder.
                </span>
            </div>

            {importing && (
                <ExtractProgressIndicator progress={progress} elapsedSeconds={elapsedSeconds} />
            )}

            {error && (
                <div role="alert" style={errorBannerStyle}>
                    {error}
                </div>
            )}

            {!importing && !error && importedName && (
                <div role="status" style={successBannerStyle}>
                    Imported <strong>{importedName}</strong>
                </div>
            )}
        </div>
    );
}

/* ── Local presentation styles (consistent with the form pane header) ────────── */

const toolbarStyle: React.CSSProperties = {
    padding: "0.6rem 1rem",
    borderBottom: "1px solid #e4e7ec",
    background: "#ffffff",
};

const toolbarHintStyle: React.CSSProperties = {
    fontSize: "0.78rem",
    color: "#98a2b3",
};

function importButtonStyle(importing: boolean): React.CSSProperties {
    return {
        padding: "0.4rem 0.85rem",
        border: "1px solid #6941c6",
        borderRadius: 6,
        background: importing ? "#f4f0fb" : "#6941c6",
        color: importing ? "#6941c6" : "#ffffff",
        fontSize: "0.82rem",
        fontWeight: 600,
        cursor: importing ? "not-allowed" : "pointer",
        opacity: importing ? 0.8 : 1,
        whiteSpace: "nowrap",
    };
}

const errorBannerStyle: React.CSSProperties = {
    marginTop: "0.6rem",
    padding: "0.6rem 0.75rem",
    background: "#fef3f2",
    border: "1px solid #fecdca",
    borderRadius: 6,
    color: "#b42318",
    fontSize: "0.85rem",
};

const successBannerStyle: React.CSSProperties = {
    marginTop: "0.6rem",
    padding: "0.6rem 0.75rem",
    background: "#ecfdf3",
    border: "1px solid #abefc6",
    borderRadius: 6,
    color: "#067647",
    fontSize: "0.85rem",
};
