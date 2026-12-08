"use client";
import { useEffect, useRef, useState } from "react";
import { Card } from "@/components/cards";
import { Button } from "@/components/ui/button";
import { leaveOut } from "./leave-action";
import type { Q } from "./check-rows";

// The dialog of S22 R9a: one question left out of the marks of every child's paper of the assessment, why, and the question's other boxes.
const WHYS = [
  { value: "format", words: "The format confused the children" },
  { value: "printing", words: "A printing mistake" },
  { value: "not_taught", words: "Not taught yet" },
  { value: "other", words: "Something else (say what)" },
] as const;

export function LeaveOut({ q, assessment, words, count, paper, onClose }: { q: Q; assessment: string; words: string; count: number; paper: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [why, setWhy] = useState<(typeof WHYS)[number]["value"]>("format");
  const [say, setSay] = useState("");
  const [also, setAlso] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
  }, []);
  const n = 1 + (also ? q.sisters.length : 0);
  const reason = why === "other" ? say.trim() : WHYS.find((w) => w.value === why)!.words;
  const press = async () => {
    setBusy(true);
    setError("");
    try {
      const r = await leaveOut({ key: assessment, paper, answer: q.id, also: also ? q.sisters.map((s) => s.rid) : [], why, words: reason });
      if (r.ok) return onClose();
      setError(r.error);
    } catch {
      setError("Nothing was left out. Try again.");
    }
    setBusy(false);
  };
  return (
    <Card as="dialog" ref={dialog} aria-labelledby="leave-out-h" className="m-auto w-full max-w-xl" onClose={onClose} data-part="leave-out">
      <h3 id="leave-out-h">Leave question {q.label} out of the marks?</h3>
      <p>
        For every child’s paper in <b>{words}</b> ({count} {count === 1 ? "child" : "children"}), not only this one. Their answers are kept. Each child’s mark and the skill’s count leave {q.label} out. You can put it back.
      </p>
      <p>
        <label htmlFor="leave-out-why"><b>Why</b></label><br />
        <select id="leave-out-why" className="select" value={why} onChange={(e) => setWhy(e.target.value as typeof why)}>
          {WHYS.map((w) => <option key={w.value} value={w.value}>{w.words}</option>)}
        </select>
      </p>
      {why === "other" ? <input className="input" type="text" maxLength={200} placeholder="say what" aria-label="Say why" value={say} onChange={(e) => setSay(e.target.value)} /> : null}
      {q.sisters.length ? (
        <p>
          <b>Also leave out</b><br />
          <label><input type="checkbox" checked={also} onChange={(e) => setAlso(e.target.checked)} /> {q.sisters.map((s) => s.label).join(", ")} (the other boxes of question {q.slot})</label>
        </p>
      ) : null}
      {error ? <p role="alert" className="text-[var(--state-late)]">{error}</p> : null}
      <div className="flex flex-wrap justify-end gap-[var(--space-2)]">
        <Button type="button" variant="secondary" onClick={() => dialog.current?.close()}>Cancel</Button>
        <Button type="button" data-ux="action" disabled={busy || !reason} onClick={press}>{n > 1 ? `Leave out ${n} questions` : `Leave out question ${q.label}`}</Button>
      </div>
    </Card>
  );
}
