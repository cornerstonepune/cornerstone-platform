"use server";

// Setup › Documents' changes (ADR 0235): add a document with its file, put in a new file (the old one stays as an earlier version), change
// its words or who may open it, take it off the list. Each checks here, first, that the person keeps the documents (right `documents`);
// the database checks it again in each door, so hiding the button is never the only check.
import { revalidatePath } from "next/cache";
import { requireStaff } from "@/lib/auth";
import { sql } from "@/lib/db";
import { mustHold } from "@/lib/rights";

export type Said = { ok: boolean; said: string };

/** The most one file may be: the site's form takes 4 MB in all (next.config.ts), and the database refuses more. */
const MOST = 4 * 1024 * 1024 - 64 * 1024;
const TYPES: Record<string, string> = {
  ".pdf": "application/pdf",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".txt": "text/plain",
  ".csv": "text/csv",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".doc": "application/msword",
  ".xls": "application/vnd.ms-excel",
};
const UUID = /^[0-9a-f-]{36}$/;
const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const words = (e: unknown) => {
  const m = e instanceof Error ? e.message.replace(/^[a-z_]+:\s*/, "") : "";
  return m ? m.charAt(0).toUpperCase() + m.slice(1) + "." : "That could not be saved.";
};

/** The file sent, read and checked: its name, its type by its ending, its bytes; or why it cannot be kept. */
async function fileOf(f: FormData): Promise<{ name: string; mime: string; body: Buffer } | { error: string }> {
  const file = f.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a file." };
  if (file.size > MOST) return { error: "That file is over 4 MB. Save a smaller copy (a PDF printed again is often much smaller)." };
  const ending = (/\.[a-z0-9]+$/i.exec(file.name)?.[0] ?? "").toLowerCase();
  const mime = TYPES[ending];
  if (!mime) return { error: "Choose a PDF, a picture, or a Word, Excel or PowerPoint file." };
  return { name: file.name.slice(-200), mime, body: Buffer.from(await file.arrayBuffer()) };
}
/** The words of a document from the form, as the doors take them. */
const about = (f: FormData) => ({
  title: text(f, "title"),
  category: text(f, "category"),
  year: text(f, "year") || null,
  description: text(f, "description") || null,
  roles: f.getAll("roles").map(String).filter(Boolean),
});

export async function addDocument(f: FormData): Promise<Said> {
  await requireStaff();
  await mustHold("documents");
  const file = await fileOf(f);
  if ("error" in file) return { ok: false, said: file.error };
  const a = about(f);
  try {
    await sql`select public.document_add(${a.title}, ${a.category}, ${a.year}, ${a.description}, ${a.roles}::text[], ${file.name}, ${file.mime}, ${file.body})`;
  } catch (e) {
    return { ok: false, said: words(e) };
  }
  revalidatePath("/setup/documents");
  return { ok: true, said: `"${a.title}" is in the documents.` };
}

export async function replaceFile(f: FormData): Promise<Said> {
  await requireStaff();
  await mustHold("documents");
  const doc = text(f, "document");
  if (!UUID.test(doc)) return { ok: false, said: "That document was not found." };
  const file = await fileOf(f);
  if ("error" in file) return { ok: false, said: file.error };
  try {
    const [r] = await sql<{ n: number }[]>`select public.document_replace(${doc}::uuid, ${file.name}, ${file.mime}, ${file.body}) as n`;
    revalidatePath("/setup/documents");
    return { ok: true, said: `New file kept as version ${r.n}. The earlier ones stay below.` };
  } catch (e) {
    return { ok: false, said: words(e) };
  }
}

export async function saveDocument(f: FormData): Promise<Said> {
  await requireStaff();
  await mustHold("documents");
  const doc = text(f, "document");
  if (!UUID.test(doc)) return { ok: false, said: "That document was not found." };
  const a = about(f);
  try {
    await sql`select public.document_set(${doc}::uuid, ${a.title}, ${a.category}, ${a.year}, ${a.description}, ${a.roles}::text[])`;
  } catch (e) {
    return { ok: false, said: words(e) };
  }
  revalidatePath("/setup/documents");
  return { ok: true, said: "Saved." };
}

export async function removeDocument(f: FormData): Promise<Said> {
  await requireStaff();
  await mustHold("documents");
  const doc = text(f, "document");
  if (!UUID.test(doc)) return { ok: false, said: "That document was not found." };
  try {
    await sql`select public.document_remove(${doc}::uuid)`;
  } catch (e) {
    return { ok: false, said: words(e) };
  }
  revalidatePath("/setup/documents");
  return { ok: true, said: "Taken off the list." };
}
