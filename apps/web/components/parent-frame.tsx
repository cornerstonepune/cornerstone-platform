import type { ReactNode } from "react";
import { BrandMark } from "@/components/brand-mark";
import { Notice } from "@/components/parts";
import { ParentKids, ParentTabs, type ParentTab } from "@/components/parent-nav";
import { signOutParent } from "@/app/parent/actions";
import { parentChildren } from "@/app/parent/data";
import { maskedPhone } from "@/lib/parent-session";
import { Icon } from "@/lib/icons";

/** The parent console's tabs (ADR 0190, 0192): Home, Progress, Timetable, Messages, Fees. A tab is current on its own path and the paths under `owns`. */
export const PARENT_TABS: readonly ParentTab[] = [
  { href: "/parent", label: "Home", icon: "parent", owns: ["/parent", "/parent/notices"] },
  { href: "/parent/progress", label: "Progress", icon: "assessment", owns: ["/parent/progress"] },
  { href: "/parent/timetable", label: "Timetable", icon: "week", owns: ["/parent/timetable"] },
  { href: "/parent/messages", label: "Messages", icon: "tickets", owns: ["/parent/messages", "/parent/send"] },
  { href: "/parent/pay", label: "Fees", icon: "money", owns: ["/parent/pay", "/parent/receipts", "/parent/care"] },
];

/** The one frame of every parent page (ADR 0190, SO-parent-console): brand, the tabs (top bar, or the foot of a phone), the children as
 *  chips, who is signed in and Sign out, then the page in up to ~1040 px. `view` is set when the office is seeing this parent's page
 *  (ADR 0172): the notice and "Stop seeing as parent" on top, the page inside a disabled fieldset, exactly as BareFrame does. */
/** `child` is the child the page was asked for (`?child=`), checked here against the family's own children: when it is one of them, every tab and
 *  chip keeps it. */
export async function ParentFrame({ me, child, children }: { me: { id: string; phone: string; viewer: string | null; first: string }; child?: string; children: ReactNode }) {
  const kids = (await parentChildren(me.id)).map((c) => ({ id: c.child_id, name: c.first_name }));
  const chosen = kids.find((k) => k.id === child)?.id;
  const shown = chosen ?? kids[0]?.id;
  return (
    <div data-frame="parent" className="min-h-dvh bg-[var(--surface)] text-[var(--ink)] max-md:pb-[calc(var(--space-7)+env(safe-area-inset-bottom))]">
      <header className="border-b border-[var(--line)] bg-[var(--panel)]">
        <div className="mx-auto flex max-w-260 flex-wrap items-center gap-x-[var(--space-4)] gap-y-[var(--space-2)] px-[var(--space-3)] py-[var(--space-2)]">
          <BrandMark />
          <ParentTabs tabs={PARENT_TABS} child={chosen} />
          <div className="flex items-center gap-[var(--space-3)] text-[length:var(--text-label)] text-[var(--ink-muted)] max-md:ml-auto">
            <p>Signed in as {maskedPhone(me.phone)}</p>
            {me.viewer ? null : (
              <form action={signOutParent}>
                <button type="submit" className="inline-flex items-center gap-[var(--space-1)] underline">
                  <Icon name="sign-out" size={16} />
                  Sign out
                </button>
              </form>
            )}
          </div>
        </div>
        {kids.length ? (
          <div className="mx-auto max-w-260 px-[var(--space-3)] pb-[var(--space-2)]">
            <ParentKids kids={kids} shown={shown} />
          </div>
        ) : null}
      </header>
      <main className="mx-auto max-w-260 px-[var(--space-3)] py-[var(--space-4)]">
        {me.viewer ? (
          <>
            <Notice tone="bamboo">You are seeing {me.first}&apos;s page as they see it. Nothing here can be changed.</Notice>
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
    </div>
  );
}
