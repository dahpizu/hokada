/* HOKADA push notifications. Loaded into the app's service worker. */

function appOf(url) {
  const parsed = new URL(url, self.location.origin);
  if (parsed.searchParams.get("app") === "admin" || /\/admin(\/|$)/.test(parsed.pathname)) return "admin";
  if (/\/rider(\/|$)/.test(parsed.pathname) || parsed.searchParams.get("app") === "rider") return "rider";
  return "customer";
}

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }

  const title = data.title || "HOKADA";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || "",
      icon: data.icon || "/hokada/hokada-icon-192.png",
      badge: "/hokada/hokada-icon-192.png",
      tag: data.tag,
      renotify: Boolean(data.tag),
      data: { url: data.url || "/hokada/app/" },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/hokada/app/", self.location.origin).href;
  const targetApp = appOf(target);

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of windows) {
        if (appOf(client.url) !== targetApp) continue;
        try {
          if (client.url !== target && "navigate" in client) await client.navigate(target);
        } catch {
          // Not controlled by this worker yet; focusing is still useful.
        }
        if ("focus" in client) return client.focus();
      }
      return self.clients.openWindow(target);
    })()
  );
});
