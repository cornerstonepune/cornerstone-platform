"use client";

// Finance setup's windows (SO-finance-setup, ADR 0281): a switch, a business, an entity. Each opens from its own row, says what the save changes
// before it writes, and never writes on the first press (edit-window.tsx).
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { EditWindow, FIELD, LABEL, type Saved } from "@/components/edit-window";
import { Button } from "@/components/ui/button";
import { Icon } from "@/lib/icons";
import { saveBusiness, saveEntity, setSwitch } from "./actions";
import type { BusinessRow, Entity, SwitchRow } from "./data";
import { BUSINESSES, ITEMS, MONTH, monthsFrom } from "./words";

/** What every window here keeps: open or not, the why, the save under way and what it said. */
function useWindow(write: (why: string) => Promise<Saved>, after?: () => void) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, go] = useTransition();
  const [said, setSaid] = useState<Saved | null>(null);
  const [reason, setReason] = useState("");
  const save = () =>
    go(async () => {
      const r = await write(reason);
      setSaid(r);
      if (!r.ok) return;
      setOpen(false);
      setReason("");
      after?.();
      router.refresh();
    });
  return { show: () => (setSaid(null), setOpen(true)), window: { open, onClose: () => setOpen(false), reason, setReason, save, busy, said } };
}

/** A switch's cell press: turns it on (the month and the registration number) or off (the month). */
export function SwitchEditor({ row, entity, month }: { row: SwitchRow; entity: Entity; month: string }) {
  const item = ITEMS[row.item];
  // what the press turns to: the opposite of today, or, with a change already waiting, today's state kept
  const to = row.next_on === null ? !row.on : row.on;
  const [from, setFrom] = useState(month);
  const [number, setNumber] = useState(row.registration_no ?? "");
  const w = useWindow((why) => setSwitch(entity.id, row.item, to, row.next_from ?? from, number, why));
  const waiting = row.next_on !== null && row.next_from ? `The change waiting for ${MONTH(row.next_from)} is dropped` : null;
  const press = row.next_on !== null ? "Drop change" : to ? "Turn on" : "Turn off";
  const changes = to && !number.trim() ? [] : [waiting ? `${item.name} stays ${to ? "on" : "off"} for ${entity.name}` : `${item.name} is ${to ? "on" : "off"} for ${entity.name} from ${MONTH(from)}`, ...(waiting ? [waiting] : [])];
  return (
    <>
      <Button type="button" variant="outline" onClick={w.show} data-switch={`${row.item}:${entity.name}`}>
        {press}
        <span className="sr-only">
          : {item.name}, {entity.name}
        </span>
      </Button>
      <EditWindow {...w.window} title={`${press} · ${item.name}`} changes={changes} confirmLabel={waiting ? "Yes, drop it" : to ? "Yes, turn it on" : "Yes, turn it off"}>
        <p className="m-0">{entity.name}</p>
        {waiting ? <p className="m-0">{waiting}.</p> : null}
        {waiting ? null : (
          <label className={LABEL}>
            From the month
            <select name="from" value={from} onChange={(e) => setFrom(e.target.value)} className={FIELD}>
              {monthsFrom(month, 24).map((m) => (
                <option key={m} value={m}>
                  {MONTH(m)}
                </option>
              ))}
            </select>
          </label>
        )}
        {to ? (
          <label className={LABEL}>
            {item.number}
            <input name="registration" value={number} onChange={(e) => setNumber(e.target.value)} className={FIELD} maxLength={40} autoComplete="off" />
          </label>
        ) : null}
      </EditWindow>
    </>
  );
}

