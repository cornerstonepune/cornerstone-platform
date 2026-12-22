import Link from "@/components/link";
import { askOpen } from "@/lib/rights";
import { AskBox } from "../work/ask/ask-box";

/** The assistant's box on My day, above the On me list (ADR 0264): shown only while the pilot switch `work.ask` opens it to the person. */
export async function AskOnMe() {
  if (!(await askOpen())) return null;
  return (
    <>
      <AskBox quiet />
      <p className="b-caption"><Link href="/work/ask">Your earlier questions</Link></p>
    </>
  );
}
