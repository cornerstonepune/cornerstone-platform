import path from "node:path";
import type { NextConfig } from "next";

// The repository, not this folder: the How it works page reads `workflows.json` at the top of it — the one
// map the engine's code is also held to — and the builder only reads files inside its root.
const repo = path.join(__dirname, "..", "..");

const nextConfig: NextConfig = {
  // The test run builds into its own folder, so it never collides with a development server's.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  turbopack: { root: repo },
  // No old address is redirected (11 Nov 2026, "leave everything old behind"): nothing printed or sent names a page of this site
  // (a paper's QR is its sheet id, notifications carry no link), so a retired page's address simply no longer exists. One exception,
  // asked for with the page charter's B6 (Upload papers deleted into the assessment it belongs to): the Upload papers address answers 308
  // to the Assessments board, where each assessment's Upload tab now is. And Record, merged into the lesson (page charter Part C, B4): an
  // address naming its lesson (`?session=`) answers 308 to that lesson's page, where Record, Type the marks and Add a photo now are; one
  // naming none answers 308 to Today. And What needs doing, merged into Today: its address answers 308 to Today, where its kinds of work are
  // the "waiting on you" rows (the query is carried). And Materials, moved into the Timetable's Materials. And the Fortnight and Draft pages, folded into the timetable's Fortnight view (CP-57, 16 Nov 2026: old addresses answer 308 there, query carried).
  redirects: async () => [
    // the site opens on Today (13 Nov 2026); the old skill list that stood here is Curriculum's, at /setup/curriculum/skills
    { source: "/", destination: "/my-day", permanent: false },
    // Messages (ADR 0265): the old address opens Parent questions, the first of Messages' tabs (it pointed at Notices, ADR 0257)
    { source: "/messages", destination: "/children/parents", permanent: false },
    { source: "/capture", destination: "/children/assessments", permanent: true },
    // the blocks gallery is retired (ADR 0213): the one kit replaces it, its reference design/wireframes/DS-kit.html
    { source: "/setup/blocks", destination: "/setup", permanent: true },
    // the Register is the Today tab of Attendance (ADR 0190); the query (`?class=`, `?on=`) is carried
    { source: "/children/register", destination: "/attendance", permanent: false },
    { source: "/record", has: [{ type: "query", key: "session", value: "(?<session>[0-9a-f-]{36})" }], destination: "/period/:session", permanent: true },
    { source: "/record", destination: "/my-day", permanent: true },
    { source: "/educator/materials", destination: "/timetable/materials", permanent: true },
    // the fortnight and draft pages are views of the one timetable page (CP-57, 16 Nov 2026); the query they carried is passed on
    { source: "/timetable/fortnight/:n(\\d+)", destination: "/timetable?view=fortnight&fn=:n", permanent: true },
    { source: "/timetable/draft", destination: "/timetable?view=fortnight&tab=draft&show=draft", permanent: true },
    // Time by subject is a view of the one timetable page (CP-65)
    { source: "/timetable/time", destination: "/timetable?view=time", permanent: true },
    // Skills to approve and Objectives are parts of the one Curriculum page (CP-65); the choices they carried are passed on
    { source: "/setup/skills/approve", destination: "/setup/curriculum?approve=1", permanent: true },
    { source: "/setup/curriculum/objectives", has: [{ type: "query", key: "origin" }], destination: "/setup/curriculum?view=appendix&part=objectives", permanent: true },
    { source: "/setup/curriculum/objectives", destination: "/setup/curriculum?view=appendix&part=objectives", permanent: true },
    { source: "/setup/needs-doing", destination: "/my-day", permanent: true },
    // Today became My day (CP-69, 17 Nov 2026): the old address answers 308 here, the query carried
    { source: "/today", destination: "/my-day", permanent: true },
    // the fee pages left Setup for /fees (ADR 0151); the query is carried
    { source: "/setup/fees", destination: "/fees", permanent: true },
    { source: "/setup/fees/bank", destination: "/fees/bank", permanent: true },
    { source: "/setup/fees/:family", destination: "/setup/families/:family", permanent: true },
    // a family's fees, payments and receipts are on its own page (ADR 0337): the window over the list, the full account and the page of reminders are gone
    { source: "/fees", has: [{ type: "query", key: "drawer", value: "(?<family>[0-9a-f-]{36})" }], destination: "/setup/families/:family", permanent: false },
    { source: "/fees/:family([0-9a-f]{8}-[0-9a-f-]{27})", destination: "/setup/families/:family", permanent: false },
    // the bus is on the one list of daycare, clubs and bus; its routes are with the prices in School setup (ADR 0338)
    { source: "/fees/transport", destination: "/fees/care?show=bus", permanent: false },
    { source: "/fees/remind", destination: "/setup/families?show=late", permanent: false },
  ],
  // Browser hardening on every answer (OWASP ASVS V14.4, 20 Dec 2026 functional audit): no other site may frame a console page
  // (a framed page could trick a click on Record payment or Send), and a served file is read as the type it says, never sniffed.
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        { key: "X-Frame-Options", value: "SAMEORIGIN" },
        { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
        { key: "X-Content-Type-Options", value: "nosniff" },
      ],
    },
  ],
  outputFileTracingRoot: repo,
  // a claim's bill is sent with the form (app/(app)/money/new): a shrunk photo is well under this, and Vercel takes 4.5 MB in all
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
};

export default nextConfig;
