import { DetailPanel } from "@/components/detail-panel";
import Link from "@/components/link";
import type { RightRow } from "@/lib/rights";
import { OWNER, classRoles, isClassRole, type Person, type RoleRow } from "./data";
import { Grants } from "./grants";
import { CHOICES, REACH_WORDS, choiceValue, type Reach } from "./words";

const MUTED = "text-[length:var(--text-label)] text-[var(--ink-muted)]";

/** One person's panel on People (drawing frame 3): the roles they hold (a school-wide role given by a grant can be ended, a class role is changed on Staff and
 *  classes, the main role on the staff list says "main role"), a role to add, and what they get in total with the role each right comes from. */
export async function PersonPanel({ person, all, vocab, closeHref, self, owner }: { person: Person; all: RoleRow[]; vocab: RightRow[]; closeHref: string; self?: boolean; owner?: boolean }) {
  const byCode = new Map(all.map((r) => [r.code, r]));
  const classes = (await classRoles(person.id)).filter((c) => byCode.has(c.code));
  const schoolWide = [...(person.main ? [person.main] : []), ...person.granted].filter((c, i, a) => a.indexOf(c) === i && byCode.has(c));
  const holds = new Set([...schoolWide, ...classes.map((c) => c.code)]);
  const sensitive = new Set(vocab.filter((v) => v.sensitive).map((v) => v.code));
  const chips = [
    ...schoolWide.map((c) => ({
      staff: person.id,
      role: c,
      text: byCode.get(c)!.label,
      end: c !== person.main && person.granted.includes(c) && (owner || c !== OWNER),
      note: c === person.main ? (person.granted.includes(c) ? "main role" : "main role · screens only") : undefined,
    })),
  ];
  const addable = self ? [] : all
    .filter((r) => !isClassRole(r.scope) && !holds.has(r.code) && (owner || r.code !== OWNER))
    .map((r) => ({ value: r.code, label: r.label, why: r.rights.some((x) => sensitive.has(x)) }));
  const gets = vocab
    .map((v) => ({ v, from: [...holds].filter((c) => byCode.get(c)!.rights.includes(v.code)).map((c) => byCode.get(c)!.label) }))
    .filter((g) => g.from.length);
  // a person with one role has it said once, over the list, not on every line
  const one = holds.size === 1 ? gets[0]?.from[0] : undefined;
  // whose records: from open grants only (the database's my_reach counts nothing else): each role's reach over its group, the widest wins
  const rank = { none: 0, own: 1, all: 2 } as const;
  const records = CHOICES.map((c) => {
    const widest = person.granted.filter((g) => byCode.has(g)).reduce<Reach>((w, g) => (rank[choiceValue(byCode.get(g)!.effective, c.id)] > rank[w] ? choiceValue(byCode.get(g)!.effective, c.id) : w), "none");
    return { id: c.id, label: c.label, words: REACH_WORDS[widest] };
  });
  return (
    <DetailPanel
      summary={{ title: "", stats: [] }}
      open={{
        key: `person:${person.id}`,
        kind: "child",
        title: person.name,
        line: person.email,
        closeHref,
        lead: (
          <div className="grid gap-[var(--space-3)]" data-person={person.id}>
            <section aria-label="Their roles" className="grid gap-[var(--space-2)]">
              <h3 className={MUTED}>Their roles</h3>
              <Grants chips={chips} choices={addable} fixed={{ staff: person.id }} addLabel="Add a role" pick="Role" />
              {classes.length ? (
                <ul className="grid gap-[var(--space-1)]" aria-label="Class roles">
                  {classes.map((c) => (
                    <li key={`${c.code}:${c.classLabel}`}>
                      <span className="b-gchip">{c.label}</span> <span className={MUTED}>{c.classLabel}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
              {classes.length ? (
                <p className={MUTED}>
                  Class roles are given with their class on <Link href="/setup/staff">Staff</Link>.
                </p>
              ) : null}
              {!holds.size ? <p>No role: sees only Help.</p> : null}
            </section>
            <section aria-label="What they get" className="grid gap-[var(--space-1)]">
              <h3 className={MUTED}>{one ? `What they get, all from ${one}` : "What they get"}</h3>
              {gets.length ? (
                <ul className="grid gap-[var(--space-1)]">
                  {gets.map((g) => (
                    <li key={g.v.code} data-right={g.v.code}>
                      {g.v.label} {one ? null : <span className={MUTED}>from {g.from.join(", ")}</span>}
                    </li>
                  ))}
                </ul>
              ) : (
                <p>Nothing yet.</p>
              )}
              <ul className="grid gap-[var(--space-1)]" aria-label="Whose records they read">
                {records.map((r) => (
                  <li key={r.id} data-records={r.id}>
                    {r.label} <span className={MUTED}>{r.words}</span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        ),
        tabs: [],
      }}
    />
  );
}
