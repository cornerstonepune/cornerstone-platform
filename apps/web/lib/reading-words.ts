import { held, type CaptureAnswer } from "./queries-read";

// What the engine did with this answer, said as a sentence rather than a state name. A teacher
// should never have to learn the word `illegible` to use this screen.
export function reading(a: CaptureAnswer): string {
  if (a.human_read !== null) return `You said the child wrote ${a.human_read || "nothing"}.`;
  const reason = a.why ?? "";
  // ADR 0032: a right answer waits until the reader has earned trust on this kind of question; a
  // reading the child's own notebook doubts says why; the second reader's guess says who made it.
  if (reason.includes("until the reader is trusted"))
    return `The reader read ${a.read} and marks it right. This kind of question is not yet trusted (${reason.match(/\(([^)]*)\)$/)?.[1] ?? "not enough checks yet"}), so a person confirms it.`;
  // ADR 0091: the two readers disagree, and both readings are shown; the person says which, or what else, it is.
  if (a.second_read !== null)
    return `Two readers disagree. The reader reads ${a.guess}; the second reader, shown the child's own answers, reads ${a.second_read || "nothing"}. Look at the photograph and say what the child wrote.`;
  if (reason.startsWith("this child's")) return `The reader read ${a.guess}, but ${reason}.`;
  if (a.guess && a.guess_by)
    // A guess, not a reading: on an empty box the model has offered a number (6 of 21 such guesses were blank, Dec 2026).
    return `The reader could not settle this (${reason}). A guess from the handwriting model, shown ${a.guess_by.match(/with (\d+)/)?.[1] ?? "some"} of the child's own answers: ${a.guess}. Check the outlined box in the picture; if it is empty, choose Blank.`;
  if (held(a))
    return a.answer_state === "blank"
      ? "The reader found nothing written here. Every blank is checked by a person before it counts."
      : `The reader read ${a.read}, a wrong answer. Every wrong answer is checked by a person before it counts.`;
  // No percentage. The engine only stands behind a reading it is sure enough of; printing "82% sure"
  // beside it turned every settled answer into a question for the teacher.
  if (a.answer_state === "written") return `The reader read ${a.read}.`;
  if (a.answer_state === "blank") return "The reader found nothing written here.";
  if (a.answer_state === "not_found") return "The reader could not find this question on the photograph.";
  // A tick or a sentence is never handed to the digit reader: it is the educator's to read, not a failure.
  if (a.answer_state === "for_a_person") return "The reader does not read ticks or sentences. Look at the photograph and say what the child ticked or wrote.";
  // The reader knows WHICH of five things went wrong, and saying so turns "your problem now" into
  // a question the teacher can answer at a glance: an answer under the floor she confirms or
  // corrects, a region holding four numbers for two answers she has to split herself.
  const why = a.why ? ` (${a.why})` : "";
  return `There is writing here that the reader could not make out.${why}`;
}

/** Why an answer waits for a person, in two or three words: the tag on its row of the Check table (S22 C1), where `reading` is the
 *  sentence. Null for an answer that waits for no one. `spot`: the paper's one settled answer a person is asked to look at.
 *
 *  `doubt` is the line between two kinds of waiting (ADR 0137, review of 4 Dec 2026). The reader STANDS behind a reading it made and the
 *  engine marked, held only for a person's look (a wrong, a blank, a right answer not yet trusted, a spot-check): the paper's one button
 *  may accept it as shown. Anything else is a DOUBT: a guess, two readers who disagree, ink it could not make out, a question it did not
 *  find, a tick or a sentence. A guess never becomes a person's word by the one button: each takes one act of its own on its row. Decided
 *  from what the reader stored (its status, its reading, its guess, who guessed), and from its reason only where that is the engine's own
 *  record of a hold ("read as …", `readAs`), the one place it writes it. */
export type Waits = { words: string; tone: "wait" | "late" | "quiet" | "level"; doubt: boolean };
export function waits(a: CaptureAnswer, spot = false): Waits | null {
  const why = a.why ?? "";
  const stands = (words: string, tone: Waits["tone"]): Waits => ({ words, tone, doubt: false });
  const doubt = (words: string, tone: Waits["tone"] = "wait"): Waits => ({ words, tone, doubt: true });
  if (a.status !== "unreadable" && a.status !== "needs_teacher") return spot ? stands("spot-check", "level") : null;
  // a person has said the words and code still cannot mark them (a sentence has no key): theirs to mark, not to read again
  if (a.human_read !== null) return stands("yours to mark", "wait");
  if (a.answer_state === "not_found") return doubt("not found on the photo", "late");
  if (a.answer_state === "for_a_person") return doubt("yours to read");
  // the engine marked the reader's own reading and holds it for a person's look
  if (readAs(a) !== null) {
    if (why.includes("spot-checked")) return stands("spot-check", "level");
    if (why.includes("until the reader is trusted")) return stands("not trusted yet", "level");
    return readAs(a) === "blank" ? stands("read as blank", "quiet") : stands("read as wrong", "wait");
  }
  if (a.second_read !== null) return doubt("readers disagree");
  if (a.guess && a.guess_by) return doubt("a guess");
  if (a.guess || a.read) return doubt("reader unsure");
  // nothing written, and no guess at anything: a blank the reader stands behind (one it could not make out is `unreadable`)
  if (a.answer_state === "blank" && a.status === "needs_teacher") return stands("read as blank", "quiet");
  return doubt("ink unclear");
}

/** The mark the engine's own reading earns an answer it holds for a person (ADR 0029, 0032), read from the reason it gave ("read as a
 *  wrong answer; …"): the page shows it, and never works a mark out itself. Null where the engine gave none. */
export function readAs(a: Pick<CaptureAnswer, "why" | "human_read">): "right" | "wrong" | "blank" | null {
  const why = a.human_read === null ? (a.why ?? "") : "";
  return why.startsWith("read as a right") ? "right" : why.startsWith("read as a wrong") ? "wrong" : why.startsWith("read as blank") ? "blank" : null;
}
