"use client";
import { useRouter } from "next/navigation";
import { ActionAnchor } from "@/components/ui/action";

/** Opens the parent's WhatsApp chat with the message and a new sign-in link written in. A plain anchor, never a prefetched link:
 *  opening it makes the link. Coming back to the console redraws the list, so the family shows as told. */
export function TellButton({ href, parent, again = false, words }: { href: string; parent: string; again?: boolean; words?: string }) {
  const router = useRouter();
  return (
    <ActionAnchor kind="send" icon="whatsapp" small href={href} target="_blank" rel="noopener" aria-label={words ? `${words}: WhatsApp ${parent}` : undefined} onClick={() => window.addEventListener("focus", () => router.refresh(), { once: true })}>
      {words ?? (again ? `Send ${parent} again` : `WhatsApp ${parent}`)}
    </ActionAnchor>
  );
}
