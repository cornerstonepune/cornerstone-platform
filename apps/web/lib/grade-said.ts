/** The grade a class's name starts with ("Grade 2 Gurukul", "G2 Gurukul", "Nursery Neev", "K1 A") as its code, or none. */
export const gradeSaid = (name: string): string | undefined => {
  const m = /^(?:Grade\s+(\d+)|G(\d+)|(K[12])|(PG|Playgroup)|(N|Nursery))\b/i.exec(name.trim());
  if (!m) return undefined;
  return m[1] || m[2] ? `G${m[1] ?? m[2]}` : m[3] ? m[3].toUpperCase() : m[4] ? "PG" : "N";
};
