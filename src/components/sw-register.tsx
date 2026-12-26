"use client";

import { useEffect } from "react";

export function SwRegister() {
  useEffect(() => {
    if (
      process.env.NODE_ENV === "production" &&
      typeof navigator !== "undefined" &&
      "serviceWorker" in navigator &&
      navigator.serviceWorker
    ) {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // Abaikan kegagalan pendaftaran service worker di lingkungan yang tidak mendukung.
      });
    }
  }, []);

  return null;
}
