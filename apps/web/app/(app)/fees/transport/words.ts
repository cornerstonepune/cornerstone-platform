const NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** "2027-01" → "January 2027". */
export const monthWords = (m: string) => (/^\d{4}-\d{2}$/.test(m) ? `${NAMES[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}` : m);

// What a refused or done transport or charge action says (ADR 0272), by the database's hint or the action's own code.
export const REFUSED: Record<string, string> = {
  child: "That child is not an active child of a family here.",
  route_name: "There is already a route with that name.",
  route_words: "A route needs a name (up to 80 letters).",
  transport_bad_month: "Choose a month.",
  transport_no_route: "That route is not running.",
  transport_no_plan: "No fee year covers that month yet.",
  transport_month_taken: "The child already had transport that month. Choose a later month.",
  transport_not_on: "The child has no transport to stop.",
  charge_amount: "The amount must be a number above 0.",
  charge_due: "Choose the due date.",
  charge_year: "That fee year was not found.",
  charge_type: "Choose what the charge is.",
  charge_note: "Say why: a late fee or a benefit always has a reason.",
  charge_label: "Say what it is for: the parent reads those words.",
  charge_once: "That fee is already charged for this child this year.",
  charge_computed: "This year's fee comes from the fee rules. Change it with Set agreed fee.",
  place_note: "Say why the child is placed in this year.",
  place_year: "That school year was not found.",
  place_computed: "A child joins that year through the admission handover.",
  place_date: "The joining date must fall inside the year.",
  place_already: "The child is already placed in that year.",
  place_grade: "Choose a grade.",
  place_campus: "Choose a campus.",
  charge_other: "That could not be saved.",
};
export const SAID: Record<string, string> = {
  route_added: "Route added.",
  route_saved: "Route saved.",
  on_route: "Transport saved. The first month is charged.",
  stopped: "Transport stopped. Charges from that month on are reversed.",
  charge_added: "Charge added.",
  placed: "Placed in the year. Add the year's fee lines with Add a charge.",
};
