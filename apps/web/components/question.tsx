import { Fragment, type ReactNode } from "react";
import Link from "@/components/link";
import { Chunking, DivisionLayout, LongDivision } from "@/components/methods";
import { Drawn, Grid, Lattice, Stem } from "@/components/pictures";
import type { ItemResponse, ItemRow, Mistake, Printed } from "@/lib/queries-bank";

// The kinds of question on the school's own papers, read before our printed sheets; the bank's are rows
// (`question_type`, `lib/question-types.ts`).
const EARLIER: Record<string, string> = {
  legacy_bare: "sum (earlier paper)",
  legacy_missing: "missing number (earlier paper)",
  legacy_word: "word problem (earlier paper)",
  legacy_text: "written answer (earlier paper)",
};
/** A kind of question (`item.fmt`) in the school's words: the bank's (`questionKinds().words`), an earlier paper's, or
 *  its own name spelt out. */
export const kindWords = (words: Record<string, string>, fmt: string) =>
  words[fmt] ?? EARLIER[fmt] ?? fmt.replace(/_/g, " ");

const SIGN: Record<string, string> = { "-": "−", "*": "×" };
const sign = (op?: string) => (op ? (SIGN[op] ?? op) : "");

// A number by its places, its zero places left out (23 → 20, 3), as a written method partitions it
// (engine/assess/written_methods.py).
const parts = (n: number) =>
  String(n)
    .split("")
    .map((d, i, all) => Number(d) * 10 ** (all.length - 1 - i))
    .filter((p) => p > 0);

// A written method's steps, each as the paper prints it with a blank to fill, then the total. A part of a division that
// leaves a remainder has its "r" blank beside it (85 ÷ 4: 5 ÷ 4 = ___ r ___).
function Steps({ it, plain }: { it: ItemRow; plain?: boolean }) {
  const rids = new Set(it.responses.map((r) => r.rid));
  return (
    <span className="grid gap-[var(--space-0)]">
      {it.responses
        .filter((r) => r.rid !== "ans" && r.rid !== "rem" && !(r.rid.endsWith("r") && rids.has(r.rid.slice(0, -1))))
        .map((r) => (
          <span key={r.rid} className="fact">
            {plain ? (r.label ?? "").replace(/ =$/, "") : r.label} ___{rids.has(`${r.rid}r`) ? " r ___" : null}
          </span>
        ))}
    </span>
  );
}

