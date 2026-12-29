import { isValidElement, Suspense, type ReactNode } from "react";
import { DocTitle } from "./frame/doc-title";
import { NavPending } from "./nav-pending";
import Link from "@/components/link";
import { BrandMark } from "./brand-mark";
import { HelpLink } from "./frame/help-link";
import { cookies } from "next/headers";
import { MenuRail, TabBar } from "./frame/rail";
import { ActingAsSwitch, AccountLink, DocumentsLink, MineLinks, Person, SetupLink, SignOutLine } from "./frame/person";
import { MapLink, ReportLink } from "./frame/foot-links";
import { NewMenu } from "./frame/new-menu";
import { SearchBox } from "./frame/search-box";
import { TicketBell } from "./frame/ticket-bell";
import type { Waiting } from "@/lib/ticket-words";
import type { Badge } from "@/lib/work-reach-words";
import { AppBadge } from "./frame/app-badge";
import { WalkProvider, type FrameSection } from "./frame/walk";
import { Body, Notice, PageHeader, classesSaid } from "./parts";
import { DetailPanel } from "./detail-panel";
import { Icon, type IconName as Icon_ } from "@/lib/icons";
import type { Kind } from "@/components/kind-tile";
import { signOut } from "@/lib/auth-actions";
import type { Session } from "@/lib/auth";
import { mayUse } from "@/lib/access";
import { RAIL_COOKIE, holdsSetup, mineFor, newFor, railFor, sectionOf, type Job } from "@/lib/menu";
import { setupPlaces } from "@/lib/places";
import { screenHref } from "@/lib/built";
import { actingAsEducator } from "@/lib/acting-view";
import { stockCampuses } from "@/lib/stock-access";
import { namesMayShow } from "@/lib/queries-coordinator";
import { askOpen, myRights } from "@/lib/rights";
import { grades } from "@/lib/queries";
import { EntityRights } from "./entity-link";

// AppFrame (docs/frontend/SPEC.md §5, UI-13; ADR 0171): the one frame of every signed-in page. A left rail at the side holds the school's logo (a link to My day),
// the menu's lines under Today, People, School day, Learning and Money (ADR 0321), and School setup, Documents and Help at its foot. Right of it, the bar carries
// New (ADR 0293), search and the person's menu (account, Acting as, their own Leave, Claims and Stock, Setup, documents, help, sign out), and the main column and its foot take the rest of the width.
// Under 901 px the rail is a tab bar at the foot of the screen and the logo is the bar's. The page itself is `Screen`, which holds the title, the one main
// action, the right side and the next step. Nothing here names a subject.

/** The lines a person sees (lib/menu.ts `railFor`): read from their job, never stored. Only My day carries a count (docs/ux-rules.md rule 5). */
function sectionsOf(job: Job): FrameSection[] {
  return railFor(job).map((s) => ({
    key: s.key,
    label: s.label,
    icon: s.icon,
    group: s.group,
    place: s.place,
    also: s.also,
    pages: s.pages.map((p) => ({ href: p.href, label: p.label, counted: p.href === "/my-day" })),
  }));
}

