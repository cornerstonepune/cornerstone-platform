import Link from "next/link";
import { Card } from "@/components/cards";

// An address the console does not have (a mistyped link, an old bookmark, a child or paper that is gone): said in words with a way back,
// never the framework's bare "404" (live review 18 Dec).
export default function NotFound() {
  return (
    <main className="flex min-h-dvh items-start justify-center px-5 pt-24">
      <Card as="section" className="w-full max-w-xl">
        <h1 className="text-body">This page could not be found.</h1>
        <div className="grid gap-[var(--space-2)] text-[length:var(--text-label)] leading-relaxed">
          <p>The link may be old or mistyped, or what it pointed to is no longer here.</p>
          <div className="flex flex-wrap gap-[var(--space-2)]">
            <Link className="btn" href="/">
              Go to the start
            </Link>
            <Link className="btn secondary" href="/guide">
              Open the guide
            </Link>
          </div>
        </div>
      </Card>
    </main>
  );
}