/** The question as the child meets it on the page — the sum, the sentence, the wall — never a code. */
export function Question({ it }: { it: ItemRow }) {
  const s = it.spec;
  // a drawing with the sentence the paper prints above it ("Add them in the easiest order."), when it has one: the
  // sentence is the question, and the bank's search finds a question by it
  const said = (drawing: ReactNode) => (it.stem ? <Stem text={it.stem}>{drawing}</Stem> : drawing);
  if (s.printed) return <PrintedQuestion ask={it.stem} p={s.printed} />;
  switch (it.fmt) {
    case "figure":
      // a shape, a clock, a calendar or a tally (ADR 0244): its picture is the paper's own, drawn by the engine, loaded only as it scrolls
      // into view (a list holds up to 200); the sentence stays as words, which the bank's search finds
      return said(
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`/api/question/${encodeURIComponent(it.item_key)}`} alt="The question's picture, as the paper prints it" loading="lazy" className={`mt-[var(--space-1)] block w-full max-w-xs${it.stem ? " max-md:hidden" : ""}`} data-figure />,
      );
    case "column_grid":
      return said(
        s.op === "÷" ? (
          <DivisionLayout a={s.a ?? 0} b={s.b ?? 0} rem={leaves(it)} />
        ) : (
          <Column numbers={s.addends ?? [s.a ?? 0, s.b ?? 0]} op={sign(s.op)} />
        ),
      );
    case "bare_sum":
      // asked in words, the sentence alone ("How many 6s make 42?"): the sign would give it away
      if (s.text) return <span>{s.text}</span>;
      return said(
        <span className="fact">
          {s.addends ? s.addends.join(` ${sign(s.op)} `) : `${s.a} ${sign(s.op)} ${s.b}`} = ___
          {leaves(it) ? " r ___" : null}
        </span>,
      );
    case "missing_digit":
      // a division is its sentence (7□ ÷ 4 = 18), never a column
      return s.shape || s.op === "÷" ? (
        <span>{it.stem}</span>
      ) : (
        said(<Column numbers={[s.a ?? "", s.b ?? ""]} op={sign(s.op)} result={s.c} />)
      );
    case "equation":
      return (
        <Stem text={it.stem}>
          <span className="fact">{s.text}</span>
        </Stem>
      );
    case "fact_family":
    case "inverse_check":
      // the table backwards is its two sentences (42 ÷ 6 = □, 6 × □ = 42); a check of a claimed answer says its sum
      if (!s.facts) return <span>{it.stem}</span>;
      return (
        <Stem text={it.stem}>
          <span className="fact grid gap-[var(--space-0)]">
            {(s.facts ?? []).map((f: string) => (
              <span key={f}>{f}</span>
            ))}
          </span>
        </Stem>
      );
    case "choose_estimate":
      return (
        <Stem text={it.stem}>
          <span className="fact">{(s.options ?? []).join(" · ")}</span>
        </Stem>
      );
    case "card":
      // a kind that is a row (ADR 0075): its sentence is its numbers ("2 × 3 × 4 = □") under its instruction, or the
      // stem itself where the stem already says it (a story, a list to write)
      return s.text && !it.stem.includes(s.text) ? said(<span className="fact">{s.text}</span>) : <span>{it.stem}</span>;
    case "missing_number":
      // a missing row is its sentence above its sum ("Write the missing row."); a number sentence is its own question
      return s.text && s.text !== it.stem ? said(<span className="fact">{s.text}</span>) : <span className="fact">{s.text ?? it.stem}</span>;
    case "number_wall":
      return (
        <Stem text={it.stem}>
          <Wall base={s.base ?? []} />
        </Stem>
      );
    case "tally":
    case "equal_groups":
    case "skip_counting":
    case "multiplication_square":
    case "repeated_subtraction":
      return <Drawn it={it} />;
    case "partitioning":
      return (
        <Stem text={it.stem}>
          <Steps it={it} />
          <span className="fact">
            {s.a} {sign(s.op)} {s.b} = ___{leaves(it) ? " r ___" : null}
          </span>
        </Stem>
      );
    case "chunking":
      return (
        <Stem text={it.stem}>
          <Chunking it={it} />
        </Stem>
      );
    case "long_division":
      return (
        <Stem text={it.stem}>
          <LongDivision it={it} />
        </Stem>
      );
    case "expanded_columns":
      return (
        <Stem text={it.stem}>
          <Column numbers={[s.a ?? 0, s.b ?? 0]} op="×" />
          <Steps it={it} plain />
          <span className="fact">total ___</span>
        </Stem>
      );
    case "grid_method": {
      const [a, b] = [Number(s.a), Number(s.b)];
      const onTop = parts(a).length >= parts(b).length;
      return (
        <Stem text={it.stem}>
          <Grid a={a} b={b} top={onTop ? parts(a) : parts(b)} side={onTop ? parts(b) : parts(a)} />
          <span className="fact">{a} × {b} = ___</span>
        </Stem>
      );
    }
    case "lattice":
      return (
        <Stem text={it.stem}>
          <Lattice a={Number(s.a)} b={Number(s.b)} />
          <span className="fact">{s.a} × {s.b} = ___</span>
        </Stem>
      );
    case "efficient_method":
      // a mental method: each step and the answer the sum it works out, a blank beside it (goals/md4a-mental-methods.yaml);
      // addition's quickest way names no step, so it is its sentence alone
      return (
        <Stem text={it.stem}>
          <span className="grid gap-[var(--space-0)]">
            {it.responses
              .filter((r) => r.label)
              .map((r) => (
                <span key={r.rid} className="fact">
                  {r.label} ___
                </span>
              ))}
          </span>
        </Stem>
      );
    case "balance_scale":
      return (
        <Stem text={it.stem}>
          <span className="fact">
            {(s.left ?? []).map(box).join(" + ")} = {(s.right ?? []).map(box).join(" + ")}
          </span>
        </Stem>
      );
    default:
      // A story that says "the table shows…" carries its numbers in the table, not the sentence.
      return s.table ? (
        <Stem text={it.stem}>
          <span className="fact grid w-fit grid-cols-[auto_auto] gap-x-4">
            {s.table.map(([label, n]) => (
              <Fragment key={label}>
                <span>{label}</span>
                <span className="text-right">{n}</span>
              </Fragment>
            ))}
          </span>
        </Stem>
      ) : (
        <span>{it.stem || s.question || s.text}</span>
      );
  }
}

const box = (n: number | null) => (n === null ? "□" : String(n));

// An English question as its paper prints it (goals/smp_skill_shows_its_samples.yaml): the passage first, then what the
// child is told to do, the sentence, and the words in the box, or the two columns to join.
function PrintedQuestion({ ask, p }: { ask: string; p: Printed }) {
  const o = p.options;
  return (
    <span className="grid gap-[var(--space-1)]">
      {p.passage ? (
        <span className="grid gap-1 border-l-2 border-basalt/25 pl-3" aria-label="The passage">
          <span className="font-semibold">{p.passage.title}</span>
          {p.passage.text.split("\n\n").map((para, i) => (
            <span key={i}>{para}</span>
          ))}
        </span>
      ) : null}
      <span>{ask}</span>
      {p.text ? <span className="fact">{p.text}</span> : null}
      {Array.isArray(o) ? (
        <span className="flex flex-wrap gap-2" aria-label="The words in the box">
          {o.map((w) => (
            <span key={w} className="fact border border-basalt/35 px-2">
              {w}
            </span>
          ))}
        </span>
      ) : o ? (
        <span className="fact grid w-fit grid-cols-[auto_auto] gap-x-10" aria-label="Join each word to its pair">
          {o.left.map((l, i) => (
            <Fragment key={l}>
              <span>{l}</span>
              <span>{o.right[i]}</span>
            </Fragment>
          ))}
        </span>
      ) : null}
    </span>
  );
}