/** The number of a switch that is on, put right from this month: the switch stays on. */
export function NumberEditor({ row, entity, month }: { row: SwitchRow; entity: Entity; month: string }) {
  const item = ITEMS[row.item];
  const [number, setNumber] = useState(row.registration_no ?? "");
  const w = useWindow((why) => setSwitch(entity.id, row.item, true, month, number, why));
  const changes = !number.trim() || number.trim() === row.registration_no ? [] : [`${item.number} ${row.registration_no} becomes ${number.trim()} from ${MONTH(month)}`];
  return (
    <>
      <Button type="button" variant="ghost" onClick={w.show} data-number={`${row.item}:${entity.name}`}>
        {row.registration_no}
        <span className="sr-only">: change the {item.number}, {entity.name}</span>
      </Button>
      <EditWindow {...w.window} title={item.number} changes={changes} confirmLabel="Yes, change it">
        <p className="m-0">{entity.name}</p>
        <label className={LABEL}>
          {item.number}
          <input name="registration" value={number} onChange={(e) => setNumber(e.target.value)} className={FIELD} maxLength={40} autoComplete="off" />
        </label>
      </EditWindow>
    </>
  );
}

/** A business's Edit: which entity it belongs to, and whether what it sells is taxable. The why is needed. */
export function BusinessEditor({ row, entities }: { row: BusinessRow; entities: Entity[] }) {
  const words = BUSINESSES[row.code];
  const [entity, setEntity] = useState(row.entity_id ?? "");
  const [taxable, setTaxable] = useState(row.gst_taxable);
  const w = useWindow((why) => saveBusiness(row.code, entity, taxable, why));
  const name = (id: string | null) => entities.find((e) => e.id === id)?.name ?? "no entity yet";
  const changes = !entity
    ? []
    : [
        ...(entity !== row.entity_id ? [`${words.name} moves from ${name(row.entity_id)} to ${name(entity)}`] : []),
        ...(taxable !== row.gst_taxable ? [`${words.name} is ${taxable ? "" : "not "}taxable under GST`] : []),
      ];
  return (
    <>
      <Button type="button" variant="outline" onClick={w.show} data-business={row.code}>
        <Icon name="form" size={16} />
        Edit
        <span className="sr-only">: {words.name}</span>
      </Button>
      <EditWindow {...w.window} title={words.name} changes={changes} confirmLabel="Yes, change it" whyNeeded="Why: the contract, bill or bank account it follows">
        <label className={LABEL}>
          Legal entity
          <select name="entity" value={entity} onChange={(e) => setEntity(e.target.value)} className={FIELD}>
            <option value="" disabled>
              Choose the entity
            </option>
            {entities.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </select>
        </label>
        <label className="inline-flex min-h-[var(--tap)] items-center gap-[var(--space-1)]">
          <input type="checkbox" name="taxable" checked={taxable} onChange={(e) => setTaxable(e.target.checked)} />
          What it sells is taxable under GST
        </label>
      </EditWindow>
    </>
  );
}

/** An entity's Rename, or the page's Add an entity. */
export function EntityEditor({ entity }: { entity?: Entity }) {
  const [name, setName] = useState(entity?.name ?? "");
  const w = useWindow((why) => saveEntity(entity?.id ?? null, name, why), entity ? undefined : () => setName(""));
  const now = name.trim();
  const changes = !now || now === entity?.name ? [] : [entity ? `${entity.name} becomes ${now}` : `${now} is added, with every switch off`];
  return (
    <>
      <Button type="button" variant={entity ? "outline" : undefined} onClick={w.show} data-entity={entity?.id ?? "new"}>
        <Icon name={entity ? "form" : "act-make"} size={16} />
        {entity ? "Rename" : "Add an entity"}
        {entity ? <span className="sr-only">: {entity.name}</span> : null}
      </Button>
      <EditWindow {...w.window} title={entity ? "Rename the entity" : "Add an entity"} changes={changes} confirmLabel={entity ? "Yes, rename it" : "Yes, add it"}>
        <label className={LABEL}>
          Full legal name
          <input name="name" value={name} onChange={(e) => setName(e.target.value)} className={FIELD} maxLength={120} autoComplete="off" />
        </label>
      </EditWindow>
    </>
  );
}
