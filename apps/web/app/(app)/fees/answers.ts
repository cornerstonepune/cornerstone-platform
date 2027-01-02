import { rs } from "./data";
import { PAY_REFUSED } from "./pay-form";
import { REFUSED as CHARGE_REFUSED, SAID as CHARGE_SAID } from "./transport/words";

// What a fee action answered, in words.
const UNCHANGED: Record<string, string> = {
  agreesum: "The instalments do not add up to the agreed fee",
  agreedate: "A new instalment must fall due after today",
  agreerefund: "The family has already paid more than that agreed fee (a refund is decided on its own)",
  agreeinfull: "This family paid the year in full: correct its fee by hand",
  agreenotcharged: "This child's year is not charged yet",
  agreeyear: "An agreed fee is set only on a year the school works out (2027-28 on)",
  agree: "The agreed fee was not saved",
  note: "Say why", done: "That was already done", newamount: "The new amount must be a number above 0", gone: "That line was not found", payment: "The fixed payment needs an amount above 0, a date, a mode, and a reference or number",
  fixtwin: "That reference is already on another family's payment. If one transfer paid both families, reverse this payment and record it again, saying so" };
const SAID: Record<string, string> = { agreed: "Agreed fee saved.", corrected: "Corrected.", checked: "Checked.", reversed: "Reversed.", cleared: "Cheque cleared." };

/** Why nothing was saved. */
export const refusedWords = (code: string): string =>
  UNCHANGED[code] ? `${UNCHANGED[code]}: nothing was changed.`
  : PAY_REFUSED[code] ? `${PAY_REFUSED[code]} Nothing was recorded.`
  : CHARGE_REFUSED[code] ? `${CHARGE_REFUSED[code]} Nothing was changed.`
  : `${PAY_REFUSED.other} Nothing was recorded.`;
/** What was done. `amount`: of the cheque that bounced. */
export const saidWords = (code: string, amount = ""): string | undefined =>
  code === "bounced" ? `Cheque bounced${Number(amount) > 0 ? `: ${rs(amount)} is back on the balance` : ""}.` : SAID[code] ?? CHARGE_SAID[code];

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const HOMES = new RegExp(`^/(setup/care|setup/families/${UUID})\\?[\\w=&%.~+:-]*$`, "i");
/** An address a fee form may come back to: a family's own page, or the daycare and bus prices. */
export const feeHome = (from: string): string | null => (HOMES.test(from) ? from : null);
