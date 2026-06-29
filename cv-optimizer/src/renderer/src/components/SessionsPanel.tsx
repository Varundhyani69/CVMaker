/**
 * Sessions + storage-location panel (Feature 4).
 *
 * Feature: latex-cv-optimizer. Requirements: 2.x (CV_Library persistence).
 *
 * A left drawer that manages saved CV sessions through the secure `window.api`
 * bridge (no direct node/electron access):
 *   - lists saved sessions via `library.list()` (name + updated time);
 *   - opens a session (`library.read(id)` → `controller.load`);
 *   - creates a NEW session seeded with reference data (`mockCVDocument()`),
 *     sets it current, and writes it (`library.write`);
 *   - saves the current session (`library.write(currentDoc)`);
 *   - deletes a session (`library.delete(id)`) and refreshes;
 *   - shows the storage folder (`settings.getLibraryDir()`) and switches it
 *     (`settings.chooseLibraryDir()`), refreshing the list from the new folder.
 *
 * The list ordering / labelling lives in the pure {@link toSessionListItems}
 * view-model; this component only wires it to the IPC bridge and React state.
 *
 * @module renderer/components/SessionsPanel
 */

import { useCallback, useEffect, useState } from "react";

import { mockCVDocument } from "../../../shared/cv-document";
import type { CVDocumentController } from "../state/useCVDocument";
import { toSessionListItems } from "../state/sessionsView";
import type { LibraryEntry } from "../../../shared/ipc";

/** Props for {@link SessionsPanel}. */
export interface SessionsPanelProps {
    /** The shared CV_Document controller owned by the app shell. */
    controller: CVDocumentController;
    /** Close the panel (header toggle). */
    onClose: () => void;
}

/** A small transient status line shown under the actions. */
type Status = { kind: "idle" } | { kind: "busy"; message: string } | { kind: "error"; message: string };

