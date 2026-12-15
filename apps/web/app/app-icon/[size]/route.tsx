import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";

// The installed console's icons (ADR 0237): the school's mark on its white tile, at the two sizes a phone asks the manifest for,
// drawn from the official file as apple-icon.tsx does (never redrawn, never committed as a PNG).
const SIZES = new Set([192, 512]);

export async function GET(_req: Request, ctx: { params: Promise<{ size: string }> }) {
  const n = Number((await ctx.params).size);
  if (!SIZES.has(n)) return new Response("Not found", { status: 404 });
  const svg = await readFile(path.join(process.cwd(), "public/brand/Cornerstone-logo-mark-on-white-tile.svg"));
  const src = `data:image/svg+xml;base64,${svg.toString("base64")}`;
  // an image drawn into a PNG on the server, never a page: next/image does not apply
  // eslint-disable-next-line @next/next/no-img-element
  return new ImageResponse(<img src={src} width={n} height={n} alt="" />, { width: n, height: n });
}
