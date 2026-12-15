import type { MetadataRoute } from "next";
import tokens from "../design-system/tokens.json";

// The console installs on a phone like an app (ADR 0237): Android "Install app", iPhone Share › Add to Home Screen (needed there for
// alerts, iOS 16.4 or later). It opens on My day; nothing is kept offline.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Cornerstone console",
    short_name: "Cornerstone",
    description: "Cornerstone School's console for staff: the day, children, parents' tickets.",
    start_url: "/my-day",
    scope: "/",
    display: "standalone",
    background_color: GROUND,
    theme_color: GROUND,
    icons: [
      { src: "/app-icon/192", sizes: "192x192", type: "image/png" },
      { src: "/app-icon/512", sizes: "512x512", type: "image/png" },
      { src: "/app-icon/512", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}

// the page's ground colour, light theme, from the one token file (no colour written here)
const GROUND = (tokens.color.tokens as { name: string; value: { light: string } }[]).find((t) => t.name === "ground")?.value.light ?? "white";
