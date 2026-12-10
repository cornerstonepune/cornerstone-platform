"use client";

import { useState } from "react";
import { Dialog } from "@/components/dialog";
import { Button } from "@/components/ui/button";

// One fix to what a Curriculum Studio step made (ADR 0211), behind a clear Save: the row's action button opens the kit's Dialog with the
// change's fields; Save sends the form to the page's server action, which writes the fix through the engine. Nothing changes until Save.
export type FixField = { name: string; label: string; value?: string; options?: readonly { value: string; label: string }[] };

export function FixButton({
  label,
  title,
  intro,
  action,
  hidden,
  fields = [],
}: {
  label: string;
  title: string;
  /** One line on what Save will do. */
  intro: string;
  action: (form: FormData) => Promise<void>;
  /** What the fix is to: the build, step, kind, row and where to come back to. */
  hidden: Record<string, string>;
  fields?: readonly FixField[];
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        {label}
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={title}>
        <form action={action} className="b-form" data-fix-form>
          <p>{intro}</p>
          {Object.entries(hidden).map(([k, v]) => (
            <input key={k} type="hidden" name={k} value={v} />
          ))}
          {fields.map((f) => (
            <div key={f.name} className="b-field">
              <label htmlFor={`fix-${f.name}`}>{f.label}</label>
              {f.options ? (
                <select id={`fix-${f.name}`} name={f.name} defaultValue={f.value ?? f.options[0]?.value}>
                  {f.options.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              ) : (
                <textarea id={`fix-${f.name}`} name={f.name} defaultValue={f.value} required rows={3} />
              )}
            </div>
          ))}
          <div>
            <Button type="submit">Save</Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
