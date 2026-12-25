import { LevelTag } from "@/components/level-tag";
import { initialsOf } from "@/lib/initials";
import Link from "@/components/link";
import { StatusChip } from "@/components/status-chip";
import { ActionButton, ActionLink } from "@/components/ui/action";
import { GROUPS, type Group } from "@/lib/copy-groups";
import type { PaperListRow } from "@/lib/queries-papers";
import { paperHref } from "@/lib/assessment-ui";
import type { Column } from "@/lib/ux-rules";
import { Score } from "./score";
import { awayThis, signOffPaper } from "./actions";
import { LevelSelect } from "./level-select";

/** What a copy's row needs to know of its assessment: its key and kind, the copies held away, each copy's reason, the school's levels in
 *  order, and which copy carries the page's one main action; `twins`, the roll numbers on more than one copy of it, whose address names the copy. */
export type CopyContext = { key: string; kind: string; away: ReadonlySet<string>; reasons: ReadonlyMap<string, string>; order: readonly string[]; mainId: string | undefined; names?: ReadonlyMap<string, string>; twins: ReadonlySet<string> };

const copyNamed = (c: CopyContext, p: PaperListRow) => (c.twins.has(p.roll_no ?? "") ? p.qr : null);

/** The kinds of paper an educator may edit before print, when the copy was drawn for its child (the engine refuses the rest). */
const EDITED = ["focus", "practice", "assessment", "evaluation"];
/** A copy waiting for approval that may be edited while it waits. */
export const mayEdit = (kind: string, p: PaperListRow) => EDITED.includes(kind) && p.drawn && !!p.roll_no;

/** The columns of a group of copies on the assessment's full page (its Copies tab): each copy its own row with its own action; there is no
 *  button over all of them. */
export const copyColumns = (grp: Group, c: CopyContext): Column<PaperListRow>[] => [
  // each copy opens its own paper from its Sr. No., whatever its group: no row is a dead end (a copy being read, or replaced, has no other way in)
  {
    key: "roll",
    label: "Child",
    width: "14rem",
    value: (p) => (p.child_id && c.names?.get(p.child_id)) || p.roll_no,
    cell: (p) => {
      const name = p.child_id ? c.names?.get(p.child_id) : undefined;
      const words = name ? <span>{name} <span className="b-muted whitespace-nowrap">· Roll {p.roll_no}</span></span> : <>Roll {p.roll_no}</>;
      return p.roll_no ? <Link href={paperHref(c.key, p.roll_no, copyNamed(c, p))} data-child-name="" data-entity={name ? "child" : undefined} data-i={name ? initialsOf(name) : undefined}>{words}</Link> : null;
    },
  },
  { key: "score", label: "Score", num: true, width: "8rem", value: (p) => (p.scored ? `${p.right} of ${p.scored}` : null), cell: (p) => <Score p={p} /> },
  {
    key: "level",
    label: "Level",
    width: "18rem",
    value: (p) => p.level,
    cell: (p) => (
      <>
        {grp === "made" && p.level ? <LevelSelect assessment={c.key} sheet={p.id} roll={p.roll_no ?? ""} level={p.level} order={[...c.order]} /> : p.level ? <LevelTag level={p.level} /> : null}
        {c.reasons.get(p.id) ? <span className="b-muted block">{c.reasons.get(p.id)}</span> : null}
      </>
    ),
  },
  { key: "settled", label: "Answers settled", num: true, width: "9rem", value: (p) => (p.answers > 0 ? `${p.answers - p.waiting} of ${p.answers}` : grp === "replaced" ? "none" : "none yet") },
  { key: "state", label: "State", status: true, width: "13rem", value: () => grp, cell: (p) => <StatusChip state={GROUPS.find((x) => x.key === grp)!.state} words={grp === "judge" ? "Answers to judge" : grp === "children" && c.away.has(p.id) ? "Away, held for later" : undefined} /> },
  {
    key: "action",
    label: "Action",
    status: true,
    width: "13rem",
    value: (p) => p.id,
    cell: (p) => {
      const main = c.mainId === p.id ? "action" : undefined;
      if (grp === "judge" || grp === "check")
        return <ActionLink kind="check" small primary={!!main} href={paperHref(c.key, p.roll_no ?? "", copyNamed(c, p))} data-check-paper="" data-ux={main}>Check this paper</ActionLink>;
      if (grp === "signoff")
        return (
          <form action={signOffPaper}>
            <input type="hidden" name="key" value={c.key} />
            <input type="hidden" name="paper_id" value={p.id} />
            <ActionButton kind="sign" small primary={!!main} data-signoff="" data-ux={main}>Sign it off</ActionButton>
          </form>
        );
      if (grp === "results") return <Link href={p.child_id ? `/growth/${p.child_id}` : "/children"} className="btn secondary" data-child-link="">The child</Link>;
      if (grp === "made")
        return mayEdit(c.kind, p) ? (
          <Link href={paperHref(c.key, p.roll_no ?? "", copyNamed(c, p))} className="btn secondary max-md:w-full" data-edit-paper="">Edit this paper</Link>
        ) : EDITED.includes(c.kind) ? (
          <span className="b-muted">A library worksheet is not changed here. Change the level before print.</span>
        ) : (
          <span className="b-muted">Change the level before print</span>
        );
      if (grp === "replaced") return <span className="b-muted">Replaced by a newer one</span>;
      if (grp === "children")
        return (
          <form action={awayThis}>
            <input type="hidden" name="key" value={c.key} />
            <input type="hidden" name="qr" value={p.qr} />
            <input type="hidden" name="away" value={c.away.has(p.id) ? "no" : "yes"} />
            <button type="submit" data-away="" className="btn secondary">{c.away.has(p.id) ? "Back: count as missing" : "Away: hold it for later"}</button>
          </form>
        );
      return <span className="b-muted">{grp === "read" ? "The engine is reading it" : "With the children"}</span>;
    },
  },
];
