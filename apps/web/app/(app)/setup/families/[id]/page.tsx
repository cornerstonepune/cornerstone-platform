import { Screen } from "@/components/app-frame";
import { EntityLink } from "@/components/entity-link";
import { Crumbs } from "@/components/crumbs";
import { NotYours } from "@/components/not-yours";
import { requireStaff } from "@/lib/auth";
import { namesMayShow } from "@/lib/queries-coordinator";
import { NextFamily } from "../next-family";
import { FamilyView, readFamily } from "./family-view";
import { familyNo } from "@/lib/numbers";
import { needRight, requireRight } from "@/lib/rights";
import { Notice } from "@/components/parts";
import { refusedWords, saidWords } from "../../../fees/answers";
import { REFUSED as CARE_REFUSED, SAID as CARE_SAID } from "../../../fees/care/data";
import { recorded, rs } from "../../../fees/data";
import { PAY_REFUSED } from "../../../fees/pay-form";
import { Saved } from "../../../fees/saved";
import { ReceiptWindow } from "../../../fees/windows";
import { familyAt } from "../../../fees/family-fees";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

// One family's full page (ADRs 0308, 0334): what is open now, its fees, what happened, its parents and children. Every form on it answers here. Office only.
const ANSWERED: Record<string, string> = { sent: "Answered. The parent reads it in their app, and the ticket is closed.", done: "That ticket was already answered: nothing was sent." };
export default async function FamilyPage({ params, searchParams }: Props) {
  const me = await requireStaff();
  if (!(await namesMayShow())) return <NotYours what="Families" />;
  // the staff reach refuses first, in its own words (its tests name them); then the line's right (ADR 0198)
  await needRight("families");
  const { id } = await params;
  const q = await searchParams;
  const one = (k: string) => (typeof q[k] === "string" ? (q[k] as string) : undefined);
  // a payment recorded on this page answers here, its receipt ready to send
  const [got, fees, receipts] = await Promise.all([readFamily(id, me.email), requireRight("fees"), requireRight("receipts")]);
  if (!got) return <NotYours what="Families" />;
  const paid = one("done");
  const refused = fees ? one("refused") : undefined;
  const done = fees && paid && UUID.test(paid) ? await recorded(paid) : null;
  const raised = one("raised");
  const receipt = one("receipt")?.slice(0, 40);
  // what a daycare form or a ticket's answer did, said on the page it was pressed on
  const [care, careNo, answer] = [one("care_said"), one("care_refused"), one("answer")];
  // the daycare list sends the office here for one child's place in a month (ADR 0338)
  const [placeOf, placeIn] = [one("care") ?? "", one("month") ?? ""];
  const place = UUID.test(placeOf) && /^\d{4}-(0[1-9]|1[0-2])$/.test(placeIn) ? { child: placeOf, month: placeIn } : undefined;
  const careSaid = care === "late" ? `Late fee ${rs(Number(one("care_charged")) || 0)} charged.` : care && care !== "accepted" ? CARE_SAID[care] : undefined;
  return (
    <Screen
      stage=""
      title={got.family.heading}
      heading={<EntityLink kind="family" id={id}>{got.family.heading}</EntityLink>}
      trail={<Crumbs parts={[{ label: "Families", href: "/setup/families" }]} here={<><EntityLink kind="family" id={id} inside>{got.family.heading}</EntityLink> <span className="num">{familyNo(got.family.no)}</span></>} />}
      purpose="One family: what waits, their fees, what happened, and their details."
      action={<NextFamily id={id} />}
    >
      {done && done.family === id ? <Saved done={done} /> : null}
      {fees && paid && saidWords(paid) ? <Notice tone="neem">{saidWords(paid, one("amount"))}</Notice> : null}
      {refused && !PAY_REFUSED[refused] ? <Notice tone="terracotta" alert>{refusedWords(refused)}</Notice> : null}
      {careSaid ? <Notice tone="neem">{careSaid}</Notice> : null}
      {careNo && careNo !== "twin" ? <Notice tone="terracotta" alert>{CARE_REFUSED[careNo] ?? CARE_REFUSED.other}</Notice> : null}
      {answer && ANSWERED[answer] ? <Notice tone="neem">{ANSWERED[answer]}</Notice> : null}
      {answer === "empty" ? <Notice tone="terracotta" alert>Write an answer first. Nothing was sent.</Notice> : null}
      {raised && UUID.test(raised) ? <Notice tone="neem">Ticket raised. It is under Open now, and whoever answers it sees it now.</Notice> : null}
      {receipts && receipt ? <ReceiptWindow no={receipt} family={id} actor={me.email} email={one("preview") === "email"} said={one("said")?.slice(0, 300)} closeHref={one("year") ? familyAt(id, one("year")) : `/setup/families/${id}`} /> : null}
      <FamilyView id={id} family={got.family} next={got.next} me={me.email} year={one("year")} refused={refused} twin={careNo === "twin" ? one("care_claim") : undefined} raised={raised} place={place} said={[care, careNo, paid, refused].filter(Boolean).join()} invoice={fees && /^\d{4}-\d{2}-\d{2}$/.test(one("invoice") ?? "") ? one("invoice") : undefined} />
    </Screen>
  );
}
