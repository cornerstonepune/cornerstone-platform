"use client";

// The windows of the Tally files (SO-finance-tally, ADR 0288): close a month, say whose bank takes the fees, and the accountant's name for a ledger.
import { useState } from "react";
import { EditWindow, FIELD, LABEL } from "@/components/edit-window";
import { Button } from "@/components/ui/button";
import { rupees } from "@/lib/money-format";
import { useWindow } from "../use-window";
import { MONTH } from "../words";
import { closeFile, nameLedger, setBank } from "./actions";

type Named = { id: string; name: string };

/** Close one entity's month: the lines and the debits as shown; the database refuses if either moved. */
export function CloseMonth({ entity, month, count, total }: { entity: Named; month: string; count: number; total: number }) {
  const w = useWindow(() => closeFile(entity.id, month, count, total));
  return (
    <>
      <Button type="button" onClick={w.show} data-close={entity.name}>
        Close {MONTH(month)}
        <span className="sr-only">: {entity.name}</span>
      </Button>
      <EditWindow {...w.window} keeps="This is kept with your name." title={`Close ${MONTH(month)} · ${entity.name}`} changes={[`${count} lines kept as they are, ${rupees(total)} on each side`, "Whatever changes later comes in the next month's file, marked as a correction", "This is not undone, and nothing is sent to anyone"]} confirmLabel="Yes, close it">
        <p className="m-0">After this you download the file for your accountant. Close a month only when its bills, claims and pay are in.</p>
      </EditWindow>
    </>
  );
}

export function FeesBank({ entities, now }: { entities: Named[]; now: string | null }) {
  const [entity, setEntity] = useState(now ?? "");
  const w = useWindow(() => setBank(entity));
  const chosen = entities.find((e) => e.id === entity);
  return (
    <>
      <Button type="button" variant="outline" onClick={w.show} data-fees-bank>
        {now ? "Change" : "Choose"}
        <span className="sr-only"> whose bank account takes the fees</span>
      </Button>
      <EditWindow {...w.window} keeps="It cannot be changed here once a month is closed." title="Whose bank account takes the fees" changes={chosen && entity !== now ? [`Parents pay into ${chosen.name}'s account`, "A fee the other entity earned shows as owed to it"] : []} confirmLabel="Yes, save it">
        <label className={LABEL}>
          Legal entity
          <select value={entity} onChange={(e) => setEntity(e.target.value)} className={FIELD}>
            <option value="">Choose</option>
            {entities.map((e) => (
              <option key={e.id} value={e.id}>{e.name}</option>
            ))}
          </select>
        </label>
      </EditWindow>
    </>
  );
}

export function LedgerName({ entity, ledger, name }: { entity: Named; ledger: string; name: string | null }) {
  const [theirs, setTheirs] = useState(name ?? "");
  const w = useWindow(() => nameLedger(entity.id, ledger, theirs));
  const changes = theirs.trim() !== (name ?? "") ? [theirs.trim() ? `${ledger} goes into Tally as "${theirs.trim()}"` : `${ledger} goes into Tally under this name`] : [];
  return (
    <>
      <Button type="button" variant="ghost" onClick={w.show} data-ledger={ledger}>
        Rename
        <span className="sr-only">: {ledger}, {entity.name}</span>
      </Button>
      <EditWindow {...w.window} keeps="Files downloaded from now on use this name." title={ledger} changes={changes} confirmLabel="Yes, save it">
        <label className={LABEL}>
          Your accountant&apos;s name for it in {entity.name}&apos;s Tally
          <input value={theirs} onChange={(e) => setTheirs(e.target.value)} className={FIELD} maxLength={200} autoComplete="off" />
        </label>
      </EditWindow>
    </>
  );
}
