type Props = { searchParams: Promise<Record<string, string | undefined>> };

// SO-parent-home, /parent (drawing design/wireframes/SO-parent-home.html; ADR 0145, ADR 0147): the signed-in parent's own
// family only: the takeaway, Fees, Your children, Tell the school, What you sent. Phone first; no staff menu (BareFrame).
export default async function ParentHomePage({ searchParams }: Props) {
  await searchParams;
  throw new Error("not implemented");
}
