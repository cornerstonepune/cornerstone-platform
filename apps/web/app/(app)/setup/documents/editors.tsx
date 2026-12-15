"use client";

// Setup › Documents' windows (ADR 0235): Add a document (its file, title, category, year, description and who opens it), and a row's
// Details (every version to open or save; for whoever keeps the documents: a new file, the words, who opens it, take it off the list).
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Dialog } from "@/components/dialog";
import { Button } from "@/components/ui/button";
import { ActionButton } from "@/components/ui/action";
import { Icon } from "@/lib/icons";
import { addDocument, removeDocument, replaceFile, saveDocument, type Said } from "./actions";
import type { Doc, RoleChoice, Version } from "./data";

const FIELD = "min-h-[var(--tap)] rounded-[var(--radius-control)] border border-[var(--line-control)] bg-[var(--panel)] px-[var(--space-2)] text-[var(--ink)]";
const LABEL = "grid gap-[var(--space-1)] text-[length:var(--text-label)] text-[var(--ink-muted)]";
const ACCEPT = ".pdf,.jpg,.jpeg,.png,.webp,.txt,.csv,.docx,.xlsx,.pptx,.doc,.xls";
const fileHref = (version: string, save?: boolean) => `/setup/documents/file?v=${version}${save ? "&save=1" : ""}`;

type Shown = Version & { day: string; size: string };

function Said({ said }: { said: Said | null }) {
  if (!said) return null;
  return (
    <p role={said.ok ? "status" : "alert"} className={`m-0 ${said.ok ? "text-[var(--state-ok)]" : "text-[var(--state-late)]"}`}>
      {said.said}
    </p>
  );
}

