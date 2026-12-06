/**
 * The family record's rows for the School-OS screens' browser tests (SO-families, SO-family; ADR 0143): one made-up family
 * of two children (a sister at K1 Neev with daycare, a brother in Grade 2), two parents, this year's programme from the file
 * and next year's from the rule, and one child the rule could not place. Every name carries the test's tag, so a spec finds
 * its own rows whatever else the database holds. `forgetFamily` takes them away again (the children are only made inactive).
 */
import type postgres from "postgres";

type Sql = postgres.Sql;

export type FamilyRows = { family: string; riya: string; arjun: string; exception: string; tag: string; nextLabel: string; phone: string };

const one = async (q: Promise<{ id: string }[]>) => (await q)[0].id;

export async function aFamily(sql: Sql, tag: string): Promise<FamilyRows> {
  const [{ t }] = await sql<{ t: string }[]>`select id as t from tenant limit 1`;
  const [now] = await sql<{ id: string; ends_on: string }[]>`
    select id, ends_on::text from academic_year
    where tenant_id = ${t} and (select internal.school_day(${t}, now())) between starts_on and ends_on order by starts_on desc limit 1`;
  // next year: the year after this one, made when the database has none yet (as `engine family import` makes it)
  await sql`
    insert into academic_year (tenant_id, label, starts_on, ends_on)
    select ${t}, to_char(ends_on + 1, 'YYYY') || '-' || to_char(ends_on + 366, 'YY'), ends_on + 1, (ends_on + 1 + interval '1 year' - interval '1 day')::date
    from academic_year where id = ${now.id}
    on conflict (tenant_id, label) do nothing`;
  const [next] = await sql<{ id: string; label: string }[]>`
    select id, label from academic_year where tenant_id = ${t} and starts_on > ${now.ends_on}::date order by starts_on limit 1`;
  const campus = async (name: string) => one(sql`select id from campus where tenant_id = ${t} and name = ${name}`);
  const [neev, gurukul] = [await campus("Neev"), await campus("Gurukul")];
  const family = await one(sql`insert into family (tenant_id) values (${t}) returning id`);
  // a number is one parent's in a school: each spec's mother has her own, always "90……01", so its masked form is known
  const phone = `90${String(Math.floor(Math.random() * 1e6)).padStart(6, "0")}01`;
  for (const [first, relation, number] of [[`Priya${tag}`, "Mother", phone], [`Nikhil${tag}`, "Father", null]] as const) {
    const parent = await one(sql`insert into parent (tenant_id, family_id, relation) values (${t}, ${family}, ${relation}) returning id`);
    await sql`insert into pii.parent (tenant_id, parent_id, first_name, last_name, phone) values (${t}, ${parent}, ${first}, 'Testfamily', ${number})`;
  }
  const child = async (first: string, grade: string, at: string, daycare: boolean, nextGrade: string, nextAt: string) => {
    const id = await one(sql`insert into child (tenant_id, band) values (${t}, ${grade}) returning id`);
    await sql`insert into pii.child (tenant_id, child_id, first_name, last_name) values (${t}, ${id}, ${first}, 'Testfamily')`;
    await sql`insert into family_child (child_id, tenant_id, family_id) values (${id}, ${t}, ${family})`;
    await sql`
      insert into year_programme (tenant_id, child_id, academic_year_id, grade_code, campus_id, daycare, intake, set_by, recorded_by)
      values (${t}, ${id}, ${now.id}, ${grade}, ${at}, ${daycare}, 'continuing', 'file', 'a browser test'),
             (${t}, ${id}, ${next.id}, ${nextGrade}, ${nextAt}, ${daycare}, 'continuing', 'rule', 'a browser test')`;
    return id;
  };
  const riya = await child(`Riya${tag}`, "K1", neev, true, "K2", gurukul);
  const arjun = await child(`Arjun${tag}`, "G2", gurukul, false, "G3", gurukul);
  const exception = await one(sql`
    insert into pii.family_exception (tenant_id, family_id, source_row, first_name, last_name, programme_text, reason)
    values (${t}, ${family}, 14, ${`Aarav${tag}`}, 'Testfamily', 'Daycare', 'daycare_only') returning id`);
  return { family, riya, arjun, exception, tag, nextLabel: next.label, phone };
}

export async function forgetFamily(sql: Sql, f: FamilyRows): Promise<void> {
  const kids = [f.riya, f.arjun];
  await sql`delete from pii.family_exception where family_id = ${f.family} or child_id in ${sql(kids)}`;
  await sql`delete from year_programme where child_id in ${sql(kids)}`;
  await sql`delete from family_child where family_id = ${f.family}`;
  // a child is never deleted (its evidence is append-only): the made-up children leave the school instead
  await sql`update child set active = false where id in ${sql(kids)}`;
  await sql`delete from parent where family_id = ${f.family}`;
  await sql`delete from family where id = ${f.family}`;
}
