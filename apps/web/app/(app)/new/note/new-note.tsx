"use client";

import { useState } from "react";
import { Card } from "@/components/cards";
import { EntityLink } from "@/components/entity-link";
import type { Area } from "@/lib/observations";
import type { Said } from "../../growth/[id]/observe-actions";
import { NoteForm, type NoteChild } from "../../my-day/note-button";

/** The form, then what was saved and whose page holds it, with the form empty for the next child. */
export function NewNote(form: { kids: readonly NoteChild[]; areas: Area[]; today: string }) {
  const [last, setLast] = useState<{ said: Said; child?: NoteChild; n: number } | null>(null);
  return (
    <div className="grid max-w-[44rem] gap-[var(--space-3)]">
      {last ? (
        <p role="status" className="m-0 text-[var(--state-ok)]" data-note-saved="">
          {last.said.said}{" "}
          {last.child ? (
            <>
              It is on <EntityLink kind="child" id={last.child.id}>{last.child.name}</EntityLink>&rsquo;s page, under Notes.
            </>
          ) : null}
        </p>
      ) : null}
      <Card>
        <NoteForm key={last?.n ?? 0} {...form} saved={(said, child) => setLast({ said, child, n: (last?.n ?? 0) + 1 })} />
      </Card>
    </div>
  );
}
