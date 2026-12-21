# 0276 · Staging and the pull request walk run on a masked copy of live

Date: 2026-12-21 · Status: accepted (Nimish, decision card of 21 Dec 2026: "Masked copy of live", over made-up data at live's scale)
Goal: none — proved by mask-live.yml's own check (no real name word left) and the walk running on its dump

## Why
The made-up school misses what only real rows show: long and odd names, real counts per class, old papers, real fee histories,
long notes (17 Dec assessments tables, 21 Dec Families). Nimish chose live's real shapes over a better made-up school.

## Decision
1. **mask-live.yml**, weekly (Sunday 02:00 IST) and by hand: one read-only dump of live onto a runner (as `rehearse update-live`),
   main's newer migrations applied, masked by deploy/staging/mask_live.py, checked, dumped, sent to the staging server
   (~/staging/masked), and staging reseeded from it.
2. **What is masked: everything, unless it is known safe** (deploy/staging/mask_live.py, after an independent privacy
   review of the first version found free text kept because a length check looked like a code list). Every schema but
   Postgres's own is read. People (`pii` and any name, email or phone column anywhere): names become invented syllable
   names of the same word lengths, in any script; emails `p<n>@example.test`; phones `55555xxxxx`; birthdays move within
   their month. The same value takes the same mask everywhere (a family's rows still match). Every other text, text[] and
   jsonb leaf is scrambled letter for letter (length, spaces, lines, UUIDs and dates kept) unless it is: the school's own
   content (curriculum, bank, lessons, samples, settings: CONTENT), a foreign key, a column held to a fixed list by a CHECK
   (`in (…)`, `any (array …)`, a pattern), or a short code column (≤ 40 distinct values like `present`, none a name word).
   Large numbers in jsonb are redrawn. Every bytea (scans, photos, voice notes, documents) becomes one grey pixel. Sign-in
   links, push devices, password hashes and the access log are emptied.
3. **The check that holds it, independent of the mask.** Every name word of live's people (4–5 letters as a whole word,
   6+ anywhere, any case), every email and every phone's last 10 digits is searched for in every column of every type
   outside the school's content. One hit and the run fails before anything is dumped, printing only table and column; any
   error prints only its type and SQLSTATE. Before the mask, every step runs psql terse through `rowless`, which drops the
   lines where Postgres quotes a row.
4. **Where the copy goes.** Only the staging server (owner-only folder) and, per pull request, that walk's runner (fetched over
   ssh). Never an artifact, never git. The unmasked copy lives only on the mask runner and dies with it.
5. **Sign-ins.** deploy/staging/walk_logins.py: walk.founder (coordinator + owner) and walk.coordinator are added; the educator
   walks as the biggest class's own class teacher, whose email becomes walk.educator@example.test. Nimish's
   demo.founder@example.test is put in the dump with a throwaway password: his real one never rides in the dump every PR
   runner fetches. staging.yml hashes STAGING_PASSWORD on its runner and sends only the hash; deploy.sh sets it after the
   restore. The walk sets a fresh password for its run.
6. **Fallback.** With no masked copy on the server (first week, or it failed), staging and the walk use the made-up school (ADR 0275).

## Costs and limits
- One full read of live a week, at night (the Micro database's disk budget: page-speed.md). If live is slow then, the run is.
- A scrambled note reads as nonsense; its length and lines are real, which is what the walk measures.
- The staging host key is trusted on first use (ssh-keyscan), as staging.yml already does; pinning it needs a secret.
- Scans are grey: the read and check screens show the page frames, not handwriting.
