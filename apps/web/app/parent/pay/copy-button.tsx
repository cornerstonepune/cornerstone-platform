"use client";

import { useState } from "react";

/** A small "Copy" beside a value the parent types into their bank app (the UPI id, the account number, the IFSC, the reference).
 *  Says "Copied" for a moment; a browser that refuses the clipboard leaves the value on the page to select. */
export function CopyButton({ value, what }: { value: string; what: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="b-btn"
      aria-label={`Copy ${what}`}
      onClick={() => {
        navigator.clipboard.writeText(value).then(
          () => {
            setDone(true);
            setTimeout(() => setDone(false), 2000);
          },
          () => undefined,
        );
      }}
    >
      {done ? "Copied" : "Copy"}
    </button>
  );
}
