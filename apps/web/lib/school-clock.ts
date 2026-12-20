import { cache } from "react";
import { unstable_cache } from "next/cache";
import { sql } from "./db";
import { isoWeek } from "./week";

// The school's clock (config `school.time_zone`), as the engine reads it: never the server's zone, never a name written
// in the code (CP-24, audit F5). Once per request, for every page that asks.
// kept 5 minutes across requests (19 Dec 2026: every page asked the database for this one seeded row; on live each statement is a
// round trip and a pooled connection, and the database is short of memory)
const zoneKept = unstable_cache(
  async (): Promise<string | null> => (await sql<{ z: string | null }[]>`select value #>> '{}' as z from config where key = 'school.time_zone'`)[0]?.z ?? null,
  ["school-zone"],
  { revalidate: 300 },
);
export const schoolZone = cache(async (): Promise<string> => {
  const z = await zoneKept();
  if (!z) throw new Error("the school.time_zone setting is missing: run the migrations and `engine load`");
  return z;
});

/** The day a moment falls on in a zone ("2026-10-22"), pure so a test can try 01:00 on a Monday. */
export const dayIn = (zone: string, at: Date) => at.toLocaleDateString("en-CA", { timeZone: zone });

/** Today on the school's clock, as a date input reads it ("2026-10-22"). */
export const schoolToday = async () => dayIn(await schoolZone(), new Date());

/** This ISO week by the school's clock ("2026-W43"), as the engine names the week a paper is made for. */
export const schoolWeek = async () => isoWeek(await schoolToday());

/** The time now on the school's clock, "HH:MM": a page drawn at 03:54 in Pune is about that Pune day. */
export const nowAtSchool = async () => new Date().toLocaleTimeString("en-GB", { timeZone: await schoolZone(), hour: "2-digit", minute: "2-digit", hour12: false });
