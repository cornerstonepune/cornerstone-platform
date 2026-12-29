"use client";

import { useState } from "react";
import { Dialog } from "@/components/dialog";
import { ActionButton } from "@/components/ui/action";
import { addPersonHere } from "./actions";

/** Add a person: a button that opens a window with a short form (name, school email, role), as every add does (page check 166). No password is asked for: the person is emailed a
 *  link to set their own. Nothing of the form is drawn until the button is pressed. */
export function AddPerson({ roles }: { roles: readonly string[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <ActionButton kind="make" type="button" onClick={() => setOpen(true)}>
        Add a person
      </ActionButton>
      <Dialog open={open} onClose={() => setOpen(false)} title="Add a person">
        <form action={addPersonHere} aria-label="Add a person" className="grid gap-3">
          <label className="grid gap-1 text-[length:var(--text-label)]">
            Name
            <input className="input" type="text" name="name" required />
          </label>
          <label className="grid gap-1 text-[length:var(--text-label)]">
            School email
            <input className="input" type="email" name="email" required />
          </label>
          <label className="grid gap-1 text-[length:var(--text-label)]">
            Role
            <select className="input" name="role" defaultValue="educator">
              {roles.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </label>
          <button className="b-btn b-btn-main w-fit" type="submit">
            Add and send a link
          </button>
        </form>
      </Dialog>
    </>
  );
}
