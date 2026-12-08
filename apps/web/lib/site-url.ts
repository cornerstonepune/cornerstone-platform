/** The site a link points at: its own name where Vercel says it (`NEXT_PUBLIC_SITE_URL`, docs/deploy.md). Never from a
 *  request header: a Host header is anyone's to send, and a link built from one could be made to point somewhere else
 *  and carry the token there (ADR 0175 item 8). In production it must be set; elsewhere it falls back to localhost. */
export function siteUrl(): string {
  const named = process.env.NEXT_PUBLIC_SITE_URL;
  if (named) return named.replace(/\/$/, "");
  if (process.env.NODE_ENV === "production") throw new Error("NEXT_PUBLIC_SITE_URL is not set: no link can be made");
  return `http://localhost:${process.env.PORT ?? 3000}`;
}
