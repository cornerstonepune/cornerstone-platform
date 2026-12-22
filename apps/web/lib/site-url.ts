/** The site a link points at: its own name where Vercel says it (`NEXT_PUBLIC_SITE_URL`, docs/deploy.md). Never from a
 *  request header for a new kind of link: a Host header is anyone's to send, and a link built from one could be made to
 *  point somewhere else and carry the token there (ADR 0175 item 8). In production, unset means null (the caller
 *  refuses); elsewhere it falls back to localhost. */
export function siteUrl(): string | null {
  const named = process.env.NEXT_PUBLIC_SITE_URL;
  if (named) return named.replace(/\/$/, "");
  if (process.env.NODE_ENV === "production") return null;
  return `http://localhost:${process.env.PORT ?? 3000}`;
}

/** An address on this site for a redirect: on `siteUrl()` when it is named, else on the request's own. Behind a proxy
 *  (the staging server's Caddy in front of `next start`) the request's address is the inner one, http://localhost:3000,
 *  so a redirect built from it sends the browser to the person's own computer. */
export function onSite(path: string, request: Request): URL {
  return new URL(path, siteUrl() ?? request.url);
}
