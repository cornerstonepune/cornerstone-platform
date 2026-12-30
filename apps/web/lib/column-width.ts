import { isValidElement, type ReactElement, type ReactNode } from "react";
import type { Column } from "@/lib/ux-rules";

// How wide a table's column is (components/data-table.tsx): read from what its cells say, so a page never guesses it. A page's own `width` is the least a
// column takes, never the most. A column of short words takes the room of its longest; one of longer words asks for its longest line (`fit`), so the table
// grows to it, up to the page's width, before anything wraps (Nimish, 29 Dec 2026: a child's name on two lines in a table that ended halfway across).

/** One letter of the table's text, the room at a cell's two sides, and the face before a person's name (blocks.css), in rem. */
const LETTER = 0.5;
const SIDES = 2;
/** The same two sides, and one letter of a heading, at their tightest (blocks.css, `table.grid`). */
const TIGHT = 1.5;
const HEAD = 0.42;
const FACE = 2.25;
/** Wider than this, in rem, a column holds sentences: they wrap, and the column takes what is left. */
const SENTENCE = 22;
/** A name, or a few words, stands on one line up to this, in rem; past it, on two. */
const NAME = 16;
/** The picture before a state's words. */
const ICON = 1.5;
/** Short of room, a column of words keeps this much, in rem, or its longest word if that is longer. */
const KEEP = 8;
/** Up to this many letters a cell is a few words, not a sentence. */
const SHORT = 20;
/** The room a table has on a laptop, and the most a few words keep of it, in rem, beside a sentence that needs more. */
const PAGE = 72;
const TWO = 11;
/** A sentence is read on lines no longer than this, in rem: past it, it wraps. */
export const LONGEST = 44;

/** Words only a screen reader hears take no room. */
const unseen = (node: ReactNode): boolean => isValidElement<{ className?: unknown }>(node) && /(^|\s)(b-vh|sr-only)(\s|$)/.test(String(node.props.className ?? ""));

/** The words a cell draws, as far as they can be read before it is drawn: its text, and the words given to a chip or a button. */
export function wordsOf(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(wordsOf).filter(Boolean).join(" ");
  if (!isValidElement<{ children?: ReactNode; words?: unknown; label?: unknown }>(node) || unseen(node)) return "";
  const { children, words, label } = node.props;
  return wordsOf(children) || [words, label].filter((x) => typeof x === "string").join(" ");
}

/** A part of a cell that starts a line of its own: a block, or a part a page puts on its own line. */
const ownLine = (node: ReactNode): boolean =>
  isValidElement<{ className?: unknown }>(node) && (["div", "p", "ul", "ol", "li", "br", "form", "small"].includes(String(node.type)) || /(^|\s)block(\s|$)/.test(String(node.props.className ?? "")));

const titled = (n: ReactNode): n is ReactElement<{ title: ReactNode; lead?: ReactNode; cue?: unknown }> => isValidElement<{ title?: ReactNode }>(n) && typeof n.type === "function" && !!n.props.title;

/** The words of a cell, line by line, as the page breaks them itself: a name with its number under it is as wide as the longer of the two. */
export function linesOf(node: ReactNode): string[] {
  const lines = [""];
  const walk = (n: ReactNode) => {
    if (Array.isArray(n)) return n.forEach(walk);
    if (unseen(n)) return;
    const own = ownLine(n);
    if (own) lines.push("");
    const inside = isValidElement<{ children?: ReactNode }>(n) ? n.props.children : null;
    // a part of the kit given a title (CueRow) writes it on a line of its own, over what it holds
    if (titled(n)) lines.push(...linesOf(n.props.title), "");
    // what a grid holds stands one under the other
    const stacked = isValidElement<{ className?: unknown }>(n) && /(^|\s)grid(\s|$)/.test(String(n.props.className ?? "")) && !/grid-cols/.test(String(n.props.className));
    if (stacked && Array.isArray(inside)) inside.forEach((x) => (lines.push(""), walk(x)));
    else if (inside != null && typeof inside !== "function") walk(inside);
    else lines[lines.length - 1] += `${lines[lines.length - 1] ? " " : ""}${wordsOf(n)}`;
    if (own) lines.push("");
  };
  walk(node);
  return lines.map((l) => l.trim()).filter(Boolean);
}

/** A cell with a box to type in. What the row says changes as it is typed, so the columns of such a table keep the widths the page gave them:
 *  one that grew under the pointer moved the button away between the press and its release, and the press was lost. */
