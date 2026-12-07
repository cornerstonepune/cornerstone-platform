type Props = { searchParams: Promise<Record<string, string | undefined>> };

// The parent's way in (ADR 0147 item 2): no form. A parent opens their page from a link the school's WhatsApp sends.
// `?gone=1`: the link they opened is used, unknown or out of time.
export default async function ParentSignIn({ searchParams }: Props) {
  await searchParams;
  throw new Error("not implemented");
}
