"use client";
import { useEffect, useState, type ReactNode } from "react";

// The bar of a table's select-many (ADR 0213, P4): hidden until a row is ticked, then "N chosen" and the actions for them. The ticks
// belong to this bar's form by its id (`form=`), so a table whose cells hold their own forms never nests one form in another.
// The actions are the caller's submit buttons (ActionButton with a `formAction`), each sending every ticked row's value under `name`.
export function SelectBar({ form, noun, action, children }: { form: string; noun: [string, string]; action?: (data: FormData) => void | Promise<void>; children: ReactNode }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    const boxes = () => [...document.querySelectorAll<HTMLInputElement>(`input[type=checkbox][form="${form}"][data-pick-row]`)];
    const all = document.querySelector<HTMLInputElement>(`input[type=checkbox][form="${form}"][data-pick-all]`);
    const count = () => {
      const b = boxes();
      const on = b.filter((x) => x.checked).length;
      setN(on);
      if (all) {
        all.checked = on > 0 && on === b.length;
        all.indeterminate = on > 0 && on < b.length;
      }
    };
    const onChange = (e: Event) => {
      const t = e.target as HTMLInputElement;
      if (t.matches?.(`[form="${form}"][data-pick-all]`)) boxes().forEach((x) => (x.checked = t.checked));
      if (t.matches?.(`[form="${form}"]`)) count();
    };
    document.addEventListener("change", onChange);
    count();
    return () => document.removeEventListener("change", onChange);
  }, [form]);
  const clear = () => {
    document.querySelectorAll<HTMLInputElement>(`input[type=checkbox][form="${form}"]`).forEach((x) => (x.checked = false));
    setN(0);
  };
  return (
    <form id={form} action={action} className="b-selbar" role="region" aria-label={`Chosen ${noun[1]}`} hidden={n === 0} data-block="SelectBar">
      <span className="b-selbar-n" aria-live="polite">
        {n} {n === 1 ? noun[0] : noun[1]} chosen
      </span>
      {children}
      <button type="button" className="b-selbar-clear" onClick={clear}>
        Clear
      </button>
    </form>
  );
}