export async function AppFrame({ me, waiting, tickets, work, children }: { me: Session; waiting: Promise<number>; tickets?: Promise<Waiting>; work?: Promise<Badge>; children: ReactNode }) {
  const [acting, kept, office, rights, jar, ask, gradeRows] = await Promise.all([actingAsEducator(me), stockCampuses(me.email), namesMayShow(), myRights(), cookies(), askOpen(), grades()]);
  const coordinator = me.role === "coordinator";
  const menu = jar.get(RAIL_COOKIE)?.value;
  const job: Job = { rights, keepsStore: !!kept?.length, teaches: coordinator || !!me.classes?.length || office, office };
  const sections = sectionsOf(job);
  const things = newFor(job).map(({ key, label, icon, href }) => ({ key, label, icon, href, section: sectionOf(href)?.key }));
  const mine: { key: string; label: string; icon: Icon_; href: string }[] = mineFor(job).map((s) => ({ key: s.key, label: s.label, icon: s.icon, href: s.pages[0].href }));
  // the person's 1:1s (ADR 0277): theirs to read, and a coordinator's to hold; opened by the same right as Leave (every member of staff)
  if (rights.includes("leave")) mine.push({ key: "one-to-one", label: "1:1s", icon: "coordinator", href: "/staff/one-to-one" });
  return (
    <WalkProvider sections={sections} places={setupPlaces(rights)} waiting={waiting} tickets={tickets} work={work}>
      <AppBadge />
      <div data-block="AppFrame" data-frame className="flex min-h-dvh bg-[var(--ground)] text-[var(--ink)]">
        <NavPending />
        <MenuRail setup={holdsSetup(rights)} chosen={menu === "open" || menu === "folded" ? menu : undefined} />
        <div className="flex min-w-0 flex-1 flex-col">
        <header data-bar className="border-b border-[var(--line)] text-[var(--bar-ink)] print:hidden">
          <div className="flex h-[var(--bar-h)] w-full items-center gap-[var(--space-3)] px-[var(--space-3)] md:gap-[var(--space-4)] md:px-[var(--space-4)]">
            {/* under 901 px the logo is here; from there it is the rail's head. It does not load My day in advance: a full
                prefetch of a dynamic page is the whole page built, and it was built again after every click on every screen
                (live, 16-17 Dec 2026: 790 builds of My day in 38 hours, 5 s each at the median, 45 s at the worst 5%). */}
            <Link href="/my-day" data-bar-logo className="flex shrink-0 items-center rounded-[var(--radius-control)] no-underline focus-visible:outline-[var(--bar-ink)]">
              <BrandMark />
            </Link>
            <div className="ml-auto flex min-w-0 items-center gap-[var(--space-2)] max-[700px]:flex-1 max-[700px]:justify-end">
              <NewMenu things={things} />
              <SearchBox ask={ask} />
              <ReportLink />
              {rights.includes("tickets") ? <TicketBell /> : null}
              <Person name={me.name}>
                <AccountLink name={me.name} classes={classesSaid(me)} />
                {coordinator ? <ActingAsSwitch on={acting} /> : null}
                <MineLinks lines={mine} />
                <SetupLink />
                <DocumentsLink />
                <HelpLink />
                {me.devBypass ? (
                  <span className="rounded-[var(--radius-pill)] bg-[var(--state-wait-bg)] px-[var(--space-2)] text-[var(--ink)]">dev bypass</span>
                ) : (
                  <form action={signOut} className="contents">
                    <SignOutLine />
                  </form>
                )}
              </Person>
            </div>
          </div>
        </header>
        <div className="flex min-w-0 flex-1 flex-col max-[900px]:pb-[calc(56px+env(safe-area-inset-bottom))]">
          <main className="flex w-full min-w-0 flex-1 flex-col">
            <Suspense fallback={null}>
              <DocTitle />
            </Suspense>
            <EntityRights rights={rights} grades={gradeRows.list.map(({ code, name }) => ({ code, name }))}>{children}</EntityRights>
          </main>
          {mayUse(me, "the_map") ? (
            <footer className="w-full px-[var(--space-3)] py-[var(--space-3)] text-[length:var(--text-label)] md:px-[var(--space-4)] print:hidden">
              <MapLink />
            </footer>
          ) : null}
        </div>
        </div>
        <TabBar setup={holdsSetup(rights)} />
      </div>
    </WalkProvider>
  );
}

type To = { href: string; label: string };

/** Capture here (SPEC §5, CaptureBar): the two ways to record what is in view. Drawn by a screen whose lesson or child is in view. */
export function CaptureHere({ children }: { children: ReactNode }) {
  return (
    <section aria-label="Capture here" data-rail-part="capture">
      <h2 className="mb-[var(--space-1)] text-[length:var(--text-eyebrow)] text-[var(--ink-muted)]">Capture here</h2>
      <div className="grid gap-[var(--space-1)]">{children}</div>
    </section>
  );
}

