// The shape of a parent's lasting link (ADR 0298): /parent/<family name>-<16 characters>. The name is for people to read and is never
// looked up; the characters are the key. Kept apart from lib/page-link.ts so proxy.ts can read it without the database.

/** 32 characters with none that look alike (no l, o, 0, 1): sixteen of them hold 80 bits. */
export const KEY_CHARS = "abcdefghijkmnpqrstuvwxyz23456789";
export const KEY_LENGTH = 16;
const LAST = new RegExp(`^[^/]*-([${KEY_CHARS}]{${KEY_LENGTH}})$`);

/** The key a link's last part ends with, or null when it is not one. */
export const keyOf = (part: string): string | null => LAST.exec(part)?.[1] ?? null;

export const isPageLink = (path: string): boolean => path.startsWith("/parent/") && keyOf(path.slice("/parent/".length)) !== null;
