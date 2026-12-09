// Reads every page and every server-action file of the console (app/(app)) and says which do not check the right their address needs
// (lib/page-rights.ts `rightOf`, ADR 0198). Used by tests/u198-every-page-checks-its-right.spec.ts; pure file reading, no database.
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { rightOf } from "../lib/page-rights";

const APP = path.join(__dirname, "..", "app", "(app)");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

/** A file's address: its folders under app/(app), a [segment] read as one segment of an address. */
export const addressOf = (file: string) => "/" + path.relative(APP, path.dirname(file)).split(path.sep).filter((s) => s && !s.startsWith("(")).join("/");

/** The right a file of actions needs: its folder's, or for a file of actions at the top of app/(app), its own name's. */
const actionsAddress = (file: string) => {
  const at = addressOf(file);
  return at === "/" ? `/${path.basename(file, ".ts")}` : at;
};

/** The file with its comments taken out, so a check written in a comment is no check. */
const code = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");

// a page whose right depends on the address it is opened at checks that address's own (`needRight(rightOf(…))`)
const checks = (src: string, right: string) =>
  (src.includes("needRight(rightOf(") ? 1 : 0) + [`requireRight("${right}")`, `needRight("${right}")`, `mustHold("${right}")`].reduce((n, c) => n + src.split(c).length - 1, 0);

/** Every action or handler a file exports: `export async function`, `export const x = async`, and a route's GET, POST, …. */
const exported = (src: string) =>
  (src.match(/^export (async function |const \w+\s*=\s*async\b)/gm) ?? []).length;

export type Finding = { file: string; address: string; right: string | null | undefined; problem: string };

export function audit(): Finding[] {
  const out: Finding[] = [];
  for (const file of walk(APP)) {
    const rel = path.relative(path.join(APP, ".."), file);
    if (file.endsWith(`${path.sep}page.tsx`)) {
      const address = addressOf(file);
      const right = rightOf(address);
      if (right === undefined) out.push({ file: rel, address, right, problem: "no right is named for this address (lib/page-rights.ts)" });
      else if (right && checks(code(readFileSync(file, "utf8")), right) === 0) out.push({ file: rel, address, right, problem: `does not check the right "${right}"` });
    } else if (/\.tsx?$/.test(file)) {
      const raw = readFileSync(file, "utf8");
      // a file of server actions, or a route handler (route.ts): each thing it exports checks the right
      if (!/^\s*["']use server["']/.test(raw) && path.basename(file) !== "route.ts") continue;
      const src = code(raw);
      const fns = exported(src);
      if (!fns) continue;
      const address = actionsAddress(file);
      const right = rightOf(address);
      if (right === undefined) out.push({ file: rel, address, right, problem: "no right is named for these actions (lib/page-rights.ts)" });
      else if (right && checks(src, right) < fns) out.push({ file: rel, address, right, problem: `${fns} actions, ${checks(src, right)} check the right "${right}"` });
    }
  }
  return out;
}