/** The Sessions + storage-location drawer. */
export function SessionsPanel({ controller, onClose }: SessionsPanelProps): React.JSX.Element {
    const [entries, setEntries] = useState<LibraryEntry[]>([]);
    const [libraryDir, setLibraryDir] = useState<string>("");
    const [status, setStatus] = useState<Status>({ kind: "idle" });

    const currentId = controller.document.meta.id;
    const items = toSessionListItems(entries, currentId);

    /** Refresh the saved-session list (and surface failures). */
    const refresh = useCallback(async (): Promise<void> => {
        if (!window.api?.library?.list) {
            return;
        }
        try {
            const list = await window.api.library.list();
            setEntries(list);
        } catch (error: unknown) {
            setStatus({ kind: "error", message: messageOf(error) });
        }
    }, []);

    // Initial load: the saved sessions + the configured storage folder.
    useEffect(() => {
        void refresh();
        if (window.api?.settings?.getLibraryDir) {
            window.api.settings
                .getLibraryDir()
                .then(setLibraryDir)
                .catch((error: unknown) => setStatus({ kind: "error", message: messageOf(error) }));
        }
    }, [refresh]);

    /** Create a new, reference-seeded session and make it current. */
    const handleNew = async (): Promise<void> => {
        const doc = mockCVDocument();
        controller.load(doc);
        if (!window.api?.library?.write) {
            return;
        }
        setStatus({ kind: "busy", message: "Creating session…" });
        try {
            await window.api.library.write(doc);
            await refresh();
            setStatus({ kind: "idle" });
        } catch (error: unknown) {
            setStatus({ kind: "error", message: messageOf(error) });
        }
    };

    /** Open a saved session into the builder. */
    const handleOpen = async (id: string): Promise<void> => {
        if (!window.api?.library?.read) {
            return;
        }
        setStatus({ kind: "busy", message: "Opening session…" });
        try {
            const doc = await window.api.library.read(id);
            controller.load(doc);
            setStatus({ kind: "idle" });
        } catch (error: unknown) {
            setStatus({ kind: "error", message: messageOf(error) });
        }
    };

    /** Save the currently-open document to the library. */
    const handleSave = async (): Promise<void> => {
        if (!window.api?.library?.write) {
            return;
        }
        setStatus({ kind: "busy", message: "Saving…" });
        try {
            await window.api.library.write(controller.document);
            await refresh();
            setStatus({ kind: "idle" });
        } catch (error: unknown) {
            setStatus({ kind: "error", message: messageOf(error) });
        }
    };

    /** Delete a saved session, refreshing the list afterwards. */
    const handleDelete = async (id: string): Promise<void> => {
        if (!window.api?.library?.delete) {
            return;
        }
        setStatus({ kind: "busy", message: "Deleting…" });
        try {
            await window.api.library.delete(id);
            await refresh();
            // Deleting the open session is allowed: it stays in memory (now unsaved)
            // so the user does not lose their working copy.
            setStatus({ kind: "idle" });
        } catch (error: unknown) {
            setStatus({ kind: "error", message: messageOf(error) });
        }
    };

    /** Switch the storage folder and refresh the list from the new location. */
    const handleChangeFolder = async (): Promise<void> => {
        if (!window.api?.settings?.chooseLibraryDir) {
            return;
        }
        setStatus({ kind: "busy", message: "Choosing folder…" });
        try {
            const dir = await window.api.settings.chooseLibraryDir();
            if (dir) {
                setLibraryDir(dir);
                await refresh();
            }
            setStatus({ kind: "idle" });
        } catch (error: unknown) {
            setStatus({ kind: "error", message: messageOf(error) });
        }
    };

    const busy = status.kind === "busy";

    return (
        <aside aria-label="Sessions" style={panelStyle}>
            <div style={panelHeaderStyle}>
                <span style={{ fontWeight: 700, color: "#101828" }}>Sessions</span>
                <button type="button" style={ghostButtonStyle} onClick={onClose} aria-label="Close sessions panel">
                    ✕
                </button>
            </div>

            <div style={actionsRowStyle}>
                <button type="button" style={primaryButtonStyle} disabled={busy} onClick={() => void handleNew()}>
                    + New session
                </button>
                <button type="button" style={secondaryButtonStyle} disabled={busy} onClick={() => void handleSave()}>
                    Save current
                </button>
            </div>

            {status.kind === "error" && (
                <div role="alert" style={errorStyle}>
                    {status.message}
                </div>
            )}
            {status.kind === "busy" && (
                <div role="status" style={busyStyle}>
                    {status.message}
                </div>
            )}

            <div style={listStyle}>
                {items.length === 0 ? (
                    <p style={emptyStyle}>No saved sessions yet. Create one with “New session”.</p>
                ) : (
                    items.map((item) => (
                        <div
                            key={item.id}
                            style={{
                                ...sessionRowStyle,
                                borderColor: item.isCurrent ? "#b692f6" : "#e4e7ec",
                                background: item.isCurrent ? "#f9f5ff" : "#fff",
                            }}
                        >
                            <button
                                type="button"
                                style={sessionOpenStyle}
                                disabled={busy}
                                onClick={() => void handleOpen(item.id)}
                                title="Open this session"
                            >
                                <span style={{ fontWeight: 600, color: "#101828" }}>
                                    {item.name}
                                    {item.isCurrent && <span style={currentTagStyle}>open</span>}
                                </span>
                                <span style={{ fontSize: "0.72rem", color: "#98a2b3" }}>
                                    Updated {item.updatedLabel}
                                </span>
                            </button>
                            <button
                                type="button"
                                style={deleteButtonStyle}
                                disabled={busy}
                                aria-label={`Delete session ${item.name}`}
                                title="Delete session"
                                onClick={() => void handleDelete(item.id)}
                            >
                                Delete
                            </button>
                        </div>
                    ))
                )}
            </div>

            <div style={storageStyle}>
                <span style={{ fontSize: "0.72rem", fontWeight: 700, color: "#475467" }}>Storage folder</span>
                <code style={folderStyle} title={libraryDir}>
                    {libraryDir || "—"}
                </code>
                <button
                    type="button"
                    style={secondaryButtonStyle}
                    disabled={busy}
                    onClick={() => void handleChangeFolder()}
                >
                    Change folder…
                </button>
            </div>
        </aside>
    );
}

/** Extract a readable message from an unknown thrown value. */
function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

