type Props = { searchParams: Promise<Record<string, string | undefined>> };

// SO-parent-request, /parent/send (drawing design/wireframes/SO-parent-request.html; ADR 0145, ADR 0147 items 3, 5, 12):
// one form, three kinds, opened from the parent's page or a WhatsApp link. A signed-in parent only (`requireParent`).
export default async function ParentSendPage({ searchParams }: Props) {
  await searchParams;
  throw new Error("not implemented");
}
