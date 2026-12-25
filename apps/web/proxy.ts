import { NextResponse, type NextRequest } from "next/server";
import { isPageLink } from "./lib/page-link-shape";
import { devBypass, parentNamed, PARENT_COOKIE, SESSION_COOKIE, sessionEmail, VIEW_COOKIE, viewNamed } from "./lib/session-cookie";

// Before any route renders, a request with no good staff session goes to sign-in, and an API route answers 401.
// The check is optimistic: the cookie's signature and expiry, never the staff list. Every page, route and action
// still calls requireStaff, which looks the person up. A layout's check alone let a page render into the RSC payload
// (Next 16's auth guide, "Layouts and auth checks"; goals/p0-every-page-checks-who-asks.yaml).
export function proxy(request: NextRequest) {
  // the parent's page opens only with a good parent cookie (ADR 0147); a staff sign-in is not one
  const path = request.nextUrl.pathname;
  // a parent's own lasting link (ADR 0298): the route behind it signs nobody in
  if (isPageLink(path)) return NextResponse.next();
  // the engine's one door here (ADR 0300): no session, the route itself checks the engine's key
  if (path === "/api/own-link") return NextResponse.next();
  if (path === "/parent" || path.startsWith("/parent/")) {
    let parent: string | null = null;
    try {
      parent = parentNamed(request.cookies.get(PARENT_COOKIE)?.value);
      // or the office's view (ADR 0172): a good view cookie and a good staff cookie; the page checks the rest
      if (!parent && viewNamed(request.cookies.get(VIEW_COOKIE)?.value) && sessionEmail(request.cookies.get(SESSION_COOKIE)?.value)) parent = "view";
    } catch {
      // no AUTH_SECRET: nobody can be signed in
    }
    return parent ? NextResponse.next() : NextResponse.redirect(new URL("/login/parent", request.url));
  }
  if (devBypass()) return NextResponse.next();
  let email: string | null = null;
  try {
    email = sessionEmail(request.cookies.get(SESSION_COOKIE)?.value);
  } catch {
    // no AUTH_SECRET: nobody can be signed in, and the sign-in page says why
  }
  if (email) return NextResponse.next();
  if (request.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json({ detail: "Sign in first." }, { status: 401 });
  }
  return NextResponse.redirect(new URL("/login", request.url));
}

export const config = {
  // everything but the sign-in page, /health (200 or 503, nothing else; app/health/route.ts) and Next's own and public files (fonts included); the API routes go through it too
  // and what a phone fetches to install the console and show its alerts, often without the cookie (sw.js, the manifest, its icons; ADR 0237)
  matcher: ["/((?!login|pay/|health$|_next/static|_next/image|favicon.ico|fonts/|sw\\.js$|manifest\\.webmanifest$|app-icon/|.*\\.svg$).*)"],
};
