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
