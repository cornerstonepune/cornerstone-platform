import { Screen } from "@/components/app-frame";
import { PictureTable } from "@/components/children/picture-table";
import { DetailPanel, parseOpen } from "@/components/detail-panel";
import { EmptyState } from "@/components/empty-state";
import { FilterBar } from "@/components/filter-bar";
import { NotYours } from "@/components/not-yours";
import { STATES } from "@/components/status-chip";
import { SwitchedOff } from "@/components/children/switched-off";
import { AnswersWaiting, ClassAbout, classViews } from "@/components/children/class-about";
import { ClassList } from "@/components/children/class-list";
import { ClassViews } from "@/components/children/class-views";
import { childOpened } from "@/components/children/child-panel";
import { ViewToggle } from "@/components/kanban-board";
import { requireStaff } from "@/lib/auth";
import { answersWaiting, classCards, screensOn } from "@/lib/children-reads";
import { classOf, pictureOf } from "@/lib/children-picture";
import { byRoll } from "@/lib/children-view";
import { cardsOf, tilesOf } from "@/lib/class-picture";
import { childPanelOf } from "@/lib/child-panel";
import { scaleTone } from "@/lib/state-scale";
import { needRight } from "@/lib/rights";

type Q = { show?: string; skill?: string; open?: string; tab?: string; view?: string; topic?: string; subject?: string; kp?: string };

// One class (ADR 0320). It opens on its children, one line each (ClassList); the other views are the same children against skills.
// "By skill" is the class picture (page charter B5), a Workspace: choose the skill (or every skill) first; on the left the class as a grid of child cards
// (Sr. No. and first name) coloured by where each child is on it; on the right the child chosen, in tabs Skills · Notes · Papers · Report, or,
// with no child chosen, the four tiles that count the class on the scale. The address carries the skill, the child (`open=child:<Sr. No.>`,
// never a name) and the tab, so a picture can be linked and reloaded. Names are read through pii.read_child for the classes the person sees.
export default async function Picture({ params, searchParams }: { params: Promise<{ class: string }>; searchParams: Promise<Q> }) {
  await needRight("children");
  const me = await requireStaff();
  if (!(await screensOn())) return <SwitchedOff title="Class" stage="" />;
  const { class: classId } = await params;
  const sp = await searchParams;
  const cls = await classOf({ ...me, email: me.email }, classId);
  if (!cls) return <NotYours what="This class" />;
  // said as its card on Children says it ("Grade 1"), so the card and the page it opens read as one
  const card = (await classCards({ ...me, email: me.email })).find((c) => c.id === classId);
  const name = card?.name ?? cls.section;
  // an address that names a skill or an open child is the picture's own, from before the class opened on its children
  const view = sp.view === "topic" || sp.view === "matrix" || sp.view === "picture" ? sp.view : sp.skill || sp.open ? "picture" : "list";
  if (view === "list") return <ClassList me={me} classId={classId} section={cls.section} name={name} campus={card?.campus ?? null} show={sp.show} />;
  const p = await pictureOf({ ...me, email: me.email }, classId);
  if (!p) return <NotYours what="This class" />;
  const toggle = <ViewToggle current={view} views={classViews(classId)} />;
  if (view !== "picture") return <ClassViews me={me} classId={classId} section={p.section} name={name} count={p.kids.length} view={view} q={sp as Record<string, string | undefined>} toggle={toggle} />;
  // the skill chosen, or every skill when none is (or the address names one nobody in the class was seen on)
  const skill = p.skills.find((s) => s.code === sp.skill) ?? null;
  const kids = [...p.kids].sort(byRoll);
  const cards = cardsOf(kids, p.cells, skill?.code ?? null);
  const here = (over: { open?: string; tab?: string }) => {
    const u = new URLSearchParams({ view: "picture" });
    for (const [k, v] of Object.entries({ skill: skill?.code, ...over })) if (v) u.set(k, v);
    return `/children/${classId}?${u}`;
  };
  const opened = parseOpen(sp.open);
  const [chosen, answers] = await Promise.all([
    opened?.kind === "child" ? childPanelOf({ ...me, email: me.email }, classId, opened.id) : null,
    answersWaiting({ ...me, email: me.email }, p.section),
  ]);
  const shown = skill ? skill.name : "every skill";
  const tiles = tilesOf(cards).map((t) => ({ id: t.state, n: t.n, line: STATES[t.state].words, tone: scaleTone(t.state) }));
  return (
    <Screen
      stage={`${kids.length} ${kids.length === 1 ? "child" : "children"}`}
      title={name}
      purpose="Where each child in the class stands on a skill. Tick children to make one paper for them."
      action={
        <>
          <ClassAbout classId={classId} section={p.section} toggle={toggle} />
          <FilterBar action={`/children/${classId}`} keep={{ view: "picture", open: sp.open, tab: sp.tab }} filters={[{ name: "skill", label: "Skill", value: skill?.code, all: "All skills", starting: true, options: p.skills.map((s) => [s.code, `${s.name} · ${s.seen} seen`] as const) }]} />
        </>
      }
      panel={
        <DetailPanel
          open={chosen ? childOpened(chosen, { tab: sp.tab, closeHref: here({}), full: `/growth/${chosen.id}`, note: `/growth/${chosen.id}?tab=notes` }) : null}
          summary={{ title: `The class on ${shown}`, stats: tiles }}
        />
      }
    >
      <AnswersWaiting n={answers} section={p.section} />
      {p.skills.length === 0 ? <EmptyState>Not seen yet. No child has been seen on a skill, so every card is grey.</EmptyState> : null}
      {p.rebuilt ? <p className="b-caption mb-2">Rebuilt {p.rebuilt.slice(0, 16).replace("T", " ")}, from confirmed notes</p> : null}
      <h2 className="mb-2 text-body">The class on {shown}</h2>
      <PictureTable cards={cards} section={p.section} shown={shown} href={(c) => here({ open: `child:${c.roll}` })} chosen={chosen?.roll} />
    </Screen>
  );
}