/* ── styles ──────────────────────────────────────────────────────────────── */

const panelStyle: React.CSSProperties = {
    display: "flex",
    flexDirection: "column",
    width: 320,
    minWidth: 320,
    height: "100%",
    minHeight: 0,
    background: "#ffffff",
    borderRight: "1px solid #e4e7ec",
};

const panelHeaderStyle: React.CSSProperties = {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "0.75rem 1rem",
    borderBottom: "1px solid #e4e7ec",
};

const actionsRowStyle: React.CSSProperties = {
    display: "flex",
    gap: "0.5rem",
    padding: "0.75rem 1rem",
};

const primaryButtonStyle: React.CSSProperties = {
    flex: 1,
    padding: "0.45rem 0.6rem",
    border: "1px solid #6941c6",
    borderRadius: 6,
    background: "#6941c6",
    color: "#fff",
    fontSize: "0.82rem",
    fontWeight: 600,
    cursor: "pointer",
};

const secondaryButtonStyle: React.CSSProperties = {
    padding: "0.45rem 0.6rem",
    border: "1px solid #d0d5dd",
    borderRadius: 6,
    background: "#fff",
    color: "#475467",
    fontSize: "0.82rem",
    fontWeight: 600,
    cursor: "pointer",
};

const ghostButtonStyle: React.CSSProperties = {
    border: "none",
    background: "transparent",
    color: "#667085",
    fontSize: "0.9rem",
    cursor: "pointer",
};

const listStyle: React.CSSProperties = {
    flex: 1,
    minHeight: 0,
    overflow: "auto",
    padding: "0 1rem",
    display: "flex",
    flexDirection: "column",
    gap: "0.5rem",
};

const emptyStyle: React.CSSProperties = {
    color: "#98a2b3",
    fontSize: "0.82rem",
    textAlign: "center",
    marginTop: "1rem",
};

const sessionRowStyle: React.CSSProperties = {
    display: "flex",
    alignItems: "stretch",
    gap: "0.4rem",
    border: "1px solid #e4e7ec",
    borderRadius: 8,
    padding: "0.5rem",
};

const sessionOpenStyle: React.CSSProperties = {
    flex: 1,
    display: "flex",
    flexDirection: "column",
    gap: "0.2rem",
    alignItems: "flex-start",
    border: "none",
    background: "transparent",
    cursor: "pointer",
    textAlign: "left",
};

const currentTagStyle: React.CSSProperties = {
    marginLeft: "0.4rem",
    padding: "0 0.4rem",
    borderRadius: 999,
    background: "#6941c6",
    color: "#fff",
    fontSize: "0.62rem",
    fontWeight: 700,
    textTransform: "uppercase",
    letterSpacing: "0.04em",
};

const deleteButtonStyle: React.CSSProperties = {
    padding: "0.2rem 0.5rem",
    border: "1px solid #fda29b",
    borderRadius: 6,
    background: "#fff",
    color: "#b42318",
    fontSize: "0.72rem",
    fontWeight: 600,
    cursor: "pointer",
};

const storageStyle: React.CSSProperties = {
    display: "flex",
    flexDirection: "column",
    gap: "0.35rem",
    padding: "0.75rem 1rem",
    borderTop: "1px solid #e4e7ec",
};

const folderStyle: React.CSSProperties = {
    fontSize: "0.72rem",
    color: "#475467",
    background: "#f4f5f7",
    border: "1px solid #e4e7ec",
    borderRadius: 6,
    padding: "0.35rem 0.5rem",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
};

const errorStyle: React.CSSProperties = {
    margin: "0 1rem 0.5rem",
    padding: "0.4rem 0.6rem",
    background: "#fef3f2",
    border: "1px solid #fecdca",
    borderRadius: 6,
    color: "#b42318",
    fontSize: "0.78rem",
};

const busyStyle: React.CSSProperties = {
    margin: "0 1rem 0.5rem",
    padding: "0.4rem 0.6rem",
    background: "#f5f3ff",
    border: "1px solid #d9cdf3",
    borderRadius: 6,
    color: "#4a1fb8",
    fontSize: "0.78rem",
};
