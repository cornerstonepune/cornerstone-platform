"use client";

// Finance setup's windows (SO-finance-setup, ADR 0281): a switch, a business, an entity. Each opens from its own row, says what the save changes
// before it writes, and never writes on the first press (edit-window.tsx).
import { useState } from "react";
import { EditWindow, FIELD, LABEL } from "@/components/edit-window";
import { Button } from "@/components/ui/button";
import { Icon } from "@/lib/icons";
import { saveBusiness, saveEntity, setSplit, setSwitch, saveBank } from "./actions";
import type { Standing } from "../../fees/bank/founder";
import { useWindow } from "./use-window";
import type { BusinessRow, Entity, Split, SwitchRow } from "./data";
import { BASES, BUSINESSES, EARNERS, ITEMS, MONTH, monthsFrom, yearOf, type Basis } from "./words";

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

/** How shared costs of one kind are split, from a month: a percent for each business, saved only when they make 100. */
export function SplitEditor({ basis, now, month }: { basis: Basis; now: Split | null; month: string }) {
  const first = Object.fromEntries(EARNERS.map((b) => [b, now?.[b] ? String(now[b]) : ""]));
  const [pct, setPct] = useState<Record<string, string>>(first);
  const months = monthsFrom(yearOf(month), 24);
  const [from, setFrom] = useState(now ? month : (months.find((m) => m.endsWith("-01")) ?? month));
  const percent = Object.fromEntries(EARNERS.filter((b) => Number(pct[b]) > 0).map((b) => [b, Number(pct[b])]));
  const total = Object.values(percent).reduce((t, n) => t + n, 0);
  const w = useWindow((why) => setSplit(basis, from, percent, why));
  const changes = total === 100 ? [`From ${MONTH(from)}: ${EARNERS.filter((b) => percent[b]).map((b) => `${BUSINESSES[b].name} ${percent[b]}%`).join(", ")}`, "The profit and loss of those months is worked out again"] : [];
  return (
    <>
      <Button type="button" variant="outline" onClick={w.show} data-split={basis}>
        {now ? "Change" : "Set the split"}
        <span className="sr-only">: {BASES[basis].name}</span>
      </Button>
      <EditWindow {...w.window} title={BASES[basis].name} changes={changes} confirmLabel="Yes, split it so">
        <p className="m-0">{BASES[basis].what}. Only what is marked Shared is split.</p>
        <label className={LABEL}>
          From the month
          <select value={from} onChange={(e) => setFrom(e.target.value)} className={FIELD}>
            {months.map((m) => (
              <option key={m} value={m}>
                {MONTH(m)}
              </option>
            ))}
          </select>
        </label>
        {EARNERS.map((b) => (
          <label key={b} className={LABEL}>
            {BUSINESSES[b].name} (%)
            <input type="number" min="0" max="100" step="1" value={pct[b]} onChange={(e) => setPct((was) => ({ ...was, [b]: e.target.value }))} className={FIELD} />
          </label>
        ))}
        <p className="m-0" role="status">{total} of 100</p>
      </EditWindow>
    </>
  );
}

/** A bank account of the school's: a name, its last four digits, and the company whose it is (ADR 0310). */
export function BankEditor({ account, entities }: { account?: Standing; entities: Entity[] }) {
  const [name, setName] = useState(account?.name ?? "");
  const [last4, setLast4] = useState(account?.last4 ?? "");
  const [entity, setEntity] = useState(account?.entity_id ?? "");
  const w = useWindow((why) => saveBank(account?.id ?? null, name, last4, entity, why), account ? undefined : () => (setName(""), setLast4(""), setEntity("")));
  const whose = entities.find((e) => e.id === entity)?.name;
  const same = account && account.name === name.trim() && account.last4 === last4 && account.entity_id === entity;
  const changes = name.trim() && /^\d{4}$/.test(last4) && whose && !same ? [`${name.trim()}, ending ${last4}, is an account of ${whose}`] : [];
  return (
    <>
      <Button type="button" variant="outline" onClick={w.show} data-bank={account?.id ?? "new"}>
        <Icon name={account ? "form" : "act-make"} size={16} />
        {account ? "Change" : "Add a bank account"}
        {account ? <span className="sr-only">: {account.name}</span> : null}
      </Button>
      <EditWindow {...w.window} title={account ? "Change the account" : "Add a bank account"} changes={changes} confirmLabel="Yes, save it">
        <label className={LABEL}>
          Name for it
          <input value={name} onChange={(e) => setName(e.target.value)} className={FIELD} maxLength={60} placeholder="ICICI school account" autoComplete="off" />
        </label>
        <label className={LABEL}>
          Last four digits of the account number
          <input value={last4} onChange={(e) => setLast4(e.target.value)} className={FIELD} maxLength={4} inputMode="numeric" autoComplete="off" />
        </label>
        <label className={LABEL}>
          Company whose account it is
          <select value={entity} onChange={(e) => setEntity(e.target.value)} className={FIELD}>
            <option value="">Choose one</option>
            {entities.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
        </label>
      </EditWindow>
    </>
  );
}
