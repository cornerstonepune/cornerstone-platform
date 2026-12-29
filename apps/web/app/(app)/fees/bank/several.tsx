"use client";

// One bank line that is several fees (ADR 0312): a parent paid two families, or two instalments, in one transfer.
import { useState } from "react";
import { EditWindow, LABEL } from "@/components/edit-window";
import { Button } from "@/components/ui/button";
import { rs } from "@/lib/money-format";
import { useWindow } from "../../setup/finance/use-window";
import { DAY } from "../../setup/finance/words";
import { matchSeveral } from "./actions";
import type { NotInBank } from "./data";

const paise = (n: string) => Math.round(Number(n) * 100);
type Line = { id: string; lineOn: string; amount: string; left: string; narration: string };

/** Payments the bank names by their reference, when together they are the line. */
function named(line: Line, open: NotInBank[]): string[] {
  const says = line.narration.toLowerCase();
  const hit = open.filter((p) => (p.reference?.trim().length ?? 0) >= 6 && says.includes(p.reference!.trim().toLowerCase()));
  return hit.reduce((t, p) => t + paise(p.amount), 0) === paise(line.left) ? hit.map((p) => p.id) : [];
}

export function Several({ line, open, aside = false }: { line: Line; open: NotInBank[]; aside?: boolean }) {
  const far = (p: NotInBank) => Math.abs(Date.parse(p.paidOn) - Date.parse(line.lineOn));
  const first = named(line, open);
  const rows = open.filter((p) => paise(p.amount) <= paise(line.left)).sort((a, b) => Number(first.includes(b.id)) - Number(first.includes(a.id)) || far(a) - far(b));
  const [on, setOn] = useState(first);
  const picked = rows.filter((p) => on.includes(p.id));
  const left = paise(line.left) - picked.reduce((t, p) => t + paise(p.amount), 0);
  const w = useWindow(() => matchSeveral(line.id, picked.map((p) => p.id), aside));
  if (!rows.length) return null;
  const who = (p: NotInBank) => p.last ?? "Family";
  return (
    <>
      <Button type="button" variant="outline" onClick={w.show} data-several={line.id}>
        Find its payments<span className="sr-only">: {rs(Number(line.amount))} on {DAY(line.lineOn)}</span>
      </Button>
      <EditWindow
        {...w.window}
        keeps="This is kept on the bank line with your name."
        title={`${rs(Number(line.amount))} received`}
        changes={picked.length && !left ? [`${rs(Number(line.left))} is ${picked.map((p) => `${who(p)} ${rs(Number(p.amount))}`).join(" and ")}`, "It leaves the list of payments to find"] : []}
        confirmLabel="Yes, match them"
      >
        <p className="m-0 break-words">{DAY(line.lineOn)}: {line.narration || "the bank says nothing"}</p>
        <fieldset className="m-0 grid gap-0 border-0 p-0">
          <legend className={LABEL}>The payments it was, nearest day first</legend>
          {rows.map((p) => (
            <label key={p.id} className="flex min-h-[var(--tap)] items-center gap-[var(--space-2)]">
              <input type="checkbox" checked={on.includes(p.id)} onChange={() => setOn(on.includes(p.id) ? on.filter((x) => x !== p.id) : [...on, p.id])} />
              {[who(p), rs(Number(p.amount)), DAY(p.paidOn), p.reference].filter(Boolean).join(" · ")}
            </label>
          ))}
        </fieldset>
        {picked.length ? <p className="m-0" role="status">{left ? `${rs(Math.abs(left) / 100)} ${left > 0 ? "still to find" : "too much"}` : "Adds up to the bank line"}</p> : null}
      </EditWindow>
    </>
  );
}
