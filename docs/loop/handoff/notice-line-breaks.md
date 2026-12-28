# Notices counts a line break once

- 28 Dec 2026: Nimish's daycare email showed 980 of 1,000 on the counter and Save refused it. A form sends each line break as two characters, so 981 became 1,005.
- Both saves (`messages/actions.ts` saveDraft, `notices/actions.ts` publishNotice) now count and keep one character a line break, as the template editor already did.
- Check: `u300-own-link-in-notices.spec.ts` test 2 (failed before the change, passes after).
- Screen: SO-notices; nothing on it looks different. Unverified: a save on live, which needs a founder's sign-in.
