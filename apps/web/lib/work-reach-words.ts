// The count on the Work line and the app icon (ADR 0262). No database here: the frame's client parts read it (lib/work-reach.ts `workBadge` fills it on the server).
export type Badge = { chats: number; mentions: number; tasks: number; total: number };
export const NO_BADGE: Badge = { chats: 0, mentions: 0, tasks: 0, total: 0 };