/** The rail, as the wireframes draw it (docs/frontend/wireframes/kit.css `.rail`): at the right of the page (below it on a phone), a stack
 *  of boxes in this order: the child peek when one is chosen, "Connected to" (each edge a kind tile, its name and a caption saying what
 *  it is or where it stands), a facts card where the screen has one, and "Capture here" where a lesson or a child is in view. An edge is a
 *  screen id: it is drawn only when that screen is built (lib/built.ts). */
/** `href`: an edge to a screen of the slice being built, whose address the page knows (its screen is not in `merged_slices` yet, so the id alone draws nothing).
 *  `fallback`: the address of the page that does this work today, drawn while the screen is not built (an old page that is still live).
 *  `line`: the caption under the name ("fortnight 9, week A"); `kind` colours the tile and defaults from the icon. */
export type Edge = { screen: string; params?: Record<string, string>; label: string; icon: Parameters<typeof Icon>[0]["name"]; href?: string; newTab?: boolean; fallback?: string; line?: string; kind?: Kind };

/** The kind (and so the colour) of an edge's tile when the page names none: what the thing it opens is. */
const KIND_OF: Partial<Record<Edge["icon"], Kind>> = {
  class: "child", child: "child", parent: "child", absent: "child",
  week: "period", fortnight: "period", period: "period", today: "period", table: "period", board: "period", moved: "period", clash: "period", frozen: "period", late: "period",
  skill: "skill", tree: "skill", sprout: "skill", leaf: "skill", correct: "skill",
  assessment: "assessment", checklist: "assessment", form: "assessment",
  activity: "activity", materials: "activity", setup: "activity",
  objective: "objective",
  note: "note", record: "note", play: "note",
};
const kindOfEdge = (e: Pick<Edge, "icon" | "kind">): Kind => e.kind ?? KIND_OF[e.icon] ?? "period";

/** The second line of a rail link when the page gives none: what the screen it opens is, in the wireframes' words (docs/frontend/
 *  wireframes, the rails' `<small>`). Words only, never a number: a count is the page's own `line`, read from its rows. */
const LINE_OF: Partial<Record<string, string>> = {
  today: "the day's periods",
  timetable: "the live grid",
  materials: "what to lay out",
  rules: "what the draft reads",
  fortnight: "its plan and its state",
  draft: "from the rules",
  moves: "the next step",
  period: "the period",
  record: "a note about this class",
  notes: "notes to confirm",
  confirm: "notes to confirm",
  children: "every class",
  picture: "the class picture",
  child: "the child",
  assessments: "papers, approvals and results",
  assessment: "the assessment",
  paper: "answers to judge",
  reports: "for parents",
  curriculum: "every grade",
  "skills-approve": "read and approve their levels",
  bank: "the questions papers are made from",
  skill: "the skill",
  skillset: "the skill set",
  objective: "the objective",
  activity: "the activity",
  staff: "who teaches what",
  classes: "classes and children",
  setup: "the school's setup",
  "today-educator": "the day's periods",
};

// a titled box of the rail: the one card, on a quiet ground (components/cards.tsx)
const QUIET = { className: "card", "data-card": "", "data-tone": "quiet" } as const;

