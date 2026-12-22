import { unstable_cache } from "next/cache";

// A read kept across requests (Next's unstable_cache), that still answers outside a Next server: a spec or a script that calls the lib
// directly (tests/p55-reads-the-bank-once.spec.ts, tests/u165-left-out-everywhere.spec.ts) has no incremental cache, and Next throws
// "Invariant: incrementalCache missing" there. Outside a server the read runs as written, uncached; inside one it is kept as asked.
export function kept<A extends unknown[], R>(read: (...args: A) => Promise<R>, keys: string[], options: { revalidate?: number | false; tags?: string[] }): (...args: A) => Promise<R> {
  const cached = unstable_cache(read, keys, options);
  return async (...args: A) => {
    try {
      return await cached(...args);
    } catch (e) {
      if (e instanceof Error && e.message.includes("incrementalCache missing")) return read(...args);
      throw e;
    }
  };
}
