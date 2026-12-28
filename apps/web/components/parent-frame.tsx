import { Suspense, type ReactNode } from "react";
import { DocTitle } from "@/components/frame/doc-title";
import { BrandMark } from "@/components/brand-mark";
import Link from "@/components/link";
import { Notice } from "@/components/parts";
import { ParentKids, ParentTabs, type ParentTab } from "@/components/parent-nav";
import { signOutParent } from "@/app/parent/actions";
import { parentChildren } from "@/app/parent/data";
import { pagesOff, type ParentPart } from "@/lib/parent-pages";
import { maskedPhone } from "@/lib/parent-session";
import { CueTile, type CueName } from "@/components/cue";
import { Icon } from "@/lib/icons";

/** The parent console's tabs (ADR 0190, 0192): Home, Progress, Timetable, Messages, Fees. A tab is current on its own path and the paths under `owns`;
 *  one with a `part` is left out while the school has that part switched off. */
export const PARENT_TABS: readonly (ParentTab & { part?: ParentPart })[] = [
  { href: "/parent", label: "Home", icon: "parent", owns: ["/parent", "/parent/notices"] },
  { href: "/parent/progress", label: "Progress", icon: "assessment", owns: ["/parent/progress"], part: "progress" },
  { href: "/parent/timetable", label: "Timetable", icon: "week", owns: ["/parent/timetable"], part: "timetable" },
  { href: "/parent/messages", label: "Messages", icon: "tickets", owns: ["/parent/messages", "/parent/send"], part: "messages" },
  { href: "/parent/pay", label: "Fees", icon: "money", owns: ["/parent/pay", "/parent/receipts", "/parent/care"] },
];

/** One step of a parent page's path above its title: words, and where they lead (the last step, the page itself, has none). */
export type ParentStep = readonly [label: string, href?: string];

/** The one frame of every parent page (ADR 0190, ADR 0213): a white bar with the logo and the children (chips, one per child, when there
 *  is more than one), the tabs (under the bar on a computer, at the foot of a phone), then the page in up to 960 px: its path (every page
 *  under Home, `trail`), the page, and at the foot who is signed in and Sign out. `view` is set when the office is seeing this parent's
 *  page (ADR 0172): the notice and "Stop seeing as parent" on top, the page inside a disabled fieldset, exactly as BareFrame does.
 *  `child` is the child the page was asked for (`?child=`), checked here against the family's own children: when it is one of them,
 *  every tab and chip keeps it. */
