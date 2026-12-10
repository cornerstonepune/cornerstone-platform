import { redirect } from "next/navigation";

// The blocks gallery is retired (ADR 0213): the one kit replaces it, and its reference is design/wireframes/DS-kit.html. An old link lands on Setup.
export default function BlocksRetired(): never {
  redirect("/setup");
}