export function Rail({ edges = [], capture, peek, facts, cards, boxes = [] }: { edges?: Edge[]; capture?: ReactNode; peek?: ReactNode; facts?: ReactNode; cards?: ReactNode; boxes?: { title: string; body: ReactNode }[] }) {
  const drawn = edges.map((e) => ({ ...e, href: e.href ?? screenHref(e.screen, e.params) ?? e.fallback ?? null })).filter((e): e is typeof e & { href: string } => e.href !== null);
  if (!drawn.length && !capture && !peek && !facts && !cards && !boxes.length) return null;
  return (
    <aside aria-label="Rail" data-rail className="grid content-start gap-[var(--space-4)]">
      {peek}
      {drawn.length ? (
        <section aria-label="Connected to" {...QUIET}>
          <h2 className="mb-[var(--space-1)] text-[length:var(--text-eyebrow)] text-[var(--ink-muted)]">Connected to</h2>
          <ul className="b-rlist !gap-[var(--space-2)]">
            {drawn.map((e, i) => {
              // the caption describes the link; the link's name stays the screen's own word (a test or a screen reader finds "Notes")
              const line = e.line ?? LINE_OF[e.screen];
              const id = `rail-line-${i}`;
              return (
                <li key={e.href}>
                  <Link href={e.href} {...(e.newTab ? { target: "_blank", rel: "noreferrer" } : {})} className="b-ritem" data-rail-link data-kind={kindOfEdge(e)} aria-describedby={line ? id : undefined}>
                    <span data-block="KindTile" data-kind={kindOfEdge(e)} className="b-tile">
                      <Icon name={e.icon} size={20} />
                    </span>
                    <span>
                      {e.label}
                      {line ? (
                        <small id={id} aria-hidden="true" data-rail-line>
                          {line}
                        </small>
                      ) : null}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
      {cards}
      {boxes.map((b) => (
        <section key={b.title} aria-label={b.title} {...QUIET}>
          <h2 className="mb-[var(--space-1)] text-[length:var(--text-eyebrow)] text-[var(--ink-muted)]">{b.title}</h2>
          {b.body}
        </section>
      ))}
      {facts}
      {capture ? (
        <div {...QUIET}>
          <CaptureHere>{capture}</CaptureHere>
        </div>
      ) : null}
    </aside>
  );
}

/** A page of the educator's site (docs/ux-rules.md rule 1): its title says what it is for, one line says more, ONE main action is
 *  where a thumb finds it, and the page ends on the next step, so there is no dead end. The trail above the title is two
 *  levels, the door and the thing. `details` is where the setup and the numbers for a reader of statistics wait (rule 8); `rail` is
 *  drawn beside the page (below it on a phone). The slots are required props, so a page that leaves one out does not compile;
 *  `purpose` is held to PURPOSE_MAX by tests/test_ux_rules.py and the rendered test. */
export function Screen({
  stage,
  stageName,
  stageChip,
  trail,
  title,
  heading,
  purpose,
  lead,
  action,
  next,
  details,
  rail,
  panel,
  panelHalf,
  tabs,
  children,
}: {
  stage: string;
  /** A name after the small-caps line, drawn through EntityLink (a child's page says whose it is). */
  stageName?: ReactNode;
  /** A state chip beside the small-caps line (the Timetable says Live or Planning there). */
  stageChip?: ReactNode;
  /** The page's own path above the title (components/crumbs.tsx), where the door and the thing are not enough: a curriculum detail page. */
  trail?: ReactNode;
  title: string;
  /** The title as drawn, when it is a name that links (EntityLink); `title` stays the plain words. */
  heading?: ReactNode;
  purpose: string;
  /** what this one thing is, in its own words: always seen (the purpose waits behind the ⓘ) */
  lead?: ReactNode;
  /** The one main action; a screen whose main action is one of its own controls marks that control `data-ux="action"` and passes none. */
  action?: ReactNode;
  next?: To | null;
  details?: To;
  rail?: ReactNode;
  /** The DetailPanel (page charter A2): the right side of a page moved onto the charter; it takes the rail's place. */
  panel?: ReactNode;
  /** An open panel takes half the width: a page whose own list is narrow (Classes) and whose panel holds the real list (a class's children).
   *  18 Dec live: a 430px table, a blank middle and the children squeezed into a 320px panel as cards. */
  panelHalf?: boolean;
  /** The row of tabs this page shares with the pages beside it, where no layout draws it (Attendance, Events): over the title, as on every such page. */
  tabs?: ReactNode;
  children: ReactNode;
}) {
  // the wireframes' `.page`: the main column (trail, title, purpose, the action, the page) and the rail beside it from the top. A
  // DetailPanel with nothing chosen is not a column: it is the band under the title, and the page takes the full width.
  // Its numbers are the band; its other facts (a chart, a timeline, what changed lately) sit at the page's foot, under the work, so the list a
  // person came for starts on the first screen (13 Nov 2026).
  type Closed = { open?: unknown; summary: { title: string; stats: readonly unknown[]; after?: ReactNode } };
  const closed = isValidElement<Closed>(panel) && panel.type === DetailPanel && !panel.props.open ? panel.props : null;
  const band = closed ? <DetailPanel summary={{ ...closed.summary, after: undefined } as Parameters<typeof DetailPanel>[0]["summary"]} /> : null;
  const foot = closed?.summary.after ? (
    <section aria-label={closed.summary.title || "More about this page"} data-panel-more className="b-summary-more">
      {closed.summary.after}
    </section>
  ) : null;
  if (closed) panel = undefined;
  const head = (
    <>
      <PageHeader stage={stage} stageName={stageName} title={title} heading={heading} sub={purpose} lead={lead} inColumn chip={stageChip} trail={trail} />
      <div className={action !== undefined || details || band ? "b-actionrow flex flex-wrap items-center gap-[var(--space-2)]" : "b-actionrow"} data-ux={action !== undefined ? "action" : undefined}>
        {action}
        {band}
        {details ? (
          <Link href={details.href} className="ml-auto inline-flex min-h-[var(--tap)] items-center text-[length:var(--text-label)]" data-ux="details">
            {details.label}
          </Link>
        ) : null}
      </div>
    </>
  );
  // An open DetailPanel details the page's work, so it starts level with it: the title and the action row span the page above both
  // columns, and the panel's top meets the first thing of the page's own (its filters, its table, its grid), sticky from there.
  // The rail is the wireframes' column from the top, beside the title.
  return (
    <Body>
     <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-[var(--space-3)]" data-body>
      {tabs}
      {panel ? head : null}
      <div
        className={
          panel && panelHalf
            ? "grid grid-cols-[minmax(0,1fr)] items-start gap-[var(--space-4)] lg:grid-cols-2"
            : panel
            ? "grid grid-cols-[minmax(0,1fr)] items-start gap-[var(--space-4)] min-[1000px]:grid-cols-[minmax(0,1fr)_320px] min-[1600px]:grid-cols-[minmax(0,1fr)_380px] min-[1000px]:gap-[var(--space-4)]"
            : rail
              ? "grid gap-[var(--space-4)] min-[1000px]:grid-cols-[minmax(0,1fr)_320px] min-[1000px]:gap-[var(--space-5)]"
              : undefined
        }
      >
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-[var(--space-3)]" data-column>
          {panel ? null : head}
          {children}
          {foot}
          {next ? (
            <nav className="border-t border-[var(--line)] pt-[var(--space-3)]" aria-label="Next step">
              <Link href={next.href} className="chip" data-ux="next">
                {/^Back to /.test(next.label) ? `← ${next.label}` : `${next.label} →`}
              </Link>
            </nav>
          ) : null}
        </div>
        {panel ?? rail}
      </div>
     </div>
    </Body>
  );
}

/** The bare frame (`frame: bare` in screens.json: Sign in): the logo large and the form, no bar, no trail, no rail. */
/** `view` is set on a parent page the office is seeing as that parent (ADR 0172): the Notice and "Stop seeing as parent"
 *  on top, and everything else inside a disabled fieldset so no other button can be pressed. */
export function BareFrame({ children, view }: { children: ReactNode; view?: { viewer: string | null; first: string } }) {
  return (
    <main data-frame="bare" className="mx-auto flex min-h-dvh max-w-105 flex-col justify-center bg-[var(--ground)] px-5 py-10 text-[var(--ink)]">
      <div className="mb-[var(--space-5)]">
        <BrandMark size="large" />
      </div>
      {view?.viewer ? (
        <>
          <Notice tone="bamboo">You are seeing {view.first}&apos;s page as they see it. Nothing here can be changed.</Notice>
          <form method="post" action="/setup/families/stop-viewing" className="mb-4">
            <button type="submit" className="b-btn">
              Stop seeing as parent
            </button>
          </form>
          <fieldset disabled className="contents">
            {children}
          </fieldset>
        </>
      ) : (
        children
      )}
    </main>
  );
}
