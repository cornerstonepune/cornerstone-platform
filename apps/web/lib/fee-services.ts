// A family's money is four accounts (ADR 0296): school fees, transport, daycare and clubs; the database says which a charge is (`fee_service`).
// A payment, and so its receipt, is for one of three: daycare and clubs are paid together (ADR 0283). The words are here once, for the office and parents.
export const FEE_SERVICES = ["school", "transport", "daycare", "clubs"] as const;
export type FeeService = (typeof FEE_SERVICES)[number];
export const SERVICE_WORDS: Record<FeeService, string> = { school: "School fees", transport: "Transport", daycare: "Daycare", clubs: "Clubs" };

export const COVERS = ["school", "transport", "care"] as const;
export type Covers = (typeof COVERS)[number];
export const COVERS_WORDS: Record<Covers, string> = { school: "School fees", transport: "Transport", care: "Daycare and clubs" };
export const coversOf = (s: FeeService): Covers => (s === "daycare" || s === "clubs" ? "care" : s);

/** What a receipt or a statement line is for: "School fees", or "School fees and transport" for one from before payments were kept apart. */
export function forWords(services: readonly string[] | null | undefined): string {
  const all = [...COVERS, ...FEE_SERVICES].filter((s, i, xs) => xs.indexOf(s) === i && services?.includes(s)).map((s) => ({ ...SERVICE_WORDS, ...COVERS_WORDS })[s]);
  return all.map((w, i) => (i ? w.charAt(0).toLowerCase() + w.slice(1) : w)).join(", ").replace(/, ([^,]*)$/, " and $1");
}

/** A receipt's title. One from before (no `covers`) keeps the title it was issued with. */
export const receiptTitle = (covers: string | null | undefined): string => (covers && covers in COVERS_WORDS ? `${COVERS_WORDS[covers as Covers]} receipt`.replace("fees receipt", "fee receipt") : "Fee receipt").toUpperCase();

/** The payment form's "What it is for": "" shares it out over the oldest charges, a year's label is that year's school fees, the rest a `covers`.
 *  `now`: what a payment being put right says today; "all 2026-27" (a year, before payments were kept apart) is offered only to one that has it. */
export const forOptions = (years: readonly string[], now?: string | null): [string, string][] => [
  ["", "Oldest charge first, whatever it is"],
  ["school", COVERS_WORDS.school],
  ...years.map((y): [string, string] => [y, `${COVERS_WORDS.school} ${y}`]),
  ["transport", COVERS_WORDS.transport],
  ["care", COVERS_WORDS.care],
  ...(now?.startsWith("all ") ? [[now, `Everything in ${now.slice(4)}`] as [string, string]] : []),
];
export const forChoice = (value: string): { covers: Covers | null; year: string | null } =>
  value === "" ? { covers: null, year: null } : value.startsWith("all ") ? { covers: null, year: value.slice(4) } : (COVERS as readonly string[]).includes(value) ? { covers: value as Covers, year: null } : { covers: "school", year: value };
