import Link from "next/link";
import { DataTable } from "@/components/data-table";
import { GradeChip } from "@/components/grade-chip";
import type { Column } from "@/lib/ux-rules";
import { MachineIf, MachineMark } from "@/components/origin";
import type { Chain, Statement } from "@/lib/objective-chain";
import type { Origin } from "@/lib/origin";

// Where an objective sits (CP-64): its grade, subject, topic, capability and the framework statements it is held against. What it builds
// and what builds toward it are the page's two lists, not drawn twice (Nimish, 19 Nov 2026). Words only where the school holds them: a framework whose
// words may not be republished shows its statement's printed number.
// 18 Dec (Nimish: "so much free text"): the place is a row of tagged attributes, and the statements a table: the framework as a short tag
// (its full name on hover), the statement's number as a code, its words, and how well the objective fits it as a coloured chip.

/** How well an objective fits a statement, as a state: meets and extends are green, partly meets amber, a step on the way grey. */
const FIT: Record<string, "ok" | "wait" | "quiet"> = { meets: "ok", extends: "ok", partly_meets: "wait", on_step: "quiet", evidence_for: "quiet" };
/** A framework's short name for its tag: the words before a colon, else its name up to a four-digit syllabus number ("… 0096"). */
const shortName = (name: string) => {
  const head = name.split(":")[0].trim();
  const num = head.match(/^(.*?\b\d{4})\b/);
  return num ? num[1].replace(/\s+(Primary|Lower Secondary|Secondary)\s+\w+/i, "") : head;
};

function Attr({ label, children, data }: { label: string; children: React.ReactNode; data: string }) {
  return (
    <li className="b-attr" {...{ [data]: "" }}>
      <span className="b-attr-l">{label}</span>
      <span className="b-attr-v">{children}</span>
    </li>
  );
}

/** `unit`: the unit it is taught in (the trail's last step). Live objectives often have no topic row but always a unit, so the tag row
 *  shows the unit and a topic only when one is held: "Topic: none yet" beside a unit in the trail read as a contradiction (18 Dec). */
export function ObjectiveChain({ c, unit }: { c: Chain; unit?: { label: string; href?: string } }) {
  return (
    <section className="grid gap-[var(--space-3)]" aria-label="Where it sits" data-chain>
      <div className="grid content-start gap-[var(--space-3)]" data-chain-up>
        <ul className="b-attrs">
          <Attr label="Grade" data="data-chain-grade">
            <GradeChip grade={c.band} label={c.band} />
          </Attr>
          <Attr label="Subject" data="data-chain-subject">
            {c.subject ? <span className="b-tagc">{c.subject}</span> : <span className="b-tagc" data-none>none yet</span>}
          </Attr>
          {unit ? (
            <Attr label="Unit" data="data-chain-unit">
              {unit.href ? <Link className="b-tagc" href={unit.href}>{unit.label}</Link> : <span className="b-tagc">{unit.label}</span>}
            </Attr>
          ) : null}
          {c.topic || !unit ? (
            <Attr label="Topic" data="data-chain-topic">
              {c.topic ? <span className="b-tagc">{c.topic}</span> : <span className="b-tagc" data-none>none yet</span>}
            </Attr>
          ) : null}
          {c.capability ? (
            <li className="b-attr b-attr-wide" data-chain-capability>
              <span className="b-attr-l">
                <span className="sr-only">Capability: </span>
                <span aria-hidden="true">Capability</span>
              </span>
              <span className="b-attr-v">
                <span className="b-tagc" data-tone="cap" title={c.capability.words.length ? c.capability.words.join(", ") : undefined}>
                  {c.capability.name}
                </span>
                <MachineIf origin={c.capability.origin} />
              </span>
            </li>
          ) : null}
        </ul>
        {c.statements.length ? <Statements rows={c.statements} /> : <p className="b-muted" data-chain-no-statements>Held against no framework statement yet.</p>}
      </div>
    </section>
  );
}

/** How a statement came to be held against the objective, as a sentence would say it ("Person" said nothing: page check 103). */
const HOW_LINKED: Record<Origin, string> = { sheet: "Planning sheet", machine: "By AI", person: "By staff" };

function Statements({ rows }: { rows: Statement[] }) {
  const columns: Column<Statement>[] = [
    { key: "framework", label: "Framework", keep: true, width: "14.5rem", value: (s) => s.frameworkName, cell: (s) => <span className="b-tagc" data-tone="frame" title={s.frameworkName}>{shortName(s.frameworkName)}</span> },
    { key: "code", label: "Code", keep: true, width: "8rem", value: (s) => s.printed ?? s.code, cell: (s) => <code className="b-code">{s.printed ?? s.code}</code> },
    {
      key: "words", label: "What it says", keep: true, line: true, value: (s) => s.text,
      cell: (s) => (s.text && s.text !== (s.printed ?? s.code) ? s.text : <span className="b-muted">{s.text ? "only its code is loaded" : "words held privately"}</span>),
    },
    { key: "fit", label: "Fit", keep: true, width: "7.5rem", value: (s) => s.relation, cell: (s) => <span className="b-fit" data-fit={FIT[s.relation] ?? "quiet"}>{s.relation.replace(/_/g, " ")}</span> },
    { key: "by", label: "How linked", width: "7rem", value: (s) => (s.origin ? HOW_LINKED[s.origin] : null), cell: (s) => (s.origin === "machine" ? <MachineMark /> : <span className="b-muted">{s.origin ? HOW_LINKED[s.origin] : "—"}</span>) },
  ];
  return (
    <div data-chain-statements aria-label="Held against" role="group">
      <DataTable wide label="Held against" columns={columns} rows={rows} rowKey={(s) => `${s.framework}~${s.code}~${s.relation}`} limit={rows.length} more={{ page: 1, href: () => "" }} />
    </div>
  );
}
