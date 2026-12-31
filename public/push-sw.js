/*
 * Job alerts, handled by the service worker so they arrive whether or not the
 * app is open. Imported into the generated worker by vite-plugin-pwa; see the
 * workbox block in vite.config.ts.
 *
 * Kept as plain JavaScript in public/ rather than written in the app, because
 * this has to run when there is no app running: the page may be shut, the
 * phone asleep, and the chauffeur asleep with it.
 */

self.addEventListener("push", (event) => {
  let message = {};
  try {
    message = event.data ? event.data.json() : {};
  } catch (e) {
    // Anything we did not send ourselves. Better a bare line than nothing
    message = { title: "Apexia VIP", body: event.data ? event.data.text() : "" };
  }

  event.waitUntil(
    self.registration.showNotification(message.title || "Apexia VIP", {
      body: message.body || "",
      // Tagged by job reference, so a job moved three times is one line saying
      // where it stands rather than three saying where it stood
      tag: message.tag || "apexia",
      // A replaced line still has to make a noise. Without this, an amended
      // job updates silently and reads as the alert he already dismissed
      renotify: true,
      // A job does not expire off a lock screen on its own. He decides when
      // he has seen it
      requireInteraction: true,
      icon: "/pwa-192.png",
      badge: "/pwa-192.png",
      vibrate: [200, 100, 200],
      data: { url: message.url || "/driver" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/driver";
  event.waitUntil(
    (async () => {
      const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const wanted = new URL(url, self.location.origin).pathname;
      // Already on the driving screen: bring that one forward rather than
      // opening a second copy of the app beside it
      for (const client of open) {
        if (new URL(client.url).pathname === wanted) {
          await client.focus();
          return;
        }
      }
      const first = open[0];
      if (first && "navigate" in first) {
        await first.focus();
        await first.navigate(url);
        return;
      }
      await self.clients.openWindow(url);
    })(),
  );
});
