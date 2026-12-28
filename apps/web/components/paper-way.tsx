/** @jsxImportSource react */
// How far a paper has come on its one way (ADR 0279): Make, Upload, Check, Publish as four marks, the ones behind it filled, the one it
// stands at outlined in amber, and the count that belongs to it beside them.
import type { ReactNode } from "react";
import { Icon, type IconName } from "@/lib/icons";

const STAGES = ["Make", "Upload", "Check", "Publish"] as const;
const AT: Record<string, number> = { approve: 0, print: 0, upload: 1, reading: 2, check: 2, signoff: 2, results: 4 };

/** So many right of so many: the figure over a thin bar of its share. */
export function Share({ n, of }: { n: number; of: number }) {
  return (
    <span className="b-part">
      <span>
        {n} of {of}
      </span>
      <i aria-hidden="true">
        <b style={{ width: `${of ? Math.round((n / of) * 100) : 0}%` }} />
      </i>
    </span>
  );
}

/** The type, as the paper prints it at its top (ADR 0247, 0249), with its drawing: what the educator chose when making it. */
const TYPES: Record<string, [string, IconName]> = {
  practice: ["Class practice", "form"],
  assessment: ["Class assessment", "assessment"],
  evaluation: ["Evaluation", "act-sign"],
  focus: ["Home assessment", "parent"],
  custom: ["Chosen paper", "act-make"],
  earlier: ["Earlier paper", "history"],
};
export const typeWords = (kind: string) => TYPES[kind]?.[0] ?? kind;
/** The four types an educator can make, in the order Make an assessment offers them; the older two show only where such papers are. */
export const MADE_TYPES = ["assessment", "focus", "evaluation", "practice"] as const;
export const OLDER_TYPES = ["custom", "earlier"] as const;
/** A type's drawing in its one colour (blocks.css `[data-paper]`): the same in the filter tag and in the table. */
export const PaperMark = ({ kind }: { kind: string }) => <span className="b-pmark" data-ptype={kind}><Icon name={TYPES[kind]?.[1] ?? "form"} size={16} /></span>;
export const PaperType = ({ kind }: { kind: string }) => (
  <span className="b-ptype" data-block="PaperType" data-ptype={kind}>
    <Icon name={TYPES[kind]?.[1] ?? "form"} size={16} />
    {typeWords(kind)}
  </span>
);

/** `kind` is the paper's next action (lib/assessment-stage); `toSign` when its notes to parents still wait. */
export function PaperWay({ kind, toSign, children }: { kind: string; toSign?: boolean; children: ReactNode }) {
  const at = kind === "results" && toSign ? 3 : (AT[kind] ?? 1);
  return (
    <span className="b-way" data-block="PaperWay" data-progress="">
      <span className="b-way-bar" role="img" aria-label={at > 3 ? "Published" : `At ${STAGES[at]}`}>
        {STAGES.map((s, i) => (
          <i key={s} data-state={i < at ? "ok" : i === at ? "wait" : undefined} />
        ))}
      </span>
      <span className="b-way-n">{children}</span>
    </span>
  );
}
