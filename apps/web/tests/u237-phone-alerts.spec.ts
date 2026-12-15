/**
 * U237 — The console installs on a phone (ADR 0237). Content only:
 *   1 a phone fetches the manifest, the service worker and the icons without a sign-in, and the manifest opens on My day
 * Turning alerts on needs a real push service and the school's key, so it is checked on live, not here.
 */
import { expect, test } from "@playwright/test";

test("1. the manifest, the service worker and the icons need no sign-in @core", async ({ request }) => {
  const m = await request.get("/manifest.webmanifest");
  expect(m.status()).toBe(200);
  const manifest = await m.json();
  expect(manifest.start_url).toBe("/my-day");
  expect(manifest.display).toBe("standalone");
  expect(manifest.icons.map((i: { src: string }) => i.src)).toContain("/app-icon/512");
  const sw = await request.get("/sw.js");
  expect(sw.status()).toBe(200);
  expect(await sw.text()).toContain("showNotification");
  const icon = await request.get("/app-icon/192");
  expect(icon.headers()["content-type"]).toContain("image/png");
  expect((await request.get("/app-icon/77")).status()).toBe(404);
});
