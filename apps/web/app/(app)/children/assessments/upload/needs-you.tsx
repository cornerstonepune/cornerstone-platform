import Link from "@/components/link";
import type { Offer, Waiting } from "@/lib/queries-upload";
import { placePage } from "./actions";

// Pages to name (ADR 0184, reworded 16 Dec 2026 after educators were lost on "no code read" and "Place page"): every page whose printed
// code could not be read, one card each, newest file first. The card shows the page big enough to read the child's name, asks "Whose
// paper is this?" and offers the children whose papers are in this week's files (a paper short of a page first). Typing the code and
// "not an answer page" sit folded under it. What the engine says back about a page is said on that page's card, in plain words.
const keyOf = (w: Waiting) => `${w.run}:${w.page}`;
const shortFile = (f: string) => (f.length > 36 ? `${f.slice(0, 22)}…${f.slice(-12)}` : f);
const PER = 10;
const HINT = "text-[length:var(--text-label)] text-ink-soft";
const ERR = "text-[length:var(--text-label)] text-[color:var(--state-late)]";

export function NeedsYou({ waiting, offers, from, place, why, page = 1, at }: {
  waiting: Waiting[];
  offers: Offer[];
  from: string;
  place?: string;
  why?: string;
  page?: number;
  at: (place?: string, page?: number) => string;
}) {
  const shown = waiting.slice((page - 1) * PER, page * PER);
  const pages = Math.ceil(waiting.length / PER);
  // a paper short of a page is most likely the one a page without its code belongs to: those come first
  const short = offers.flatMap((o) => o.copies.filter((c) => c.short).map((c) => ({ ...c, assessment: o.assessment })));
  return (
    <section aria-label="Pages to name" className="grid min-w-0 gap-[var(--space-3)]">
      <h2>{waiting.length === 0 ? "No pages to name" : `${waiting.length} ${waiting.length === 1 ? "page needs" : "pages need"} a name`}</h2>
      {waiting.length === 0 ? (
        <p className="text-ink-soft">Every page found its child. Nothing to do here.</p>
      ) : (
        <>
          <p className={HINT}>
            The code printed at the top of these pages could not be read (blurred, cut off or covered), so we don&rsquo;t know whose they are. Look at each page, pick
            the child, and it is marked with the rest of their paper.
          </p>
          <ul aria-label="Pages to name" className="grid gap-[var(--space-3)]">
            {shown.map((w, i) => (
              <li key={keyOf(w)} data-waiting={keyOf(w)} className="grid gap-[var(--space-2)] border-b border-line pb-[var(--space-3)] sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-[var(--space-3)]">
                <a href={`/api/scan-run/${w.run}/${w.page}`} target="_blank" rel="noreferrer" aria-label={`Open page ${w.page} bigger`}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- a scan the engine draws, never a static asset */}
                  <img src={`/api/scan-run/${w.run}/${w.page}`} alt={`Page ${w.page} of ${w.file}`} loading="lazy" className="max-h-60 w-auto max-w-full" />
                </a>
                <div className="grid min-w-0 content-start gap-[var(--space-2)]">
                  <h3>
                    Whose paper is this? <span className="font-normal text-ink-soft">Page {w.page} of <span title={w.file}>{shortFile(w.file)}</span></span>
                  </h3>
                  {keyOf(w) === place && why ? (
                    <p role="alert" className={ERR}>
                      {why}
                    </p>
                  ) : null}
                  {w.running ? (
                    <p className={HINT}>This file is being read now. Come back in a minute.</p>
                  ) : (
                    <>
                      <form action={placePage} aria-label={`Whose paper is page ${w.page} of ${w.file}?`} className="flex flex-wrap items-end gap-[var(--space-2)]">
                        <input type="hidden" name="run" value={w.run} />
                        <input type="hidden" name="page" value={w.page} />
                        <input type="hidden" name="from" value={from} />
                        <input type="hidden" name="how" value="copy" />
                        <label className="grid min-w-0 max-w-md flex-1 gap-[var(--space-0)] text-[length:var(--text-label)]">
                          Child
                          <select name="copy" required defaultValue="" className="select w-full">
                            <option value="" disabled>
                              Choose the child…
                            </option>
                            {short.length ? (
                              <optgroup label="Paper missing a page (most likely)">
                                {short.map((c) => (
                                  <option key={`s-${c.code}`} value={c.code}>
                                    {c.who} · {c.assessment}
                                  </option>
                                ))}
                              </optgroup>
                            ) : null}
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
                        <button type="submit" className={i ? "btn secondary" : "btn"}>
                          Save
                        </button>
                      </form>
                      <details>
                        <summary className={`cursor-pointer ${HINT}`}>Child not in the list, or not an answer page?</summary>
                        <div className="mt-[var(--space-2)] grid gap-[var(--space-2)]">
                          <form action={placePage} aria-label={`Type the code on page ${w.page} of ${w.file}`} className="flex flex-wrap items-end gap-[var(--space-2)]">
                            <input type="hidden" name="run" value={w.run} />
                            <input type="hidden" name="page" value={w.page} />
                            <input type="hidden" name="from" value={from} />
                            <input type="hidden" name="how" value="code" />
                            <label className="grid gap-[var(--space-0)] text-[length:var(--text-label)]">
                              Code printed on the page (like CS3DB381)
                              <input name="code" required size={12} maxLength={20} autoComplete="off" className="input" />
                            </label>
                            <button type="submit" className="btn secondary">
                              Use this code
                            </button>
                          </form>
                          <form action={placePage} aria-label={`Page ${w.page} of ${w.file} is not an answer page`}>
                            <input type="hidden" name="run" value={w.run} />
                            <input type="hidden" name="page" value={w.page} />
                            <input type="hidden" name="from" value={from} />
                            <input type="hidden" name="how" value="skip" />
                            <button type="submit" className="btn secondary">
                              Not an answer page (a cover, a blank)
                            </button>
                          </form>
                        </div>
                      </details>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {pages > 1 ? (
            <nav aria-label="More pages to name" className="flex gap-[var(--space-2)]">
              {page > 1 ? <Link href={at(undefined, page - 1)} className="btn secondary">← Earlier</Link> : null}
              {page < pages ? <Link href={at(undefined, page + 1)} className="btn secondary">More pages →</Link> : null}
            </nav>
          ) : null}
        </>
      )}
    </section>
  );
}
