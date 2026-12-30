import Link from "@/components/link";
import { Card } from "@/components/cards";
import { Swatch } from "@/components/colour-key";
import { NEED } from "@/lib/profile";
import type { GridChild, Step } from "@/lib/queries-children";
import type { Rag } from "@/lib/rag";
import type { States } from "@/lib/states";

// A class against its topics (goals/ui4b2-class-by-topic.yaml): its children down the side, across the top each topic
// someone in the class has answers in, each cell counting that child's skills in it by where the graph's states put
// them — every count in words beside its mark, the cell the colour of what needs help first. A topic's name opens the
// class against that topic's skills alone, in this table's place (goals/ux4-class-and-child.yaml). Counted here from the
// class's own grid, never decided here.
const ORDER: Rag[] = ["red", "amber", "green", "grey"];

export function TopicGrid({ section, steps, kids, states, topicHref, childHref }: { section: string; steps: Step[]; kids: GridChild[]; states: States; topicHref: (code: string) => string; childHref: (c: GridChild) => string }) {
  // each count in a count's words, the colour's own (the setting `state.colours`, `count_words`)
  const words = (r: Rag) => states.colours[r].count_words;
  const topics = [...new Map(steps.map((s) => [s.topic_code, s.topic_name])).entries()];
  if (!topics.length) return null;
  return (
    <Card flush className="overflow-x-auto">
      <table className="grid" aria-label={`${section}: each child on each topic`}>
        <thead>
          <tr>
            <th className="pin">Child</th>
            {topics.map(([code, name]) => (
              <th key={code} data-topic={code} className="border-l border-basalt/12">
                <Link href={topicHref(code)} className="underline underline-offset-4">{name}</Link>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {kids.map((c) => (
            <tr key={c.id} data-child={c.id}>
              <td className="pin whitespace-nowrap">
                <span className="fact mr-2 text-basalt/55">{c.roll_no}</span>
                <Link href={childHref(c)} className="underline decoration-basalt/30 underline-offset-4">
                  {c.first_name}
                </Link>
              </td>
              {topics.map(([code, name]) => {
                const n = count(c, steps.filter((s) => s.topic_code === code), states);
                const shown = ORDER.filter((r) => n[r]);
                return (
                  <td
                    key={code}
                    data-topic={code}
                    data-rag={shown.length ? [...shown].sort((a, b) => NEED[a] - NEED[b])[0] : undefined}
                    className="border-l border-basalt/12 text-label"
                  >
                    {shown.length ? (
                      <span className="grid gap-1">
                        {shown.map((r) => (
                          <span key={r} className={`inline-flex items-center gap-1.5 whitespace-nowrap ${r === "green" ? "text-[var(--ink-muted)]" : ""}`}>
                            {/* the mark is for what needs someone: a tick on nearly every cell hid the few that matter (page check 105) */}
                            {r === "green" ? null : <Swatch colour={r} label={`${c.first_name}, ${name}: ${n[r]} ${words(r)}`} />}
                            {n[r]} {words(r)}
                          </span>
                        ))}
                      </span>
                    ) : (
                      <span className="text-basalt/30">—</span>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

/** A child's skills in a topic counted by colour: those they have answered, each skill set once, where it stands (ADR 0330: a skill of two
 *  parts has a column for each and is one skill in a count). */
function count(c: GridChild, steps: Step[], states: States): Record<Rag, number> {
  const n: Record<Rag, number> = { red: 0, amber: 0, green: 0, grey: 0 };
  for (const set of new Set(steps.map((s) => s.skill_set))) if (c.sets[set]) n[states.of(c.sets[set]).colour] += 1;
  return n;
}