// A division that leaves a remainder asks for it in a box of its own, after "r" (ADR 0056).
const leaves = (it: ItemRow) => it.responses.some((r) => r.rid === "rem");

// Numbers stacked on their place-value columns, the sign beside the last, a line to write under.
function Column({ numbers, op, result }: { numbers: (number | string)[]; op: string; result?: string }) {
  return (
    <span className="fact inline-grid justify-items-end leading-[1.45]">
      {numbers.map((n, i) => (
        <span key={i}>{i === numbers.length - 1 ? `${op} ${n}` : n}</span>
      ))}
      <span className="h-[1.3em] w-full border-t border-basalt/60">{result ?? null}</span>
    </span>
  );
}

// A wall of bricks: the given numbers along the bottom, an empty brick for every sum above.
function Wall({ base }: { base: number[] }) {
  return (
    <span className="grid justify-items-center gap-[var(--space-0)]">
      {base.map((_, row) => (
        <span key={row} className="flex gap-[var(--space-0)]">
          {Array.from({ length: row + 1 }, (_, j) => (
            <span key={j} className="fact h-[1.8em] min-w-10 border border-basalt/35 px-1 text-center leading-[1.7em]">
              {row === base.length - 1 ? base[j] : null}
            </span>
          ))}
        </span>
      ))}
    </span>
  );
}

// What a person reads an explanation against. A worked answer's "why" is read against its planted mistake's own row,
// named beside it (`Mistakes`): never the name a question stored before M3b3, a copy the code kept, which could say
// otherwise than the row the school edits (goals/md3b3-divide-mistakes-and-stories.yaml).
const looksFor = (it: ItemRow, r: ItemResponse) => (it.spec.planted ? "Names the mistake its worked answer shows" : r.rubric);

/** Everything the child writes for this question, each part named: an estimate and an exact answer
 *  are two answers, and an explanation is read by a person against its rubric (shown in full with
 *  `rubric`, as a hover otherwise). */
export function Answers({ it, rubric = false }: { it: ItemRow; rubric?: boolean }) {
  return (
    <span className="grid gap-[var(--space-0)]">
      {it.responses.map((r) => (
        <span key={r.rid}>
          {r.label ? <span className="text-basalt/62">{r.label} </span> : null}
          {r.answer !== null ? (
            <span className="fact">
              {r.answer}
              {r.tolerance ? ` (±${r.tolerance})` : ""}
            </span>
          ) : (
            <span className="note" title={looksFor(it, r) ?? undefined}>
              in words · an educator reads it
              {rubric && looksFor(it, r) ? <span className="block text-basalt/70">Looks for: {looksFor(it, r)}</span> : null}
            </span>
          )}
        </span>
      ))}
    </span>
  );
}

/** A mistake as this question's own operation names it. Where the question does not record one and
 *  the name depends on it, there is no name to give: another operation's name would be a wrong
 *  statement about the child. `book` is `mistakeBook()`. */
export function mistakeOf(book: Record<string, Mistake>, code: string, op?: string): Mistake | undefined {
  return book[`${code}@${op}`] ?? book[`${code}@any`] ?? book[code];
}

/** The wrong answers this question was built to recognise, each with the named mistake behind it —
 *  and, for find-the-mistake, the mistake its worked example shows. Named mistakes lead; a code with
 *  no name for this question stands in as provenance and goes last. `more` links the rest. */
export function Mistakes({
  it,
  book,
  max = 2,
  more,
}: {
  it: ItemRow;
  book: Record<string, Mistake>;
  max?: number;
  more?: string;
}) {
  const name = (code: string) => mistakeOf(book, code, it.spec.op)?.name;
  const label = (code: string) => name(code) ?? <span className="fact text-[length:var(--text-caption)]">{code}</span>;
  const caught = it.responses
    .flatMap((r) => Object.entries(r.misconceptions ?? {}))
    .sort(([a], [b]) => Number(!name(a)) - Number(!name(b)));
  const planted = it.spec.planted;
  if (!caught.length && !planted) return <span className="note">—</span>;
  const rest = caught.length - max;
  return (
    <span className="grid gap-[var(--space-0)] text-[length:var(--text-caption)] leading-[1.6]">
      {planted ? (
        <span>
          <span className="text-basalt/62">shows · </span>
          {label(planted)}
        </span>
      ) : null}
      {caught.slice(0, max).map(([code, wrong], i) => (
        <span key={`${code}-${i}`}>
          <span className="fact">{wrong}</span>
          <span className="text-basalt/62"> · {label(code)}</span>
        </span>
      ))}
      {rest > 0 ? more ? <Link href={more}>+{rest} more</Link> : <span className="note">+{rest} more</span> : null}
    </span>
  );
}
