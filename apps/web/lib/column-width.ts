import { isValidElement, type ReactNode } from "react";
import type { Column } from "@/lib/ux-rules";

// How wide a table's column is (components/data-table.tsx): read from what its cells say, so a page never guesses it. A page's own `width` is the least a
// column takes. Without one, a column of short words takes the room of its longest, and only a column of sentences is left free to take what the others leave.

/** One letter of the table's text, the room at a cell's two sides, and the face before a person's name (blocks.css), in rem. */
const LETTER = 0.5;
const SIDES = 2;
/** The same two sides, and one letter of a heading, at their tightest (blocks.css, `table.grid`). */
const TIGHT = 1.5;
const HEAD = 0.42;
const FACE = 2.25;
/** Wider than this, in rem, a column holds sentences: they wrap, and the column takes what is left. */
const SENTENCE = 22;
/** A person's or a class's name stands on one line up to this, in rem; past it, on two. */
const NAME = 16;
/** The picture before a state's words. */
const ICON = 1.5;
/** Short of room, a column of words keeps this much, in rem, or its longest word if that is longer. */
const KEEP = 8;
/** Up to this many letters a cell is a few words, not a sentence. */
const SHORT = 20;

/** The words a cell draws, as far as they can be read before it is drawn: its text, and the words given to a chip or a button. */
export function wordsOf(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(wordsOf).filter(Boolean).join(" ");
  if (!isValidElement<{ children?: ReactNode; words?: unknown; label?: unknown }>(node)) return "";
  const { children, words, label } = node.props;
  return wordsOf(children) || [words, label].filter((x) => typeof x === "string").join(" ");
}

/** Whether a cell holds one person's name, and nothing else (an EntityLink of a child, a family or a member of staff). */
const isName = (node: ReactNode): boolean => isValidElement<{ kind?: unknown; children?: ReactNode }>(node) && ["child", "staff", "family"].includes(String(node.props.kind)) && !!wordsOf(node);

/** An address or a code with no place to break a line: the one kind of word that may be broken inside. */
export const unbroken = (v: unknown): boolean => typeof v === "string" && v.split(/\s+/).some((w) => w.length > 24);

/** A date or a phone number as a value: read on one line, and "01-Jun-2026" breaks at its hyphens. */
export const oneLine = (v: unknown): boolean => typeof v === "string" && /^(\d{1,2}[- ][A-Z][a-z]{2}([- ]\d{4})?|\+?[\d ]{8,16})$/.test(v.trim());

/** A column with its width settled: `width` what it asks for (none: a column of sentences), `least` what the table keeps for it before it scrolls. */
export type Sized<T> = Column<T> & { least?: string };

export function sized<T>(cols: readonly Column<T>[], rows: readonly T[]): Sized<T>[] {
  return cols.map((c) => {
    const drawn = rows.map((r) => (c.cell ? c.cell(r) : c.value(r)));
    const letters = Math.max(0, ...drawn.map((d) => wordsOf(d).length));
    const word = Math.max(0, ...drawn.flatMap((d) => wordsOf(d).split(/\s+/).map((w) => (w.length > 24 ? 0 : w.length))));
    const name = drawn.some(isName);
    const rem = Math.max(letters * LETTER + (name ? FACE : 0), c.label.length * LETTER + (c.tip ? FACE : 0)) + SIDES;
    // short of room, words wrap before the table scrolls sideways; a heading, a number or a state keeps its line, and gives up only the room beside it
    const head = c.label.length * HEAD + (c.tip ? FACE : 0) + TIGHT;
    const line = Math.max(head, letters * LETTER + TIGHT + (c.status ? ICON : 0));
    const least = c.num || c.status ? line : Math.min(line, Math.max(KEEP, head, word * LETTER + TIGHT));
    // a few words that need more than the page asked for get it ("Grade 1 Gurukul" in 7rem broke over two lines with half the page empty), and give it back first
    if (c.width && !name && letters && letters <= SHORT && rem > parseFloat(c.width) && /^[\d.]+rem$/.test(c.width)) return { ...c, width: `${rem}rem`, least: `${Math.min(least, parseFloat(c.width))}rem` };
    if (c.width) return { ...c, width: name ? `max(${c.width}, ${Math.min(rem, NAME)}rem)` : c.width, least: letters ? `min(${c.width}, ${least}rem)` : c.width };
    // nothing could be read (a picture, a form), or sentences: the column takes what the others leave
    if (!letters || rem > SENTENCE) return { ...c };
    return { ...c, width: `${rem}rem`, least: `${least}rem` };
  });
}
