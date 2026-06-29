/**
 * Certifications section editor (Task 10.4).
 *
 * Feature: latex-cv-optimizer. Requirements: 4.4.
 *
 * Edits each entry of `resume.certificates` with the fields `template.ts` →
 * `renderCertifications` reads: certificate `name`, `issuer`, `url`, and `date`.
 * The renderer prints `name -- \href{url}{issuer} \hfill date`.
 *
 * @module renderer/components/sections/CertificationsSection
 */

import type { Certificate } from "../../../../shared/cv-document";
import { AddEntryButton, EntryCard, SectionShell, TextField } from "./fields";
import type { SectionEditorProps } from "./HeaderSection";
import { appendEntry, orNull, removeEntry } from "./arrayHelpers";

const KEY = "certificates" as const;

/** Certifications editor (Req 4.4). */
export function CertificationsSection({ controller }: SectionEditorProps): React.JSX.Element {
    const { document, editField } = controller;
    const certificates: Certificate[] = document.resume.certificates ?? [];

    return (
        <SectionShell title="Certifications">
            {certificates.map((cert, index) => (
                <EntryCard
                    key={index}
                    label={`Certification ${index + 1}`}
                    onRemove={() => removeEntry(controller, KEY, index)}
                >
                    <TextField
                        id={`cert-${index}-name`}
                        label="Name"
                        value={cert.name}
                        placeholder="Machine Learning and Deep Learning"
                        onChange={(value) =>
                            editField(["resume", KEY, index, "name"], orNull(value))
                        }
                    />
                    <TextField
                        id={`cert-${index}-issuer`}
                        label="Issuer"
                        value={cert.issuer}
                        placeholder="NPTEL"
                        onChange={(value) =>
                            editField(["resume", KEY, index, "issuer"], orNull(value))
                        }
                    />
                    <TextField
                        id={`cert-${index}-url`}
                        label="Link"
                        type="url"
                        value={cert.url}
                        placeholder="https://…/certificate"
                        onChange={(value) =>
                            editField(["resume", KEY, index, "url"], orNull(value))
                        }
                    />
                    <TextField
                        id={`cert-${index}-date`}
                        label="Date"
                        value={cert.date}
                        placeholder="2025-11"
                        hint="ISO YYYY-MM renders as e.g. Nov '25."
                        onChange={(value) =>
                            editField(["resume", KEY, index, "date"], orNull(value))
                        }
                    />
                </EntryCard>
            ))}
            <AddEntryButton
                label="Add certification"
                onClick={() => appendEntry<Certificate>(controller, KEY, {})}
            />
        </SectionShell>
    );
}
