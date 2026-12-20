import { Screen } from "@/components/app-frame";
import { EmptyState } from "@/components/empty-state";
import Link from "@/components/link";
import { Section } from "@/components/section";
import { requireStaff } from "@/lib/auth";
import { history } from "@/lib/ask";
import { askOpen, needRight, requireRight } from "@/lib/rights";
import { AskBox } from "./ask-box";

// Work › Ask (ADR 0264): the assistant and the person's own earlier questions. It answers from the school's records and only what the person may
// see; each answer says where it came from. The pilot switch `work.ask` decides who sees it; leaders (right `events`) read everyone's log.
export default async function AskPage() {
  const me = await requireStaff();
  await needRight("work");
  if (!(await askOpen())) return <Screen stage="Work" title="Ask" purpose="Ask about your day, a lesson, a child, your tasks or an event."><EmptyState>The assistant is not open to you yet. It is being tried with a few people first.</EmptyState></Screen>;
  const [past, leader] = await Promise.all([history(me.email), requireRight("events")]);
  return (
    <Screen stage="Work" title="Ask" purpose="Answers come from the school's own records, only what you may see, and say where they came from." action={leader ? <Link href="/work/ask/log" className="b-btn" data-ask-log-link>{"Everyone's questions"}</Link> : undefined}>
      <AskBox />
      <Section title="Your questions" count={past.length} why="Only you see these." label="Your questions">
        {past.length ? (
          <ul className="grid gap-[var(--space-3)]" data-ask-history>
            {past.map((h) => (
              <li key={h.id} className="grid gap-[var(--space-1)]" data-ask-past={h.id}>
                <p className="font-semibold">{h.question}</p>
                <p className="whitespace-pre-line">{h.answer}</p>
                {h.links.length ? (
                  <ul className="flex flex-wrap gap-[var(--space-2)]">
                    {h.links.map((l) => (
                      <li key={l.href}><Link href={l.href} className="b-btn b-btn-sm">{l.label}</Link></li>
                    ))}
                  </ul>
                ) : null}
                <p className="b-caption">{h.helpful === true ? "You marked this helpful." : h.helpful === false ? "You marked this not helpful." : "Not rated."}</p>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState>No questions yet. Ask above, by typing or with the microphone.</EmptyState>
        )}
      </Section>
    </Screen>
  );
}
