// Service worker minimal tanpa cache untuk syarat installability PWA MuseOS
// dan penerimaan Web Push notifikasi persetujuan (Task 40).

self.addEventListener("install", () => {
  // Tidak menyimpan cache apa pun.
});

self.addEventListener("activate", () => {
  // Tidak menyimpan cache apa pun.
});

self.addEventListener("fetch", () => {
  // Sengaja tidak memanggil event.respondWith agar lalu lintas selalu dari jaringan.
});

self.addEventListener("push", (event) => {
  let title = "MuseOS";
  let body = "Ada pembaruan baru di MuseOS.";
  let url = "/approvals";

  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === "object") {
        if (typeof parsed.title === "string" && parsed.title.trim()) {
          title = parsed.title.trim();
        }
        if (typeof parsed.body === "string") {
          body = parsed.body.trim();
        }
        if (typeof parsed.url === "string" && parsed.url.trim()) {
          url = parsed.url.trim();
        }
      }
    } catch {
      // Payload rusak atau bukan JSON: tetap tampilkan notifikasi bawaan agar push tidak hilang diam-diam.
      title = "MuseOS";
      body = "Ada notifikasi baru di MuseOS.";
      url = "/approvals";
    }
  }

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: "/icons/museos-icon-192-v4.png",
      badge: "/icons/museos-icon-192-v4.png",
      data: { url },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const rawUrl =
    event.notification &&
    event.notification.data &&
    typeof event.notification.data.url === "string" &&
    event.notification.data.url.trim()
      ? event.notification.data.url.trim()
      : "/approvals";

  const targetUrl = new URL(rawUrl, self.location.origin).href;

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then(async (windowClients) => {
        for (const client of windowClients) {
          if (client.url && client.url.startsWith(self.location.origin)) {
            if ("navigate" in client) {
              try {
                await client.navigate(targetUrl);
              } catch {
                // Abaikan bila navigasi ditolak; tetap fokuskan jendela.
              }
            }
            if ("focus" in client) {
              return client.focus();
            }
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
        return undefined;
      })
  );
});
