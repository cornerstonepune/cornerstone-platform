"use server";

import { redirect } from "next/navigation";
import { endParentSession } from "@/lib/parent-session";

/** Ends the parent's session (`endParentSession`) and redirects to `/login/parent`. */
export async function signOutParent(): Promise<void> {
  await endParentSession();
  redirect("/login/parent");
}
