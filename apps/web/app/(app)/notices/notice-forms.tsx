"use client";

// The two forms of /notices (ADR 0193), each behind a confirm in the kit Dialog (ADR 0187): Publish says how many families will see the
// notice first; Withdraw says it leaves their Home.
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Dialog } from "@/components/dialog";
import { ActionButton } from "@/components/ui/action";
import { Button } from "@/components/ui/button";
import { familiesFor, publishNotice, withdrawNotice } from "./actions";

type Grade = { code: string; name: string };

export function PublishForm({ grades }: { grades: Grade[] }) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [families, setFamilies] = useState<number | null>(null);
  const [asking, setAsking] = useState(false);
  const toggle = (code: string) => setPicked((p) => (p.includes(code) ? p.filter((c) => c !== code) : [...p, code]));
  const ask = async () => {
    if (!form.current?.reportValidity()) return;
    try {
      setFamilies(await familiesFor(picked));
      setAsking(true);
    } catch {
      router.push("/notices?refused=other");
    }
  };
  return (
    <>
      <form id="notice-form" ref={form} action={publishNotice} onSubmit={() => setAsking(false)} className="grid max-w-xl gap-[var(--space-2)]">
        <div className="b-field">
          <label htmlFor="notice-title">Title</label>
          <input id="notice-title" name="title" maxLength={80} required />
        </div>
        <div className="b-field">
          <label htmlFor="notice-words">Words</label>
          <textarea id="notice-words" name="words" maxLength={600} rows={3} required className="py-[var(--space-1)]" />
        </div>
        <div className="b-field">
          <label htmlFor="notice-on">Day, if it is an event</label>
          <input id="notice-on" name="on" type="date" />
        </div>
        <fieldset className="m-0 flex flex-wrap items-center gap-[var(--space-1)] border-0 p-0">
          <legend className="mb-[var(--space-1)] text-[length:var(--text-label)]">Who it is for</legend>
          <button type="button" className={picked.length ? "chip" : "chip on"} aria-pressed={!picked.length} onClick={() => setPicked([])}>
            Whole school
          </button>
          {grades.map((g) => (
            <button key={g.code} type="button" className={picked.includes(g.code) ? "chip on" : "chip"} aria-pressed={picked.includes(g.code)} onClick={() => toggle(g.code)}>
              {g.name}
            </button>
          ))}
          {picked.map((c) => (
            <input key={c} type="hidden" name="grade" value={c} />
          ))}
        </fieldset>
        <div>
          <ActionButton kind="send" primary type="button" onClick={ask}>
            Publish
          </ActionButton>
        </div>
      </form>
      <Dialog open={asking} onClose={() => setAsking(false)} title="Publish this notice?">
        <p>
          {families === 1 ? "1 family" : `${families ?? 0} families`} will see this on their Home page.
        </p>
        <div className="mt-[var(--space-3)] flex flex-wrap gap-[var(--space-2)]">
          <ActionButton kind="send" type="submit" form="notice-form">
            Yes, publish
          </ActionButton>
          <Button type="button" variant="outline" onClick={() => setAsking(false)}>
            Not yet
          </Button>
        </div>
      </Dialog>
    </>
  );
}

export function WithdrawButton({ id, title }: { id: string; title: string }) {
  const [asking, setAsking] = useState(false);
  return (
    <>
      <Button type="button" variant="outline" onClick={() => setAsking(true)}>
        Withdraw
      </Button>
      <Dialog open={asking} onClose={() => setAsking(false)} title="Withdraw this notice?">
        <form action={withdrawNotice} className="grid gap-[var(--space-3)]">
          <input type="hidden" name="id" value={id} />
          <p>{title} will leave every family&apos;s Home page. It stays in this list.</p>
          <div className="flex flex-wrap gap-[var(--space-2)]">
            <Button type="submit">Yes, withdraw</Button>
            <Button type="button" variant="outline" onClick={() => setAsking(false)}>
              Not yet
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
