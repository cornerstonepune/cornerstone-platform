"use client";

// A page inside the console that could not be built keeps the menu around it (live review 18 Dec: the root error page took the
// whole screen, so the only way on was the browser's back button). The words are the root page's own (app/error.tsx); a failure in
// the console layout itself (the staff check) still reaches that root one.
export { default } from "../error";
