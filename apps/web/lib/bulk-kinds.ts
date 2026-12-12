// The bulk uploads (ADR 0220, SO-bulk-upload): each upload's columns, the words that explain them, and the two made-up rows its template holds.
// Pure, so a page, its template and its server actions read one list. The engine keeps every rule of a row (packages/engine/engine/core/bulk_*.py);
// these columns are the engine's, in its order, and the ones that must be filled come first. The repository is public: no row here is a real one.

export type BulkKind = "stock" | "catalogue" | "expenses";

export type Help = { column: string; needed: boolean; words: string };

export type BulkSpec = {
  kind: BulkKind;
  title: string;
  purpose: string;
  back: { href: string; label: string };
  stage: string;
  file: string;
  /** what one saved row is, one and many: "item counted", "items counted" */
  done: [string, string];
  help: Help[];
  sample: Record<string, string>[];
};

export const SPECS: Record<BulkKind, BulkSpec> = {
  stock: {
    kind: "stock",
    title: "Upload a stock count",
    purpose: "Count many items at once from a spreadsheet: every row is checked before anything is saved.",
    back: { href: "/stock/count", label: "Count" },
    stage: "Stock",
    file: "Stock count file (.csv)",
    done: ["item counted", "items counted"],
    help: [
      { column: "item", needed: true, words: "The item's code (MAT-0012) or its name in the catalogue" },
      { column: "quantity", needed: true, words: "What is on the shelf: 0 or more" },
      { column: "campus", needed: false, words: "Which store, when you keep more than one" },
      { column: "minimum", needed: false, words: "The least the store should hold; 0 for none" },
      { column: "reason", needed: false, words: "Why the count differs from the books, when it differs by more than a little" },
    ],
    sample: [
      { item: "Glue stick", quantity: "40", campus: "", minimum: "10", reason: "" },
      { item: "Chart paper", quantity: "25", campus: "", minimum: "", reason: "" },
    ],
  },
  catalogue: {
    kind: "catalogue",
    title: "Upload catalogue items",
    purpose: "Add many items to the catalogue, or fill in where they are kept and what they cost: every row is checked before anything is saved.",
    back: { href: "/setup/catalogue", label: "Catalogue" },
    stage: "Setup",
    file: "Catalogue file (.csv)",
    done: ["item saved", "items saved"],
    help: [
      { column: "name", needed: true, words: "The item's name; a name already in the catalogue is that item" },
      { column: "unit", needed: true, words: "How it is counted: piece, box, packet, sheet, bottle" },
      { column: "code", needed: false, words: "The item's code (MAT-0012), to name an item exactly" },
      { column: "category", needed: false, words: "One of the school's categories; a new item needs one unless its name says it" },
      { column: "kept_in", needed: false, words: "class or school: kept in each class, or in the school's store" },
      { column: "price", needed: false, words: "Rupees for one unit: 45, ₹45 or 1,200" },
    ],
    sample: [
      { name: "Glue stick", unit: "piece", code: "", category: "Stationery & art supplies", kept_in: "class", price: "25" },
      { name: "Chart paper", unit: "sheet", code: "", category: "Stationery & art supplies", kept_in: "school", price: "12" },
    ],
  },
  expenses: {
    kind: "expenses",
    title: "Upload claims",
    purpose: "File many claims at once from a spreadsheet: the category is suggested from your note, and every row is checked before anything is filed.",
    back: { href: "/money", label: "Claims" },
    stage: "Money",
    file: "Claims file (.csv)",
    done: ["claim filed", "claims filed"],
    help: [
      { column: "date", needed: true, words: "The day you paid: 03-12-2026, 3/12/26 or 3 Dec 2026" },
      { column: "amount", needed: true, words: "Rupees paid: 450, ₹450 or 1,200.50" },
      { column: "vendor", needed: true, words: "Who was paid: the shop or the person" },
      { column: "note", needed: true, words: "What it was for, in your words; the category is suggested from it" },
      { column: "category", needed: false, words: "One of the school's categories, when you want to say it yourself" },
      { column: "subcategory", needed: false, words: "One offered under that category" },
      { column: "campus", needed: false, words: "Which campus it was for, when you file for more than one" },
    ],
    sample: [
      { date: "01-12-2026", amount: "450", vendor: "Shree Stationers", note: "Chart paper and crayons for the art corner", category: "", subcategory: "", campus: "" },
      { date: "02-12-2026", amount: "1,200", vendor: "Ramesh (plumber)", note: "Plumber fixed the leaking tap in the washroom", category: "", subcategory: "", campus: "" },
    ],
  },
};

export const columnsOf = (s: BulkSpec) => s.help.map((h) => h.column);
export const requiredOf = (s: BulkSpec) => s.help.filter((h) => h.needed).map((h) => h.column);
