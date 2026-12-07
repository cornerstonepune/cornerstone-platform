import { Screen } from "@/components/app-frame";
import { requireStaff } from "@/lib/auth";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

// SO-care, the office's desk (/fees/care, frames 8–9; ticket #1137): payments to check, the month's bookings, rates and
// the booking window. Office only: the 'everything' group, as the fee desk.
// SKELETON (seed of #1137): only the staff check is here; the builder adds the office check (`namesMayShow`, else
// <NotYours what="Daycare and clubs" />) and the rest from docs/loop/handoff/1137.md.
export default async function CarePage({ searchParams }: Props) {
  await requireStaff();
  await searchParams;
  return <Screen stage="Fees" title="Daycare and clubs" purpose="Payments to check, the month's bookings, and the rates.">{null}</Screen>;
}
