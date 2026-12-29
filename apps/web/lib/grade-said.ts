/** The grade a class's or a grade's own words start with ("Grade 2 Gurukul", "PG Neev"), read against the school's grade rows by code or
 *  name, the longest first, whole words only ("Grade 10" is not Grade 1); none when no grade starts it. */
export const gradeSaid = (words: string, grades: readonly { code: string; name: string }[]): string | undefined => {
  const text = words.trim().toLowerCase();
  const starts = (w: string) => text === w || text.startsWith(`${w} `);
  return grades
    .flatMap((g) => [g.code, g.name].map((w) => [w.toLowerCase(), g.code] as const))
    .sort((a, b) => b[0].length - a[0].length)
    .find(([w]) => starts(w))?.[1];
};

/** A class or a grade as every page names it: "G1 Gurukul" is "Grade 1 Gurukul", "N Neev" is "Nursery Neev". The stored name and the addresses keep the short form;
 *  a longer code ("G2-C") is left as it is. A child may have a grade and no class yet: a missing name is no words, never a page that fails
 *  (Reports went down for everyone over one such child, 30 Dec 2026). */
export const classSaid = (words: string | null | undefined): string => (words ?? "").replace(/(^|[,·:(] ?)G(\d{1,2})(?![\w.-])/g, "$1Grade $2").replace(/(^|[,·:(] ?)N(?= [A-Z]|$|, | · )/g, "$1Nursery");
