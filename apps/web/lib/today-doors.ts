// Where a door on Today opens (UI-7). The screen of the new design when its slice has merged (lib/built.ts), else the page that
// does that work today when one is live, else nothing: a door whose target is not there is not drawn, so nothing is a dead link.
// Each unbuilt target is listed in docs/notes/UI-7.md; it is drawn by itself the day its slice merges.
import { screenHref } from "./built";

export type Door = { screen: string; params?: Record<string, string>; live: string | null };
export const open = (d: Door): string | null => screenHref(d.screen, d.params) ?? d.live;

const q = (o: Record<string, string>) => new URLSearchParams(o).toString();

export const DOORS = {
  confirm: (id: string): Door => ({ screen: "confirm", params: { id }, live: `/notes/${encodeURIComponent(id)}` }),
  notes: (): Door => ({ screen: "notes", live: "/notes" }),
  picture: (classId: string): Door => ({ screen: "picture", params: { class: classId }, live: `/children/${encodeURIComponent(classId)}` }),
  /** `session`: the lesson's own id when it has one (the new page is a session's); a part of the day with none opens the old period page by its period. */
  period: (id: string, classId: string, day: string, session?: string): Door =>
    session ? { screen: "period", params: { id: session }, live: `/period/${encodeURIComponent(session)}` } : { screen: "period", params: { id }, live: `/period/${encodeURIComponent(id)}?${q({ class: classId, day })}` },
  timetable: (): Door => ({ screen: "timetable", live: "/timetable" }),
  payments: (): Door => ({ screen: "care", live: "/setup/families?show=claims" }),
  materials: (): Door => ({ screen: "materials", live: "/timetable/materials" }),
  staff: (): Door => ({ screen: "staff", live: "/setup/staff" }),
  // the clashes are accepted on the timetable's fortnight, in its Conflicts tab, which lists one class's: `at` names the fortnight and
  // class of the first clash not accepted, or the page would open on the first class with lessons (a clash card had no button: u65, 22 Dec 2026)
  moves: (at?: { fn: number; class: string }): Door => ({ screen: "moves", live: `/timetable?${q({ view: "fortnight", tab: "conflicts", ...(at ? { fn: String(at.fn), class: at.class } : {}) })}` }),
  // a draft timetable is approved on its fortnight: `fn` is the first one waiting (the row had no way on, ADR 0294)
  draft: (fn?: number): Door => ({ screen: "draft", live: `/timetable?${q({ view: "fortnight", ...(fn ? { fn: String(fn) } : {}) })}` }),
  activity: (code: string): Door => ({ screen: "activity", params: { code }, live: `/setup/activities/${encodeURIComponent(code)}` }),
  fortnight: (n: number): Door => ({ screen: "fortnight", params: { n: String(n) }, live: null }),
};
