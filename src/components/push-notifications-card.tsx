"use client";

import { useCallback, useEffect, useState } from "react";
import { buttonClasses } from "@/components/ui/button";

interface PushNotificationsCardProps {
  vapidPublicKey: string | null;
}

type PushCardState =
  | "checking"
  | "unsupported"
  | "unconfigured"
  | "denied"
  | "unsubscribed"
  | "subscribed";

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const normalized = base64String
    .trim()
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  const padding = "=".repeat((4 - (normalized.length % 4)) % 4);
  const rawData = window.atob(normalized + padding);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function isBrowserPushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof navigator !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

export function PushNotificationsCard({
  vapidPublicKey,
}: PushNotificationsCardProps) {
  const [state, setState] = useState<PushCardState>(() => {
    if (!vapidPublicKey || !vapidPublicKey.trim()) {
      return "unconfigured";
    }
    return "checking";
  });
  const [deviceCount, setDeviceCount] = useState<number>(0);
  const [busyAction, setBusyAction] = useState<
    "enable" | "disable" | "test" | null
  >(null);
  const [feedback, setFeedback] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);

  const computePushStatus = useCallback(async (): Promise<{
    nextState: PushCardState;
    nextDeviceCount: number;
  }> => {
    if (!isBrowserPushSupported()) {
      return { nextState: "unsupported", nextDeviceCount: 0 };
    }

    const trimmedKey = vapidPublicKey?.trim() ?? "";
    if (!trimmedKey) {
      return { nextState: "unconfigured", nextDeviceCount: 0 };
    }

    if (Notification.permission === "denied") {
      return { nextState: "denied", nextDeviceCount: 0 };
    }

    try {
      const [serverRes, swRegistration] = await Promise.all([
        fetch("/api/push/subscribe", {
          method: "GET",
          cache: "no-store",
        }),
        navigator.serviceWorker.getRegistration().catch(() => undefined),
      ]);

      let serverConfigured = Boolean(trimmedKey);
      let serverEndpoints: string[] = [];

      if (serverRes.ok) {
        const data = (await serverRes.json()) as {
          configured?: boolean;
          endpoints?: string[];
        };
        serverConfigured = Boolean(data.configured);
        serverEndpoints = Array.isArray(data.endpoints) ? data.endpoints : [];
      }

      if (!serverConfigured) {
        return {
          nextState: "unconfigured",
          nextDeviceCount: serverEndpoints.length,
        };
      }

      const existingSub = swRegistration?.pushManager
        ? await swRegistration.pushManager.getSubscription().catch(() => null)
        : null;

      if (existingSub && serverEndpoints.includes(existingSub.endpoint)) {
        return {
          nextState: "subscribed",
          nextDeviceCount: serverEndpoints.length,
        };
      }

      return {
        nextState: "unsubscribed",
        nextDeviceCount: serverEndpoints.length,
      };
    } catch {
      return { nextState: "unsubscribed", nextDeviceCount: 0 };
    }
  }, [vapidPublicKey]);

  const refreshStatus = useCallback(async () => {
    const result = await computePushStatus();
    setDeviceCount(result.nextDeviceCount);
    setState(result.nextState);
  }, [computePushStatus]);

  useEffect(() => {
    let cancelled = false;
    void computePushStatus().then((result) => {
      if (!cancelled) {
        setDeviceCount(result.nextDeviceCount);
        setState(result.nextState);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [computePushStatus]);

  const handleEnable = async () => {
    setFeedback(null);
    if (!isBrowserPushSupported()) {
      setState("unsupported");
      return;
    }

    const trimmedKey = vapidPublicKey?.trim() ?? "";
    if (!trimmedKey) {
      setState("unconfigured");
      return;
    }

    setBusyAction("enable");
    try {
      const permission = await Notification.requestPermission();
      if (permission === "denied") {
        setState("denied");
        return;
      }
      if (permission !== "granted") {
        setFeedback({
          kind: "error",
          text: "Izin notifikasi belum diberikan. Tekan Izinkan saat browser meminta.",
        });
        setState("unsubscribed");
        return;
      }

      let registration = await navigator.serviceWorker.getRegistration();
      if (!registration) {
        registration = await navigator.serviceWorker.register("/sw.js");
      }
      const readyRegistration = await navigator.serviceWorker.ready;
      const activeRegistration = readyRegistration ?? registration;

      let subscription =
        await activeRegistration.pushManager.getSubscription();
      if (!subscription) {
        subscription = await activeRegistration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(trimmedKey),
        });
      }

      const subJson = subscription.toJSON();
      const endpoint = subJson.endpoint ?? subscription.endpoint;
      const p256dh = subJson.keys?.p256dh ?? "";
      const auth = subJson.keys?.auth ?? "";

      if (!endpoint || !p256dh || !auth) {
        throw new Error("Data langganan push dari browser tidak lengkap.");
      }

      const res = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          endpoint,
          keys: { p256dh, auth },
          user_agent: navigator.userAgent,
        }),
      });

      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(
          errData.error ?? "Gagal menyimpan langganan notifikasi ke server."
        );
      }

      await refreshStatus();
      setFeedback({
        kind: "success",
        text: "Notifikasi push aktif di perangkat ini.",
      });
    } catch (err) {
      setFeedback({
        kind: "error",
        text:
          err instanceof Error
            ? err.message
            : "Gagal mengaktifkan notifikasi push.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleDisable = async () => {
    setFeedback(null);
    setBusyAction("disable");
    try {
      const registration = await navigator.serviceWorker.getRegistration();
      const subscription = registration?.pushManager
        ? await registration.pushManager.getSubscription()
        : null;

      const endpoint = subscription?.endpoint ?? "";
      if (subscription) {
        await subscription.unsubscribe();
      }

      if (endpoint) {
        await fetch("/api/push/subscribe", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint }),
        });
      }

      await refreshStatus();
      setFeedback({
        kind: "success",
        text: "Notifikasi push dinonaktifkan untuk perangkat ini.",
      });
    } catch {
      setFeedback({
        kind: "error",
        text: "Gagal menonaktifkan notifikasi push.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSendTest = async () => {
    setFeedback(null);
    setBusyAction("test");
    try {
      const res = await fetch("/api/push/test", {
        method: "POST",
      });
      const data = (await res.json().catch(() => ({}))) as {
        sent?: number;
        total?: number;
        error?: string;
      };

      if (!res.ok) {
        setFeedback({
          kind: "error",
          text: data.error ?? "Gagal mengirim notifikasi tes.",
        });
        return;
      }

      const sent = typeof data.sent === "number" ? data.sent : 0;
      const total = typeof data.total === "number" ? data.total : 0;
      setFeedback({
        kind: sent > 0 ? "success" : "error",
        text: `Notifikasi tes terkirim ke ${sent} dari ${total} perangkat.`,
      });
    } catch {
      setFeedback({
        kind: "error",
        text: "Terjadi kesalahan jaringan saat mengirim notifikasi tes.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  const statusBadge = (() => {
    switch (state) {
      case "subscribed":
        return {
          label: "Aktif di perangkat ini",
          badgeClass:
            "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300",
          dotClass: "bg-emerald-500",
        };
      case "unconfigured":
        return {
          label: "Belum dikonfigurasi",
          badgeClass:
            "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-200",
          dotClass: "bg-amber-500",
        };
      case "denied":
        return {
          label: "Izin ditolak",
          badgeClass:
            "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/60 dark:text-rose-200",
          dotClass: "bg-rose-500",
        };
      case "unsupported":
        return {
          label: "Tidak didukung",
          badgeClass:
            "border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300",
          dotClass: "bg-slate-400",
        };
      case "checking":
        return {
          label: "Memeriksa...",
          badgeClass:
            "border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300",
          dotClass: "bg-slate-400",
        };
      default:
        return {
          label: "Belum aktif",
          badgeClass:
            "border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300",
          dotClass: "bg-slate-400",
        };
    }
  })();

  return (
    <section
      aria-labelledby="notifikasi-hp-heading"
      data-testid="push-card"
      data-push-state={state}
      className="mt-8 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h2
            id="notifikasi-hp-heading"
            className="text-base font-semibold text-slate-900 dark:text-slate-100"
          >
            Notifikasi HP
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400 sm:text-sm">
            Terima pemberitahuan langsung di HP atau browser saat agent
            mengajukan persetujuan baru tanpa perlu membuka MuseOS.
          </p>
        </div>

        <span
          className={`inline-flex shrink-0 items-center gap-1.5 self-start rounded-full border px-3 py-1 text-xs font-semibold ${statusBadge.badgeClass}`}
        >
          <span
            className={`h-2 w-2 rounded-full ${statusBadge.dotClass}`}
            aria-hidden="true"
          />
          <span>{statusBadge.label}</span>
        </span>
      </div>

      <div className="mt-4">
        {state === "unsupported" ? (
          <p className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300 sm:text-sm">
            Browser atau perangkat ini tidak mendukung notifikasi push. Jika
            memakai iPhone, pasang MuseOS ke layar utama terlebih dahulu (iOS
            16.4 ke atas) lalu buka halaman ini dari ikon aplikasi.
          </p>
        ) : null}

        {state === "unconfigured" ? (
          <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200 sm:text-sm">
            Kunci notifikasi server belum dipasang. Tambahkan{" "}
            <span className="font-mono">NEXT_PUBLIC_VAPID_PUBLIC_KEY</span> dan{" "}
            <span className="font-mono">VAPID_PRIVATE_KEY</span> di pengaturan
            server untuk mengaktifkan notifikasi HP.
          </p>
        ) : null}

        {state === "denied" ? (
          <p className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs leading-relaxed text-rose-900 dark:border-rose-800/70 dark:bg-rose-950/40 dark:text-rose-200 sm:text-sm">
            Izin notifikasi sedang ditolak di browser ini. Buka pengaturan situs
            pada browser Anda (ikon gembok atau pengaturan di bilah alamat),
            ubah izin <strong>Notifikasi</strong> menjadi{" "}
            <strong>Izinkan</strong>, lalu muat ulang halaman ini.
          </p>
        ) : null}

        {state === "checking" ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Memeriksa status langganan perangkat ini...
          </p>
        ) : null}

        {state === "unsubscribed" ? (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400 sm:text-sm">
              Perangkat ini belum menerima notifikasi push.
              {deviceCount > 0
                ? ` (${deviceCount} perangkat lain sudah terdaftar.)`
                : ""}
            </p>
            <button
              type="button"
              data-testid="push-enable"
              disabled={busyAction !== null}
              onClick={() => void handleEnable()}
              className={buttonClasses("primary", "base", "base", "shrink-0 text-xs! sm:text-sm!")}
            >
              {busyAction === "enable"
                ? "Mengaktifkan..."
                : "Aktifkan notifikasi"}
            </button>
          </div>
        ) : null}

        {state === "subscribed" ? (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs leading-relaxed text-emerald-800 dark:text-emerald-300 sm:text-sm">
              Notifikasi push aktif di perangkat ini.
              {deviceCount > 1
                ? ` Total ${deviceCount} perangkat terdaftar.`
                : ""}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="push-test"
                disabled={busyAction !== null}
                onClick={() => void handleSendTest()}
                className={buttonClasses("secondary", "base", "base", "text-xs! sm:text-sm!")}
              >
                {busyAction === "test" ? "Mengirim..." : "Kirim tes"}
              </button>
              <button
                type="button"
                data-testid="push-disable"
                disabled={busyAction !== null}
                onClick={() => void handleDisable()}
                className="inline-flex items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 sm:text-sm"
              >
                {busyAction === "disable" ? "Menonaktifkan..." : "Nonaktifkan"}
              </button>
            </div>
          </div>
        ) : null}

        {feedback ? (
          <p
            data-testid="push-feedback"
            className={`mt-3 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
              feedback.kind === "success"
                ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-200"
                : "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200"
            }`}
          >
            {feedback.text}
          </p>
        ) : null}
      </div>
    </section>
  );
}
