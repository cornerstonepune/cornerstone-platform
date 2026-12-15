# ADR 0235: the school's documents live in the console

Status: accepted (Nimish, 15 Dec 2026: "can we create a document repository within the tool; want to start by uploading the
2 admissions fees documents, will add a couple more"; then "not just founders; docs should be visible to everyone; esp
Lakshmi ma'am")
Goal: none — proved by packages/engine/tests/test_documents.py and apps/web/tests/u235-documents.spec.ts
Screens: SO-documents (waived SO drawing)

## Context
The school's fee structures, policies and forms sit in people's WhatsApp chats and laptops. The office answers parents
from them, so it needs the current version in one place, and the founders need to replace a file without losing the old.

## Decision
1. **Setup › Documents** (`/setup/documents`), a row in School setup's areas, open to every member of staff. No new menu
   line (the menu stays at 8 lines, ADR 0216); Setup is in every person's menu.
2. **One table, filtered by category tags with counts.** Columns: document (opens the current file in a new tab) with its
   description, category, academic year, file kind and size, version, updated, by, who opens it, Details.
3. **Versions, never overwritten.** `document_version` rows are never changed or deleted (a trigger refuses); a new file is
   version n+1 and the older ones stay in Details, each to open or save. Taking a document off the list hides it; its rows
   and files stay.
4. **Who opens a document: all staff by default.** A document may name roles (`see_roles`); then only people holding one of
   them today, and whoever keeps the documents, see it. A document someone may not open is not listed and its file is
   "not found".
5. **Who keeps them: new right `documents`** ("Keep the documents"), given to owner, founder, coordinator, head and office,
   switchable on Roles and access. The site's actions check it and each database door checks it again.
6. **Files live in the database** (bytea, at most 4 MB, the most the site's form takes): backed up with it, private by
   construction, no bucket keys to manage. The website reaches them only through seven doors
   (`documents_list`, `document_versions`, `document_file`, `document_add`, `document_replace`, `document_set`,
   `document_remove`); it writes neither table directly. Files are served by `/setup/documents/file?v=<version>` to a
   signed-in member of staff, `private, no-store`.

## Rejected
- Supabase Storage with signed URLs: needs the service key in Vercel and a second place to back up; a few small PDFs do not
  justify it. If the library grows past a few hundred MB, move `body` to storage behind the same doors.
- The engine box's disk (as claim screenshots): not backed up with the database, and a second server to reach for a page.
- Founders-only by default: Nimish wants the office (Lakshmi) and all staff to see them.
- A top menu line: the menu was cut to 8 lines on purpose.
