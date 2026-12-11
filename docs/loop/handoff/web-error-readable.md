# Handoff: web-error-readable (11 Dec 2026)

- What: ADR 0218. `web_error` gains `name`, `code`, `frame` (migration 20270407090000); `lib/web-errors.ts` `describeError` fills them; `instrumentation.ts` passes the error.
- Why: live errors were a bare digest; Vercel keeps logs 1 h, so causes were lost (257 errors on 10 Dec).
- Privacy: the message is never stored (test asserts a name in the message does not reach the row).
- Proof: p2-website-errors.spec.ts (@core) on CI.
- Nimish OK'd the live migration (decision card, 11 Dec 05:02 UTC). Merge after live recovers from its IO starvation (coordinator, 05:00 UTC).
- Renumbered from 0217/20270406090000: PR 1551 (retire duplicate columns) holds those.
