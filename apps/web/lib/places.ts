// The places the bar's search can open by a word (thread "Remap the console by role", B1b, 19 Dec 2026): a person types "fees",
// "absent" or "notice" and is offered the page, among their own menu's pages only. No model and no server: the words are matched
// here, in the browser, against the pages the person's menu already holds (components/frame/walk.tsx), so nothing more is sent.

export type Place = { href: string; label: string };

/** The words a person may type for a page, beside its own name. A page not listed is found by its name alone. */
const WORDS: Record<string, readonly string[]> = {
  "/my-day": ["today", "my day", "on me", "my jobs", "jobs", "now", "next period", "period"],
  "/work": ["event", "events", "task", "tasks", "sports day", "annual day", "showcase"],
  "/work/playbooks": ["playbook", "playbooks", "how we do", "steps"],
  "/children": ["child", "children", "student", "students", "class list", "kids"],
  "/attendance": ["attendance", "absent", "away", "present", "register", "late"],
  "/children/assessments": ["assessment", "assessments", "paper", "papers", "test", "tests", "marks", "results", "print"],
  "/children/assessments/upload": ["upload", "scan", "scans"],
  "/setup/curriculum": ["curriculum", "objective", "objectives", "unit", "units", "lesson", "lessons", "syllabus", "cambridge", "question bank"],
  "/timetable": ["timetable", "schedule", "periods", "tomorrow", "week", "substitute", "cover"],
  "/children/parents": ["parent", "parents", "question", "questions", "ticket", "tickets", "complaint", "reply"],
  "/children/parents/dashboard": ["how we're doing", "response time", "late replies"],
  "/notices": ["notice", "notices", "circular", "announcement", "whatsapp", "email", "send to parents"],
  "/work/chat": ["chat", "staff chat", "message a colleague", "group"],
  "/setup/families": ["family", "families", "phone", "contact", "address", "sibling"],
  "/fees": ["fee", "fees", "due", "paid", "payment", "payments", "receipt", "receipts", "balance", "remind"],
};

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim();

/** Up to `most` of the person's pages whose name or words start with, or hold as a word, what is typed (two letters or more). */
export function placesFor(pages: readonly Place[], typed: string, most = 2): Place[] {
  const q = norm(typed);
  if (q.length < 2) return [];
  const score = (p: Place) => {
    const names = [norm(p.label), ...(WORDS[p.href] ?? [])];
    if (names.some((n) => n === q)) return 3;
    if (names.some((n) => n.startsWith(q))) return 2;
    if (q.length >= 3 && names.some((n) => n.split(" ").some((w) => w.startsWith(q)) || q.split(" ").includes(n))) return 1;
    return 0;
  };
  const seen = new Set<string>();
  return pages
    .map((p) => ({ p, s: score(p) }))
    .filter(({ p, s }) => s > 0 && !seen.has(p.href) && seen.add(p.href))
    .sort((a, b) => b.s - a.s)
    .slice(0, most)
    .map(({ p }) => p);
}

/** The three things a person most often comes to do, said as a job, among the pages their menu holds (shown before anything is typed). */
const STARTERS: readonly Place[] = [
  { href: "/children/parents", label: "Answer parent questions" },
  { href: "/attendance", label: "See today's attendance" },
  { href: "/my-day", label: "See what is on me today" },
  { href: "/fees", label: "See fees due" },
  { href: "/children/assessments", label: "Find a paper or assessment" },
  { href: "/timetable", label: "Open the timetable" },
];

export function startersFor(pages: readonly Place[]): Place[] {
  const held = new Set(pages.map((p) => p.href));
  return STARTERS.filter((s) => held.has(s.href)).slice(0, 3);
}
