import { Card } from "@/components/cards";
import { CueRow, Face, Fact, type CueName } from "@/components/cue";
import { EntityLink } from "@/components/entity-link";
import { Section } from "@/components/section";
import { StatusChip } from "@/components/status-chip";
import { ActionLink } from "@/components/ui/action";
import { Icon } from "@/lib/icons";
import type { CheckIn } from "@/lib/checkin";
import type { ClassRegister } from "@/lib/day-flow";
import type { Support } from "@/lib/today-educator";
import { CheckInButton } from "./checkin";

// What stands beside an educator's lessons on My day (ADR 0263, 0339): her check-in, and her class as it is today. What is due from her is in the list below them.

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

type Row = { key: string; cue?: CueName; lead?: React.ReactNode; title: React.ReactNode; facts: React.ReactNode; act?: React.ReactNode; attrs?: Record<string, string> };

/** A list: each row its tile or face, its name, its chips, and the one thing to press. */
function Rows({ rows, label }: { rows: Row[]; label: string }) {
  return (
    <ul className="b-cues" aria-label={label}>
      {rows.map((r) => (
        <li key={r.key} {...r.attrs}>
          <CueRow cue={r.cue} lead={r.lead} title={r.title}>
            {r.facts}
          </CueRow>
          {r.act}
        </li>
      ))}
    </ul>
  );
}

function CheckInDone({ check, zone }: { check: CheckIn; zone: string }) {
  if (!check.at) return null;
  const at = new Date(check.at).toLocaleTimeString("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit", hour12: false });
  return (
    <p className="b-flow-done b-today-in" data-checked-in="">
      <Icon name="done" size={18} />
      {`Checked in at ${at}${check.how === "wifi" ? " on the school Wi-Fi" : ""}`}
    </p>
  );
}

export function CheckInRow({ check, zone, mayNameWifi, firstName }: { check: CheckIn; zone: string; mayNameWifi: boolean; firstName: string }) {
  return check.at ? <CheckInDone check={check} zone={zone} /> : <CheckInButton atSchool={check.atSchool} mayNameWifi={mayNameWifi} firstName={firstName} />;
}

/** Her class today: who is away once attendance is taken, and the children with notes to support. Nothing to say, no card. */
export function MyClass({ registers, support }: { registers: ClassRegister[] | null; support: Map<string, Support> | null }) {
  const rows: Row[] = [];
  for (const r of registers ?? []) {
    if (r.total && r.open !== r.total)
      rows.push({
        key: `away-${r.id}`,
        attrs: { "data-class-away": r.id },
        cue: "classChat",
        title: r.name,
        facts: (
          <>
            <StatusChip state="done" words={`${r.here + r.late} of ${r.total} in`} compact />
            {r.kids.filter((k) => k.mark === "away").map((k) => (
              <Fact key={k.id} icon="absent">{k.name.split(" ")[0]}</Fact>
            ))}
          </>
        ),
        act: (
          <ActionLink kind="take" small href={`/attendance?class=${r.id}`}>
            See
          </ActionLink>
        ),
      });
    const kids = r.kids.filter((k) => support?.has(k.id));
    for (const k of kids) {
      const s = support!.get(k.id)!;
      rows.push({
        key: `sup-${k.id}`,
        attrs: { "data-support": k.id },
        lead: <Face name={k.name} />,
        title: (
          <EntityLink kind="child" id={k.id}>
            {k.name}
          </EntityLink>
        ),
        facts: (
          <>
            {s.red ? <StatusChip state="waiting" words={`${plural(s.red, "note")} needing an adult`} compact /> : null}
            {s.amber ? <Fact icon="note">{`${plural(s.amber, "note")} to support`}</Fact> : null}
          </>
        ),
      });
    }
  }
  if (!rows.length && support !== null) return null;
  return (
    <Section id="today-class" label="My class" title="My class">
      <Card className="b-daystep" data-today-class="">
        {rows.length ? <Rows rows={rows} label="My class" /> : null}
        {support === null ? <p className="b-muted">Notes to support could not be read just now.</p> : null}
      </Card>
    </Section>
  );
}
