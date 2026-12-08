import { Card } from "@/components/cards";
import type { Offer, Waiting } from "@/lib/queries-upload";
import { placePage } from "./actions";

const FIELD = "rounded-[var(--radius-control)] border border-line bg-chalk px-[var(--space-2)] py-[var(--space-1)] text-[length:var(--text-label)]";

// Needs you (ADR 0184, SO-upload-papers): every page no code was read on, newest file first, each with its picture and the three ways a
// person places it: the code printed on it, the child's copy (grouped by assessment, a copy short of a page named first), or "not a paper
// page". The page only sends what a person said; the engine places the page and says in words why it will not.
export function NeedsYou({ waiting, offers, from }: { waiting: Waiting[]; offers: Offer[]; from: string }) {
  const short = offers.flatMap((o) => o.copies.filter((c) => c.short).map((c) => c.who));
  return (
    <section aria-label="Needs you" className="grid min-w-0 gap-[var(--space-2)]">
      <h2>Needs you ({waiting.length})</h2>
      {waiting.length === 0 ? (
        <p className="text-ink-soft">Nothing needs you: every page found its child.</p>
      ) : (
        <ul className="grid gap-[var(--space-2)]">
          {waiting.map((w) => (
            <li key={`${w.run}:${w.page}`}>
              <Card compact className="flex flex-wrap items-start gap-[var(--space-3)]">
                <a href={`/api/scan-run/${w.run}/${w.page}`} target="_blank" rel="noreferrer" aria-label={`See page ${w.page}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- a scan the engine draws, never a static asset */}
                  <img src={`/api/scan-run/${w.run}/${w.page}`} alt={`Page ${w.page} of ${w.file}`} width={120} className="border border-line" />
                </a>
                <div className="min-w-0 flex-1">
                  <p>
                    <strong>Page {w.page}</strong> of <span className="break-all">{w.file}</span>
                  </p>
                  {w.running ? (
                    <p className="text-ink-soft">This file is being read now.</p>
                  ) : (
                    <form action={placePage} aria-label={`Place page ${w.page} of ${w.file}`} className="mt-[var(--space-1)] flex flex-wrap items-end gap-[var(--space-2)]">
                      <input type="hidden" name="run" value={w.run} />
                      <input type="hidden" name="page" value={w.page} />
                      <input type="hidden" name="from" value={from} />
                      <label className="grid gap-[var(--space-0)] text-[length:var(--text-label)]">
                        Code printed on page {w.page}
                        <input name="code" size={10} maxLength={20} placeholder="CS 3DB381" autoComplete="off" className={FIELD} />
                      </label>
                      <button type="submit" name="how" value="code" className="btn">
                        Use this code
                      </button>
                      <label className="grid gap-[var(--space-0)] text-[length:var(--text-label)]">
                        Assessment and child
                        <select name="copy" defaultValue="" className={FIELD}>
                          <option value="">Choose…</option>
                          {offers.map((o) => (
                            <optgroup key={o.assessment} label={o.assessment}>
                              {o.copies.map((c) => (
                                <option key={c.code} value={c.code}>
                                  {c.who}
                                </option>
                              ))}
                            </optgroup>
                          ))}
                        </select>
                      </label>
                      <button type="submit" name="how" value="copy" className="btn secondary">
                        Place it
                      </button>
                      <button type="submit" name="how" value="skip" className="btn secondary">
                        Not a paper page
                      </button>
                    </form>
                  )}
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
      {waiting.length && short.length ? <p className="text-[length:var(--text-label)] text-ink-soft">A page short, listed first: {short.join("; ")}.</p> : null}
    </section>
  );
}
