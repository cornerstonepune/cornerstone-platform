import { coversOf, type FeeService } from "@/lib/fee-services";
import { EngineDown, ENGINE_RESTARTING } from "@/lib/engine";
import { sql } from "@/lib/db";
import { school } from "@/lib/queries-coordinator";
import { riders, routes } from "../transport/data";
import { bookings, claimsToCheck, clubPlaces, waitingForParents, type Booking } from "./data";

// Daycare, clubs, bus (ADR 0338): every place of a month as one line, a child's daycare, each club and the bus alike. Reads only: a place, its fee and what is
// left of it are the database's (`fee_lines_left`, the fees page's own figure) or the engine's month; names only through `pii.read_child`.

/** Where a place stands: not booked yet (the parent is asked), not charged yet, to pay, late, a payment to check, paid, or the child had it last month and not now. */
export type Stands = "new" | "open" | "due" | "late" | "check" | "paid" | "gone";
export type Service = Exclude<FeeService, "school">;
export type Place = {
  key: string; childId: string; name: string; /** the child's class in the month's school year */ grade: string | null; gradeName: string | null; family: string;
  service: Service; /** the club's or the route's own name */ of: string | null;
  days: number[]; times: string; pickup: string; /** the last month of a place that stops */ until: string | null;
  fee: number | null; stands: Stands; /** ISO */ due: string | null; /** what a press would charge today for paying late */ lateFee: number; notEnlisted: boolean;
};
type Line = { daycare: string | null; club: string | null; bus: string | null; amount: number; due: string; left: number };
const ORDER: readonly Stands[] = ["check", "late", "new", "due", "paid", "open", "gone"];
/** One time for the whole week is said alone, the days being drawn; a week of several in `words`, which name each day. */
const timesOf = (slots: Booking["slots"], words?: string) => { const t = [...new Set(slots.map((s) => `${s.start}–${s.end}`))]; return t.length > 1 && words ? words : t.join(", "); };
const daysOf = (slots: Booking["slots"]) => [...new Set(slots.map((s) => s.weekday))];

/** The month's places (`month` is YYYY-MM) for someone with these rights: what needs the office first, then by child. `down`: the engine could not say who is in daycare. */
export async function placesOf(month: string, actor: string, today: string, { care, fees }: { care: boolean; fees: boolean }): Promise<{ places: Place[]; down: string | null }> {
  const first = `${month}-01`;
  let down: string | null = null;
  const [booked, clubs, bus, prices, waiting, lines, claims] = await Promise.all([
    care ? bookings(month, actor).catch((e) => { if (!(e instanceof EngineDown)) throw e; down = e.message || ENGINE_RESTARTING; return null; }) : null,
    care ? clubPlaces(month, actor) : [],
    fees ? riders(month, actor) : [],
    fees ? routes(month) : [],
    care ? waitingForParents(month, actor) : [],
    // what each place of the month came to, and what is left of it
    sql<Line[]>`
      select c.care_booking_id::text as daycare, c.club_place_id::text as club, c.transport_place_id::text as bus, c.amount::float8 as amount, c.due_on::text as due, l.left_to_pay::float8 as left
      from (select distinct family_id from fee_charge where tenant_id = ${school()} and kind = 'service' and service_month = ${first}::date) f
      cross join lateral fee_lines_left('infinity', f.family_id) l join fee_charge c on c.id = l.charge_id
      where c.kind = 'service' and c.service_month = ${first}::date`,
    claimsToCheck(),
  ]);
  const paidFor = (key: "daycare" | "club" | "bus") => new Map(lines.flatMap((l) => (l[key] ? [[l[key], l] as const] : [])));
  const [D, C, B] = [paidFor("daycare"), paidFor("club"), paidFor("bus")];
  const waits = new Set(waiting.filter((w) => w.slots.length).map((w) => w.childId));
  const blank = { of: null, days: [], times: "", pickup: "", until: null, fee: null, lateFee: 0, notEnlisted: false };
  type Raw = Omit<Place, "grade" | "gradeName" | "family" | "stands" | "due"> & { line?: Line; stands?: Stands };
  const raw: Raw[] = [
    ...(booked?.rows ?? []).map((r): Raw => ({ ...blank, key: `daycare:${r.childId}`, childId: r.childId, name: r.name, service: "daycare", days: daysOf(r.slots), times: timesOf(r.slots, r.week), fee: Number(r.fee), lateFee: Number(r.lateFee), notEnlisted: r.notEnlisted, line: D.get(r.bookingId) })),
    ...clubs.map((r): Raw => ({ ...blank, key: `club:${r.id}`, childId: r.childId, name: r.name, service: "clubs", of: r.club, days: r.days, times: r.times, until: r.until, fee: Number(r.fee), line: C.get(r.id) })),
    ...bus.map((r): Raw => ({ ...blank, key: `bus:${r.placeId}`, childId: r.childId, name: r.name, service: "transport", of: r.route, pickup: r.stop, until: r.until, fee: prices.find((p) => p.id === r.routeId)?.fee ?? null, line: B.get(r.placeId) })),
    ...waiting.flatMap((w): Raw[] => [
      ...(w.slots.length ? [{ ...blank, key: `daycare:${w.childId}`, childId: w.childId, name: w.name, service: "daycare" as const, days: daysOf(w.slots), times: timesOf(w.slots), stands: "new" as const }] : []),
      ...w.clubs.map((c) => ({ ...blank, key: `club:${w.childId}:${c.id}`, childId: w.childId, name: w.name, service: "clubs" as const, of: c.name, stands: "new" as const })),
    ]),
    ...(booked?.notRebooked ?? []).filter((n) => !waits.has(n.id)).map((n): Raw => ({ ...blank, key: `daycare:${n.id}`, childId: n.id, name: n.name, service: "daycare", stands: "gone" })),
  ];
  if (!raw.length) return { places: [], down };
  const kids = new Map((await sql<{ id: string; family: string; grade: string | null; gradeName: string | null }[]>`
    select fc.child_id::text as id, fc.family_id::text as family, g.code as grade, g.name as "gradeName" from family_child fc
    left join lateral (select g.code, g.name from academic_year y join year_programme yp on yp.child_id = fc.child_id and yp.academic_year_id = y.id
                       join grade g on g.tenant_id = fc.tenant_id and g.code = yp.grade_code
                       where y.tenant_id = fc.tenant_id and ${first}::date between y.starts_on and y.ends_on order by y.starts_on desc limit 1) g on true
    where fc.tenant_id = ${school()} and fc.child_id in ${sql([...new Set(raw.map((r) => r.childId))])}`).map((k) => [k.id, k]));
  const places = raw.flatMap(({ line, ...r }): Place[] => {
    const kid = kids.get(r.childId);
    if (!kid) return [];
    const check = () => claims.some((c) => c.familyId === kid.family && (!c.covers || c.covers === coversOf(r.service)));
    const stands: Stands = r.stands ?? (!line ? "open" : line.left <= 0 ? "paid" : check() ? "check" : line.due <= today ? "late" : "due");
    return [{ ...r, family: kid.family, grade: kid.grade, gradeName: kid.gradeName, fee: line?.amount ?? r.fee, stands, due: line?.due ?? null }];
  });
  return { places: places.sort((a, b) => ORDER.indexOf(a.stands) - ORDER.indexOf(b.stands) || a.name.localeCompare(b.name) || a.service.localeCompare(b.service)), down };
}
