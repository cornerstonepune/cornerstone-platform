import Link from "@/components/link";

// Sign-off is one queue (Nimish, 13 Dec 2026: "why do we need sign off and review both?"): what waits for a person, kind by kind, one row of
// links on each of its pages, so the signer's page and To review read as one place under one tab.
const KINDS = [
  ["signoff", "Cambridge links and tags", "/setup/curriculum/sign-off"],
  ["offers", "Offers", "/setup/curriculum?view=review&kind=offers"],
  ["asks", "Questions", "/setup/curriculum?view=review&kind=asks"],
  ["lessons", "Lessons", "/setup/curriculum?view=review&kind=lessons"],
  ["skills", "Skill levels", "/setup/curriculum?approve=1"],
  ["check", "Check this week", "/setup/curriculum/check"],
] as const;

export function QueueNav({ at }: { at: (typeof KINDS)[number][0] }) {
  return (
    <nav aria-label="What waits for sign-off" data-queue-nav className="b-seg mb-[var(--space-3)]" data-segments>
      {KINDS.map(([k, words, href]) => (
        <Link key={k} href={href} aria-current={k === at ? "true" : undefined} data-queue={k}>
          {words}
        </Link>
      ))}
    </nav>
  );
}
