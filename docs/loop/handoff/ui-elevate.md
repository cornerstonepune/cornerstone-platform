# Handoff: impeccable + taste + Apple-design pass (ADR 0270), 20 Dec

Batch 1 (PR 1745, merged): kit CSS: bare icon on filled action buttons, quiet zeros (DataTable/StatTile `data-zero`), browser
surfaces on tokens, prefers-reduced-transparency and prefers-contrast.
Batch 2 (this PR): page by page on live. "Sep" not "Sept" in every short date; "—" for a register not taken; the ticket change log in
plain words; Approve lines only when a line waits; stranded back buttons gone on Upload papers and Notes; Read and sign as a sign button.
Tool: docs/ux/ui-audit.js (`__uiAudit(window)`: h1, eyebrow, primaries, mixed actions, tiny text, caps, dashed boxes, empties,
icon-only controls, sideways scroll, paise, date styles, jargon). Run it in Nimish's signed-in Chrome, one page at a time, 3 s apart.
Findings and what was left: /mnt/project-files/ui-elevate/findings.md. Shots: /mnt/project-files/ui-elevate/{before,after}/.
Left (tests pin words, needs DS-kit re-approval, or another thread): see findings.md "Left".

## Batch 3 (20 Dec, after PRs 1745 + 1746 went live)
- Setup › Tickets "Changed lately": inner fields (ord, code, ids) hidden, an added row says only its name and level, a long example says "changed".
- Setup › Tickets types table: column widths cut 176 px so it fits its 1302 px card (the one break on every staging layout sweep since 19 Dec, issue 1738). Measured by applying the same widths on live: table 1332 = card.
- Unverified: the staging sweep after merge (closes issue 1738 when green).
