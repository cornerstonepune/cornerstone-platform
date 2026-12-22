/** Where a skill set (a row of Curriculum or of Skills to approve: its code is the skill set's, not a registry skill's) is read: its own
 *  page under Setup. Never `/setup/skills/<code>`: that screen is keyed by a registry skill's code. */
export const skillSetHref = (code: string): string => `/setup/skill-sets/${encodeURIComponent(code)}`;

/** The skill set an assessment is on, from the last part of its key (`setKeyExpr`, lib/papers-cte.ts): its page, or null where the key
 *  names a worksheet by its id or a paper made from chosen areas, which are no one skill set's. */
export const assessmentSkillHref = (set: string | null | undefined): string | null =>
  !set || set.startsWith("areas:") || /^[0-9a-f]{8}-[0-9a-f]{4}-/.test(set) ? null : skillSetHref(set);