export async function ParentFrame({
  me,
  child,
  trail,
  children,
}: {
  me: { id: string; phone: string; viewer: string | null; first: string };
  child?: string;
  trail?: readonly ParentStep[];
  children: ReactNode;
}) {
  const [own, off] = await Promise.all([parentChildren(me.id), pagesOff()]);
  const kids = own.map((c) => ({ id: c.child_id, name: c.first_name }));
  const chosen = kids.find((k) => k.id === child)?.id;
  const shown = chosen ?? kids[0]?.id;
  const home = chosen ? `/parent?child=${chosen}` : "/parent";
  return (
    <div data-frame="parent" className="min-h-dvh bg-[var(--ground)] text-[length:var(--text-body)] text-[var(--ink)] max-md:pb-[calc(var(--space-7)+var(--space-4)+env(safe-area-inset-bottom))]">
      {/* the tabs come before the chips in the page's order (the lit tab is the first current link a reader meets); the chips still show top right */}
      <header className="border-b border-[var(--line)] bg-[var(--ground)]">
        <div className="mx-auto flex max-w-240 flex-wrap items-center gap-x-[var(--space-4)] px-[var(--space-3)] pt-[var(--space-2)]">
          <Link href={home} aria-label="Home" className="order-1 shrink-0">
            <BrandMark />
          </Link>
          <div className="order-3 w-full">
            <ParentTabs tabs={PARENT_TABS.filter((t) => !t.part || !off.has(t.part))} child={chosen} />
          </div>
          <span className="order-2 ml-auto pb-[var(--space-2)] md:pb-0">{kids.length > 1 ? <ParentKids kids={kids} shown={shown} /> : null}</span>
        </div>
      </header>
      <main className="mx-auto max-w-240 px-[var(--space-3)] pt-[var(--space-4)] pb-[var(--space-7)]">
        <Suspense fallback={null}>
          <DocTitle />
        </Suspense>
        {me.viewer ? (
          <div className="mb-[var(--space-4)] grid gap-[var(--space-2)]">
            <Notice tone="bamboo">You are seeing {me.first}&apos;s page as they see it. Nothing here can be changed.</Notice>
            <form method="post" action="/setup/families/stop-viewing">
              <button type="submit" className="b-btn">
                Stop seeing as parent
              </button>
            </form>
          </div>
        ) : null}
        {trail?.length ? (
          <nav aria-label="Where you are" data-trail className="mb-[var(--space-2)]">
            <ol className="flex flex-wrap items-center gap-x-[var(--space-1)] text-[length:var(--text-secondary)] text-[var(--ink-muted)]">
              {[["Home", home] as ParentStep, ...trail].map(([label, href], i, all) => (
                <li key={`${i}-${label}`} className="inline-flex items-center gap-[var(--space-1)]">
                  {href && i < all.length - 1 ? (
                    <Link href={href} className="inline-flex min-h-[var(--space-5)] items-center text-[var(--link)] underline">
                      {label}
                    </Link>
                  ) : (
                    <span aria-current="location" className="font-semibold text-[var(--ink)]">
                      {label}
                    </span>
                  )}
                  {i < all.length - 1 ? <span aria-hidden="true">›</span> : null}
                </li>
              ))}
            </ol>
          </nav>
        ) : null}
        {me.viewer ? (
          <fieldset disabled className="contents">
            {children}
          </fieldset>
        ) : (
          children
        )}
      </main>
      <footer className="mx-auto flex max-w-240 flex-wrap items-center gap-x-[var(--space-3)] gap-y-[var(--space-1)] border-t border-[var(--line)] px-[var(--space-3)] py-[var(--space-3)] text-[length:var(--text-secondary)] text-[var(--ink-muted)]">
        <p>Signed in as {maskedPhone(me.phone)}</p>
        {me.viewer ? null : (
          <form action={signOutParent}>
            <button type="submit" className="inline-flex min-h-[var(--tap)] items-center gap-[var(--space-1)] underline">
              <Icon name="sign-out" size={16} />
              Sign out
            </button>
          </form>
        )}
      </footer>
    </div>
  );
}

/** One box of a parent page (ADR 0213, the parent sample): a white card on a faint line, its title (17 px) and what it holds, named for
 *  screen readers by `label` (its title when not given). `cue` draws the tile that says what it is about. `aside` sits at the title's right: a status, a count or a quiet link. */
export function ParentCard({ title, label, cue, aside, children, className }: { title: ReactNode; label?: string; cue?: CueName; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section aria-label={label ?? (typeof title === "string" ? title : undefined)} className={`card grid content-start gap-[var(--space-2)] ${className ?? ""}`}>
      <div className="flex flex-wrap items-center justify-between gap-x-[var(--space-3)] gap-y-[var(--space-1)]">
        <span className="flex min-w-0 items-center gap-[var(--space-2)]">
          {cue ? <CueTile cue={cue} quiet /> : null}
          <h2 className="text-[length:var(--text-title-section)] font-semibold">{title}</h2>
        </span>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** A parent page's head (ADR 0213 P1, ADR 0279): what it is about as a tile, the one title, and a line under it only when the line is news
 *  (who, which day, how much), never what the page is for. */
export function ParentHead({ title, cue, line, children }: { title: ReactNode; cue?: CueName; line?: ReactNode; children?: ReactNode }) {
  return (
    <div className="mb-[var(--space-4)] flex flex-wrap items-center justify-between gap-[var(--space-3)]">
      <div className="flex min-w-0 items-center gap-[var(--space-3)]">
        {cue ? <CueTile cue={cue} big quiet /> : null}
        <div className="grid min-w-0 gap-[var(--space-0)]">
          <h1 className="text-[length:var(--text-title-page)] leading-tight font-semibold">{title}</h1>
          {line ? <p className="text-[length:var(--text-body)] text-[var(--ink-muted)]">{line}</p> : null}
        </div>
      </div>
      {children}
    </div>
  );
}