const typedIn = (n: ReactNode): boolean =>
  Array.isArray(n) ? n.some(typedIn) : isValidElement<{ children?: ReactNode; type?: unknown }>(n) && ((n.type === "input" && !["checkbox", "hidden"].includes(String(n.props.type))) || n.type === "textarea" || typedIn(n.props.children));

/** Whether a cell holds one person's name, and nothing else (an EntityLink of a child, a family or a member of staff). */
const isName = (node: ReactNode): boolean => isValidElement<{ kind?: unknown; children?: ReactNode }>(node) && ["child", "staff", "family"].includes(String(node.props.kind)) && !!wordsOf(node);

/** An address or a code with no place to break a line: the one kind of word that may be broken inside. */
export const unbroken = (v: unknown): boolean => typeof v === "string" && v.split(/\s+/).some((w) => w.length > 24);

/** A date or a phone number as a value: read on one line, and "01-Jun-2026" breaks at its hyphens. */
export const oneLine = (v: unknown): boolean => typeof v === "string" && /^(\d{1,2}[- ][A-Z][a-z]{2}([- ]\d{4})?|\+?[\d ]{8,16})$/.test(v.trim());

/** A column with its width settled: `width` what it asks for (none: a column of longer words), `least` what the table keeps for it before it scrolls,
 *  `fit` the room its longest line takes, which the table grows to while the page has it; `guessed` when only its value could be read, not what it draws. */
export type Sized<T> = Column<T> & { least?: string; fit?: string; guessed?: boolean };

/** A cell says less than its value does: part of it is drawn by a component of the page's own (a printed question), which nothing here can read. */
const partRead = <T,>(c: Column<T>, r: T): boolean => {
  const value = c.cell ? c.value(r) : null;
  return typeof value === "string" && value.length > wordsOf(c.cell!(r)).length;
};

export function sized<T>(cols: readonly Column<T>[], rows: readonly T[]): Sized<T>[] {
  const still = rows.some((r) => cols.some((c) => c.cell && typedIn(c.cell(r))));
  const all = cols.map((c): Sized<T> => ({ ...measure(c, rows, still), ...(!c.width && rows.some((r) => partRead(c, r)) ? { guessed: true } : {}) }));
  // beside a column whose sentences wrap, no other column keeps room its own words do not use ("English" in 10rem, beside a skill on five lines)
  if (!all.some((c) => c.fit && !c.width)) return all;
  // and when the page cannot hold every line, a column of a few words stands on two, so the sentence is not the one squeezed into five
  const rem = (x?: string) => (x && /^[\d.]+rem$/.test(x) ? parseFloat(x) : 0);
  const tight = all.reduce((sum, c) => sum + (rem(c.width) || rem(c.fit)), 0) > PAGE;
  // several sentences on a full page: the one with the most to say has the room, and the others keep the width their page gave them
  // (Assessments: Progress took 255 px while the topic's name broke in 105)
  const free = all.filter((c) => !c.width && c.fit);
  const main = free.reduce((a, b) => (rem(b.fit) > rem(a.fit) ? b : a));
  return all.map((c, i) => {
    if (tight && !c.width && c.fit && c !== main && rem(cols[i].width)) return { ...c, width: cols[i].width, fit: undefined };
    const need = rem(c.width) && !(still && c.status) ? needs(cols[i], rows, tight) : null;
    if (!need) return c;
    const words = tight && !c.guessed && !c.num && !c.status && !cols[i].width && need > TWO && !rows.some((r) => isName(c.cell?.(r)));
    const width = Math.min(rem(c.width), words ? Math.max(TWO, need / 2 + SIDES) : need);
    return width < rem(c.width) ? { ...c, width: `${width}rem`, least: `min(${c.least ?? c.width}, ${width}rem)` } : c;
  });
}

/** Every part of a cell is plain text, with no chip, face or button of the kit in it. */
const plain = (n: ReactNode): boolean =>
  Array.isArray(n) ? n.every(plain) : !isValidElement<{ children?: ReactNode; className?: unknown }>(n) || (typeof n.type === "string" && !/chip|tag|btn/.test(String(n.props.className ?? "")) && plain(n.props.children));

/** The most a column of values can use, in rem: its longest line, and the chip and the picture it may stand in; `tight` counts a letter at its real width.
 *  None when a row has no value to read (a column of buttons). */
