# 0184 — Any papers go in at once, and each page finds its assessment and child by its code

Date: 2026-12-08
Status: PROPOSED (Nimish asked for it on 8 Dec, 14:41 UTC, and gave his approval up front; drawn and built under the
SO-* waiver of `.loop.json`). No live database change: nothing new is stored but keys inside `flow_run.result`.
Supersedes: page charter B6's "the separate Upload papers page is deleted" (the Upload tab inside an assessment stays).
Goal: none — the sentence proposed for `scoreboard.json` goes in when Nimish agrees it: "An educator puts in the scans of several assessments in one
go, without opening any, and every page that carries a readable code is read as its child's paper."

## Context
Educators asked (Nimish, 8 Dec): "The educator can upload any file. The system should be reading the QR code or the
sequence alphanumeric code … and then automatically attaching it to the relevant assessment … an educator can tomorrow
just upload 3-4 assessments together."

The engine already does this. Every printed page carries its sheet's QR (`CS` + 6 hex) and the same code in words
under it. `sorting.sort_file` reads every page's QR, falls back to the printed words, and `copies.read` reads each
paper as its own child's, whatever assessment's Upload tab the file was put in through (ADR 0092). What is missing is
on the screens and at the edges:
1. The only door is an assessment's Upload tab, so educators believe a file belongs to the assessment they opened.
2. What a file came to is one row per file on the board's Reading view. Nobody can see which assessment and child each
   page went to.
3. A page with no readable code can only be given to a child whose own paper is in the same file. A blurred page of a
   child whose other pages came in another file cannot be placed at all.
4. A page that is not a paper page (a blank page, a back side, a cover) waits forever.
5. The same file sent twice under another name (WhatsApp renames photos and PDFs) starts a second reading.

## Decision
1. **One page, "Upload papers"** at `/children/assessments/upload`, a line of its own in the rail's Teaching group and
   a button on the Assessments page. It has three parts: a drop zone that takes any number of PDFs and photos, a list
   of the pages that need a person ("Needs you"), and where every page went, grouped by assessment. The Upload tab
   inside an assessment stays as it is: it is the same drop zone.
2. **A page is placed by its code only.** The order of trust is the QR, then the code printed in words, then a person.
   The engine still never guesses (goals/ux9a-no-guessed-pages.yaml).
3. **A person places a waiting page by a code.** `inbox.give` also takes `code`, the code a person reads on the page
   or the code of the copy they pick (assessment, then child). It is matched, after letters that are often misread
   are folded (`sorting._FOLD`), against every code the school printed. It is kept on the run as
   `{"page", "code", "by"}`, and the file is read again with that page carrying that code. So a page joins its child's
   paper even when the rest of the paper came in another file. Giving to a child whose paper is in the file, as
   before, stays.
4. **A person may set a page aside** ("Not a paper page"): `{"page", "skip": true, "by"}` on the run. The page stops
   waiting and is never read. Nothing is read again. Setting aside is final for that file: a page set aside by mistake is read by sending
   it again in a file of its own.
5. **The same file is read once.** `inbox.start` keeps the file's SHA-256 on the run (`result.sha256`). It refuses a
   file whose bytes match a run that was read or is being read, under any name: "this file was already read on
   <when> as <name>: nothing is read twice". "Read again" (`of_run`) is how a file is read afresh, as before. A child's
   paper that comes in two different files stays as today: the newer reading supersedes the older unless a person
   has worked on it (`copies._replaces`, rule 4).
6. **Each copy line says how its pages were placed**: `printed` (pages whose code came from the printed words),
   `typed` (pages a person gave a code), alongside the existing `given` and `no_code`. The page shows each copy as
   "QR", "printed code" or "by you".
7. **Who**: whoever may put papers in (`deciding("papers")`) sees the page. The Needs you list shows the waiting pages
   of the files they put in, and of files holding a paper of a child they see (`seesRun`). Where each page went shows
   only copies of children they see. A page placed on another class's child is counted ("1 page for another class")
   and never named.

## Failure cases, said plainly
- **QR blurred, folded or cut off**: the printed code is read instead (an OCR call). If that fails too, the page waits
  in Needs you, with its picture large enough to read the code. On the 24 Sep phone photos the QR alone read 13 of 16
  pages (sorting.py notes). Expect a few pages per class to need the fallback or a person.
- **No code on the page** (an extra sheet, a page printed before codes): it waits. Give it a code, or set it aside.
- **Two papers in one photo**: one code is read and both papers' answers are read against it. The upload hint says
  "one page per photo"; the engine does not detect it.
- **Library worksheet printed bare**: its code names the worksheet, not the child, as before ("say whose it is").
- **A code the school never printed** (another school's sheet, a typo): refused in words; the page keeps waiting.

## Consequences
- No migration, no table. `flow_run.result` gains `sha256`; `given` entries may carry `code` or `skip`; copy lines may
  carry `printed` and `typed`.
- `POST /read/run/{id}/page` takes `{page, by}` with exactly one of `child_id`, `code` or `skip`.
- Page charter B6 is amended: the Upload tab stays, and Upload papers is a page again for many files at once.
