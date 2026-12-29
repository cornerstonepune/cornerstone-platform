import { Refused } from "@/components/not-yours";

/** What a person reads for a Money or Stock screen they may not use: that it is not theirs, who it is for, and nothing of it (the site's not-yours page, in the screen's words). */
export function NotForYou({ title, who, back }: { title: string; who: string; back: { href: string; label: string } }) {
  return (
    <Refused title="Not for you" purpose={`${title} is for ${who}.`} back={back}>
      {title} is for {who}. Nothing was shown or changed.
    </Refused>
  );
}
