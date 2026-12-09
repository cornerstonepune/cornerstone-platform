import type { Metadata } from "next";
import "./globals.css";

// Inter for every word and Geist for every number (ADR 0153), self-hosted from public/fonts and declared in globals.css:
// no page asks a font host for anything.
export const metadata: Metadata = {
  title: "Cornerstone · Assessment",
  description: "Every child's worksheet, read and answered with the next one.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full">
      <body className="min-h-full">{children}</body>
    </html>
  );
}
