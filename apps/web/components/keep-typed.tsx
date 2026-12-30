"use client";
import { useEffect, useRef } from "react";

/** Put inside a form whose server action answers by going to an address (`?refused=`): what was typed is kept in this tab when the form is
 *  sent, and put back when it was refused, so nobody types it twice. It stays in this browser tab alone, never in an address, and goes once
 *  it is put back or the form was accepted. A file cannot be put back; a hidden field and a password are left alone. */
export function KeepTyped({ name, refused }: { name: string; refused: boolean }) {
  const at = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const form = at.current?.closest("form");
    if (!form) return;
    const key = `typed:${name}`;
    const fields = () => [...form.elements].filter((e): e is HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement =>
      (e instanceof HTMLInputElement || e instanceof HTMLSelectElement || e instanceof HTMLTextAreaElement) && !!e.name && !["hidden", "password", "file", "submit"].includes(e.type));
    const ticks = (e: Element): e is HTMLInputElement => e instanceof HTMLInputElement && (e.type === "radio" || e.type === "checkbox");
    try {
      const kept = sessionStorage.getItem(key);
      sessionStorage.removeItem(key);
      if (refused && kept) {
        const was = new Map(JSON.parse(kept) as [string, string][]);
        for (const e of fields()) {
          if (ticks(e)) e.checked = was.has(`${e.name}=${e.value}`);
          else if (was.has(e.name)) e.value = was.get(e.name)!;
        }
      }
    } catch {
      // a browser that keeps nothing: the form is empty, as before
    }
    const keep = () => {
      try {
        sessionStorage.setItem(key, JSON.stringify(fields().flatMap((e) => (ticks(e) ? (e.checked ? [[`${e.name}=${e.value}`, "1"]] : []) : [[e.name, e.value]]))));
      } catch {
        // as above
      }
    };
    form.addEventListener("submit", keep);
    return () => form.removeEventListener("submit", keep);
    // no list of what it depends on: refused twice over is the same address, and what was typed goes back both times
  });
  return <span ref={at} hidden />;
}