function needs<T>(c: Column<T>, rows: readonly T[], tight: boolean): number | null {
  const cells = rows.map((r) => (c.cell ? c.cell(r) : c.value(r)));
  if (!rows.length || rows.some((r) => c.value(r) == null)) return null;
  const letters = cells.flatMap((x, i) => [...linesOf(x), ...(wordsOf(x).length < String(c.value(rows[i])).length ? [String(c.value(rows[i]))] : [])].map((l) => l.length));
  const parts = cells.every(plain) ? 0 : FACE + (cells.some((x) => !wordsOf(x)) ? ICON : 0);
  return Math.max(Math.max(0, ...letters) * (tight ? 0.47 : LETTER) + SIDES, c.label.length * (tight ? HEAD : LETTER) + (tight ? TIGHT : SIDES)) + (c.tip || parts ? Math.max(parts, FACE) : 0);
}

function measure<T>(c: Column<T>, rows: readonly T[], still: boolean): Sized<T> {
  // a cell drawn by a part of the page's own (TotalName) cannot be read before it is drawn: its value says at least some of its words
  let guessed = false;
  const drawn = rows.map((r) => {
    const cell = c.cell ? c.cell(r) : c.value(r);
    const value = c.value(r);
    if (!cell || typeof value !== "string" || !value || wordsOf(cell)) return cell;
    guessed = true;
    return value;
  });
  const letters = Math.max(0, ...drawn.flatMap((d) => linesOf(d).map((l) => l.length)));
  const word = Math.max(0, ...drawn.flatMap((d) => wordsOf(d).split(/\s+/).map((w) => (w.length > 24 ? 0 : w.length))));
  const name = drawn.some(isName);
  const picture = name || drawn.some((d) => titled(d) && (d.props.lead || d.props.cue));
  const rem = Math.max(letters * LETTER + (picture ? FACE : 0), c.label.length * LETTER + (c.tip ? FACE : 0)) + SIDES;
  // short of room, words wrap before the table scrolls sideways; a heading, a number or a state keeps its line, and gives up only the room beside it
  const head = c.label.length * HEAD + (c.tip ? FACE : 0) + TIGHT;
  const line = Math.max(head, letters * LETTER + TIGHT + (c.status ? ICON : 0));
  // (a state with a sentence under it is words: the sentence wraps, the state above it does not)
  const least = c.num || (c.status && letters <= SHORT) ? line : Math.min(line, Math.max(KEEP, head, word * LETTER + TIGHT));
  // (what could be read may still be a sentence: why a line was reversed, under a tag, beside rows with a tag alone)
  const read = Math.max(0, ...rows.flatMap((r, i) => (c.cell && !wordsOf(c.cell(r)) ? [] : linesOf(drawn[i]).map((l) => l.length)))) * LETTER + SIDES;
  if (still && c.status && c.width) return { ...c, least: c.width };
  if (guessed && !(c.width && !c.num && read > SENTENCE && read > parseFloat(c.width))) return c.width ? { ...c, least: c.width } : { ...c, fit: `${Math.max(NAME + SIDES, Math.min(rem, LONGEST))}rem` };
  // a few words that need more than the page asked for get it ("Grade 1 Gurukul" in 7rem broke over two lines with half the page empty), and give it back first
  if (c.width && !name && letters && rem <= NAME && rem > parseFloat(c.width) && /^[\d.]+rem$/.test(c.width)) return { ...c, width: `${rem}rem`, least: `${Math.min(least, parseFloat(c.width))}rem` };
  // longer words than the page's own width holds: the column is free to take its longest line, and that width is only the least it keeps
  // (not a column of buttons, which has no value of its own: its width is the page's)
  if (c.width && !name && !c.num && rows.some((r) => c.value(r) != null) && rem > NAME && rem > parseFloat(c.width) && /^[\d.]+rem$/.test(c.width)) return { ...c, width: undefined, least: `min(${c.width}, ${least}rem)`, fit: `${Math.min(rem, LONGEST)}rem` };
  // so is a person's name longer than one line of a name usually is
  if (name && rem > NAME) return { ...c, width: undefined, least: `${least}rem`, fit: `${rem}rem` };
  if (c.width) return { ...c, width: name ? `max(${c.width}, ${Math.min(rem, NAME)}rem)` : c.width, least: letters ? `min(${c.width}, ${least}rem)` : c.width };
  // nothing could be read (a picture, a form), or sentences: the column takes what the others leave
  if (!letters) return { ...c };
  if (rem > SENTENCE) return { ...c, fit: `${Math.min(rem, LONGEST)}rem` };
  return { ...c, width: `${rem}rem`, least: `${least}rem` };
}
