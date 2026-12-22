// The two rules of a message template (ADR 0258), with no database: the page's live preview and the server use the same ones, as
// does engine/core/templates.py. {name} is the sender's value; a line holding only an empty placeholder is left out.
export type Template = {
  key: string;
  label: string;
  to: string;
  channel: "email" | "whatsapp" | "push";
  sent_from: string;
  subject: string | null;
  body: string;
  fills: Record<string, string>;
  needs: string[];
  sample: Record<string, string>;
  changed_by?: string;
  changed_at?: string;
};

const PLACE = /\{([a-z_]+)\}/g;

/** `text` with each known {name} replaced; a line that is only an empty placeholder is dropped. */
export function fill(text: string, values: Record<string, string>): string {
  return text
    .split("\n")
    .filter((line) => {
      const alone = /^\{([a-z_]+)\}$/.exec(line.trim());
      return !(alone && alone[1] in values && values[alone[1]] === "");
    })
    .map((line) => line.replace(PLACE, (m, k: string) => (k in values ? values[k] : m)))
    .join("\n");
}

/** Why an edit cannot be saved, in words; [] when it can. */
export function problems(t: Pick<Template, "fills" | "needs" | "channel">, subject: string | null, body: string): string[] {
  const used = new Set([...(subject ?? "").matchAll(PLACE), ...body.matchAll(PLACE)].map((m) => m[1]));
  const said = [...used].filter((x) => !(x in t.fills)).sort().map((x) => `{${x}} is not something this message can fill in.`);
  said.push(...t.needs.filter((x) => !used.has(x)).map((x) => `Keep {${x}}: the message needs it.`));
  if (!body.trim()) said.push("Give it words.");
  if (t.channel === "email" && !(subject ?? "").trim()) said.push("Give the email a subject.");
  return said;
}

