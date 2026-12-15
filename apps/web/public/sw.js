// The console's service worker (ADR 0237): shows a phone alert for a parent ticket and opens it on tap. Nothing is cached:
// the console always loads fresh. An alert carries a level, a type and a class, never a name or a parent's words.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  event.waitUntil(
    self.registration.showNotification(data.title || "Parent ticket", {
      body: data.body || "",
      icon: "/app-icon/192",
      badge: "/app-icon/192",
      tag: data.tag,
      renotify: Boolean(data.tag),
      data: { url: data.url || "/children/parents" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  let url = new URL((event.notification.data && event.notification.data.url) || "/children/parents", self.location.origin);
  if (url.origin !== self.location.origin) url = new URL("/children/parents", self.location.origin); // only our own pages
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((wins) => {
      for (const w of wins) {
        if (new URL(w.url).origin === self.location.origin && "navigate" in w) {
          return w.focus().then(() => w.navigate(url.href)).catch(() => self.clients.openWindow(url.href));
        }
      }
      return self.clients.openWindow(url.href);
    }),
  );
});