/** The words of a document and who opens it: the same fields to add one and to change one. */
function Fields({ doc, roles, categories, restrict, setRestrict }: { doc?: Doc; roles: RoleChoice[]; categories: string[]; restrict: boolean; setRestrict: (b: boolean) => void }) {
  return (
    <>
      <label className={LABEL}>
        Title
        <input name="title" required maxLength={160} defaultValue={doc?.title} className={FIELD} placeholder="Gurukul fee structure, new admissions" />
      </label>
      <div className="grid gap-[var(--space-3)] sm:grid-cols-2">
        <label className={LABEL}>
          Category
          <input name="category" required maxLength={60} list="document-categories" defaultValue={doc?.category} className={FIELD} placeholder="Fees" />
          <datalist id="document-categories">
            {categories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </label>
        <label className={LABEL}>
          Academic year (optional)
          <input name="year" pattern="[0-9]{4}-[0-9]{2}" defaultValue={doc?.academic_year ?? ""} className={FIELD} placeholder="2027-28" />
        </label>
      </div>
      <label className={LABEL}>
        Short description (optional)
        <textarea name="description" maxLength={600} rows={2} defaultValue={doc?.description ?? ""} className={`${FIELD} py-[var(--space-1)]`} />
      </label>
      <fieldset className="m-0 grid gap-[var(--space-2)] border-0 p-0">
        <legend className="text-[length:var(--text-label)] text-[var(--ink-muted)]">Who opens it</legend>
        <label className="flex min-h-[var(--tap)] items-center gap-[var(--space-2)]">
          <input type="radio" name="who" checked={!restrict} onChange={() => setRestrict(false)} /> All staff
        </label>
        <label className="flex min-h-[var(--tap)] items-center gap-[var(--space-2)]">
          <input type="radio" name="who" checked={restrict} onChange={() => setRestrict(true)} /> Only these roles (and whoever keeps the documents)
        </label>
        {restrict ? (
          <div className="grid gap-[var(--space-1)] pl-[var(--space-4)] sm:grid-cols-2">
            {roles.map((r) => (
              <label key={r.code} className="flex min-h-[var(--tap)] items-center gap-[var(--space-2)]">
                <input type="checkbox" name="roles" value={r.code} defaultChecked={doc?.see_roles.includes(r.code)} /> {r.label}
              </label>
            ))}
          </div>
        ) : null}
      </fieldset>
    </>
  );
}

export function AddDocument({ roles, categories }: { roles: RoleChoice[]; categories: string[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [restrict, setRestrict] = useState(false);
  const [busy, go] = useTransition();
  const [said, setSaid] = useState<Said | null>(null);
  return (
    <>
      <ActionButton kind="upload" primary type="button" onClick={() => (setSaid(null), setOpen(true))} data-add-document>
        Add a document
      </ActionButton>
      <Dialog open={open} onClose={() => setOpen(false)} title="Add a document">
        <form
          className="grid gap-[var(--space-3)]"
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            if (!restrict) data.delete("roles");
            go(async () => {
              const r = await addDocument(data);
              setSaid(r);
              if (r.ok) {
                setOpen(false);
                router.refresh();
              }
            });
          }}
        >
          <label className={LABEL}>
            File (PDF, picture, Word, Excel or PowerPoint; up to 4 MB)
            <input name="file" type="file" required accept={ACCEPT} className={FIELD} />
          </label>
          <Fields roles={roles} categories={categories} restrict={restrict} setRestrict={setRestrict} />
          <Said said={said} />
          <div className="flex flex-wrap gap-[var(--space-2)]">
            <ActionButton kind="upload" primary disabled={busy}>
              {busy ? "Adding…" : "Add it"}
            </ActionButton>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}

export function DocumentDetails({ doc, versions, roles, categories, keeper }: { doc: Doc; versions: Shown[]; roles: RoleChoice[]; categories: string[]; keeper: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [restrict, setRestrict] = useState(doc.see_roles.length > 0);
  const [removing, setRemoving] = useState(false);
  const [busy, go] = useTransition();
  const [said, setSaid] = useState<Said | null>(null);
  const run = (act: (f: FormData) => Promise<Said>, data: FormData, close?: boolean) =>
    go(async () => {
      data.set("document", doc.id);
      const r = await act(data);
      setSaid(r);
      if (r.ok) {
        if (close) setOpen(false);
        router.refresh();
      }
    });
  return (
    <>
      <Button type="button" variant="outline" onClick={() => (setSaid(null), setRemoving(false), setOpen(true))} data-document-details={doc.id}>
        <Icon name="details" size={16} />
        Details
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={doc.title} wide>
        <div className="grid gap-[var(--space-4)]">
          <Said said={said} />
          <section className="grid gap-[var(--space-2)]" aria-label="Versions">
            <h3 className="m-0 text-[length:var(--text-title-section)] font-semibold">Versions</h3>
            <ul className="m-0 grid list-none gap-[var(--space-1)] p-0">
              {versions.map((v, i) => (
                <li key={v.version_id} className="flex flex-wrap items-center gap-x-[var(--space-3)] gap-y-[var(--space-1)]" data-version={v.n}>
                  <b className="font-semibold">v{v.n}</b>
                  <span>{v.file_name}</span>
                  <span className="text-[var(--ink-muted)]">
                    {v.size} · {v.day}
                    {v.added_by ? ` · ${v.added_by}` : ""}
                    {i === 0 ? " · current" : ""}
                  </span>
                  <a href={fileHref(v.version_id)} target="_blank" rel="noopener" className="inline-flex min-h-[var(--tap)] items-center">
                    Open
                  </a>
                  <a href={fileHref(v.version_id, true)} className="inline-flex min-h-[var(--tap)] items-center">
                    Save
                  </a>
                </li>
              ))}
            </ul>
          </section>
          {keeper ? (
            <>
              <form
                className="grid gap-[var(--space-2)]"
                aria-label="Put in a new file"
                onSubmit={(e) => {
                  e.preventDefault();
                  const form = e.currentTarget;
                  run(replaceFile, new FormData(form));
                  form.reset();
                }}
              >
                <h3 className="m-0 text-[length:var(--text-title-section)] font-semibold">Put in a new file</h3>
                <p className="m-0 text-[length:var(--text-label)] text-[var(--ink-muted)]">The file now in use stays above as an earlier version.</p>
                <div className="flex flex-wrap items-end gap-[var(--space-2)]">
                  <input name="file" type="file" required accept={ACCEPT} className={FIELD} aria-label="New file" />
                  <ActionButton kind="upload" disabled={busy}>
                    Put it in
                  </ActionButton>
                </div>
              </form>
              <form
                className="grid gap-[var(--space-3)]"
                aria-label="Change the details"
                onSubmit={(e) => {
                  e.preventDefault();
                  const data = new FormData(e.currentTarget);
                  if (!restrict) data.delete("roles");
                  run(saveDocument, data);
                }}
              >
                <h3 className="m-0 text-[length:var(--text-title-section)] font-semibold">Details and who opens it</h3>
                <Fields doc={doc} roles={roles} categories={categories} restrict={restrict} setRestrict={setRestrict} />
                <div className="flex flex-wrap gap-[var(--space-2)]">
                  <Button type="submit" disabled={busy}>
                    Save
                  </Button>
                  {removing ? (
                    <>
                      <Button type="button" variant="destructive" disabled={busy} onClick={() => run(removeDocument, new FormData(), true)}>
                        Yes, take it off the list
                      </Button>
                      <Button type="button" variant="outline" onClick={() => setRemoving(false)}>
                        Keep it
                      </Button>
                    </>
                  ) : (
                    <Button type="button" variant="outline" onClick={() => setRemoving(true)}>
                      Take off the list
                    </Button>
                  )}
                </div>
              </form>
            </>
          ) : null}
        </div>
      </Dialog>
    </>
  );
}
