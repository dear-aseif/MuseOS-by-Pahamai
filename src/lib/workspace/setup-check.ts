import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseServerEnv } from "@/lib/supabase/env";
import {
  fetchAgentsConnectionProbe,
  type DatabaseProbeResult,
} from "@/lib/supabase/probe";

export type SetupCheckKey =
  | "env"
  | "db"
  | "migrations"
  | "bucket"
  | "realtime"
  | "bootstrap"
  | "tokens";

export interface SetupCheckItem {
  key: SetupCheckKey;
  label: string;
  ok: boolean;
  hint: string;
}

export interface SetupCheckReport {
  items: SetupCheckItem[];
  allPassed: boolean;
  passedCount: number;
  problemCount: number;
  rpcMissing: boolean;
}

interface SetupStatusRpcPayload {
  tables_found?: unknown;
  tables_expected?: unknown;
  realtime_tables?: unknown;
  owner_count?: unknown;
  agent_count?: unknown;
  active_token_count?: unknown;
}

const REQUIRED_REALTIME_TABLES = ["messages", "agent_inbox_items"] as const;
const ATTACHMENTS_BUCKET_NAME = "message-attachments";
const EXPECTED_CORE_TABLES = 10;

async function createServerAdminClient(): Promise<SupabaseClient | null> {
  const env = await getSupabaseServerEnv();
  if (!env.url || !env.serviceRoleKey) {
    return null;
  }
  return createClient(env.url, env.serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

function toNonNegativeInt(value: unknown, fallback = 0): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.max(0, Math.trunc(value));
  }
  if (typeof value === "string" && value.trim()) {
    const parsed = Number.parseInt(value, 10);
    if (Number.isFinite(parsed)) {
      return Math.max(0, parsed);
    }
  }
  return fallback;
}

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === "string");
}

function isRpcMissingError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const code = (error.code ?? "").toUpperCase();
  const message = (error.message ?? "").toLowerCase();
  if (code === "PGRST202" || code === "42883") {
    return true;
  }
  return (
    message.includes("get_setup_status") &&
    (message.includes("could not find") ||
      message.includes("does not exist") ||
      message.includes("not found"))
  );
}

/**
 * Menjalankan 7 pemeriksaan penyiapan cepat MuseOS dari sisi server memakai
 * admin client (service_role). Nilai variabel lingkungan tidak pernah
 * dimasukkan ke hasil; hanya status ada/tidak ada dan petunjuk perbaikan.
 *
 * Dijamin tidak pernah melempar pengecualian agar halaman /status tetap tampil
 * rapi meski migrasi 25 belum dijalankan atau database bermasalah.
 */
export async function fetchSetupChecks(options?: {
  probe?: DatabaseProbeResult;
}): Promise<SetupCheckReport> {
  const [env, probe, admin] = await Promise.all([
    getSupabaseServerEnv(),
    options?.probe ? Promise.resolve(options.probe) : fetchAgentsConnectionProbe(),
    createServerAdminClient(),
  ]);

  const envOk = env.missingVars.length === 0;
  const envItem: SetupCheckItem = {
    key: "env",
    label: "Variabel lingkungan lengkap",
    ok: envOk,
    hint: envOk
      ? "URL Supabase, anon key, dan service role key sudah terpasang di server."
      : `Lengkapi variabel ${env.missingVars.join(", ")} di .env.local atau Cloudflare Workers Secrets.`,
  };

  const dbOk = probe.state === "connected";
  const dbItem: SetupCheckItem = {
    key: "db",
    label: "Koneksi database menjawab",
    ok: dbOk,
    hint: dbOk
      ? "Koneksi ke database Supabase aktif dan menjawab permintaan server."
      : probe.state === "unconfigured"
        ? "Lengkapi variabel lingkungan Supabase terlebih dahulu agar server bisa terhubung ke database."
        : "Periksa URL Supabase, service role key, dan status proyek Anda lalu muat ulang halaman.",
  };

  // Pemeriksaan bucket message-attachments lewat admin client Storage
  let bucketItem: SetupCheckItem;
  if (!admin || !dbOk) {
    bucketItem = {
      key: "bucket",
      label: `Wadah berkas ${ATTACHMENTS_BUCKET_NAME} ada dan privat`,
      ok: false,
      hint: "Pastikan variabel lingkungan lengkap dan koneksi database aktif untuk memeriksa bucket Storage.",
    };
  } else {
    try {
      const { data: bucketData, error: bucketError } =
        await admin.storage.getBucket(ATTACHMENTS_BUCKET_NAME);
      if (!bucketError && bucketData) {
        const isPrivate = bucketData.public === false;
        bucketItem = {
          key: "bucket",
          label: `Wadah berkas ${ATTACHMENTS_BUCKET_NAME} ada dan privat`,
          ok: isPrivate,
          hint: isPrivate
            ? `Bucket ${ATTACHMENTS_BUCKET_NAME} tersedia dengan akses privat.`
            : `Ubah bucket ${ATTACHMENTS_BUCKET_NAME} di Supabase Storage menjadi privat (non-publik).`,
        };
      } else {
        bucketItem = {
          key: "bucket",
          label: `Wadah berkas ${ATTACHMENTS_BUCKET_NAME} ada dan privat`,
          ok: false,
          hint: `Buat bucket privat ${ATTACHMENTS_BUCKET_NAME} dengan menjalankan migrasi 22 (20261123002200_message_attachments.sql).`,
        };
      }
    } catch {
      bucketItem = {
        key: "bucket",
        label: `Wadah berkas ${ATTACHMENTS_BUCKET_NAME} ada dan privat`,
        ok: false,
        hint: `Gagal memeriksa bucket Storage; pastikan bucket privat ${ATTACHMENTS_BUCKET_NAME} sudah dibuat lewat migrasi 22.`,
      };
    }
  }

  // Pemeriksaan migrasi/tabel, realtime, bootstrap, dan token lewat RPC get_setup_status()
  let rpcMissing = false;
  let migrationsItem: SetupCheckItem;
  let realtimeItem: SetupCheckItem;
  let bootstrapItem: SetupCheckItem;
  let tokensItem: SetupCheckItem;

  if (!admin || !dbOk) {
    const blockedHint =
      "Selesaikan variabel lingkungan dan koneksi database terlebih dahulu agar pemeriksaan ini dapat dijalankan.";
    migrationsItem = {
      key: "migrations",
      label: `Semua migrasi teraplikasi (tabel inti 0/${EXPECTED_CORE_TABLES})`,
      ok: false,
      hint: blockedHint,
    };
    realtimeItem = {
      key: "realtime",
      label: "Publikasi Realtime memuat messages dan agent_inbox_items",
      ok: false,
      hint: blockedHint,
    };
    bootstrapItem = {
      key: "bootstrap",
      label: "Akun Owner dan agent sudah ter-bootstrap",
      ok: false,
      hint: blockedHint,
    };
    tokensItem = {
      key: "tokens",
      label: "Minimal satu token agent aktif",
      ok: false,
      hint: blockedHint,
    };
  } else {
    let rpcPayload: SetupStatusRpcPayload | null = null;
    let rpcErrorObj: { code?: string; message?: string } | null = null;

    try {
      const { data, error } = await admin.rpc("get_setup_status");
      if (error) {
        rpcErrorObj = error;
      } else if (data && typeof data === "object" && !Array.isArray(data)) {
        rpcPayload = data as SetupStatusRpcPayload;
      } else {
        rpcErrorObj = { message: "Respons RPC get_setup_status tidak valid." };
      }
    } catch (err) {
      rpcErrorObj = {
        message: err instanceof Error ? err.message : "Gagal memanggil RPC get_setup_status.",
      };
    }

    if (rpcErrorObj || !rpcPayload) {
      rpcMissing = isRpcMissingError(rpcErrorObj);
      const migration25Hint =
        "Jalankan migrasi 25 (20261123002500_setup_status_function.sql) dan pastikan seluruh berkas di supabase/migrations sudah diterapkan.";
      const fallbackHint = rpcMissing
        ? migration25Hint
        : "Jalankan migrasi 25 dan periksa izin eksekusi fungsi public.get_setup_status untuk service_role.";

      migrationsItem = {
        key: "migrations",
        label: `Semua migrasi teraplikasi (tabel inti 0/${EXPECTED_CORE_TABLES})`,
        ok: false,
        hint: fallbackHint,
      };
      realtimeItem = {
        key: "realtime",
        label: "Publikasi Realtime memuat messages dan agent_inbox_items",
        ok: false,
        hint: "Jalankan migrasi 25 terlebih dahulu agar publikasi Realtime (messages dan agent_inbox_items) bisa diperiksa.",
      };
      bootstrapItem = {
        key: "bootstrap",
        label: "Akun Owner dan agent sudah ter-bootstrap",
        ok: false,
        hint: "Jalankan migrasi 25 terlebih dahulu agar status akun Owner dan daftar agent bisa diperiksa.",
      };
      tokensItem = {
        key: "tokens",
        label: "Minimal satu token agent aktif",
        ok: false,
        hint: "Jalankan migrasi 25 terlebih dahulu agar status token API agent aktif bisa diperiksa.",
      };
    } else {
      const tablesExpected = toNonNegativeInt(
        rpcPayload.tables_expected,
        EXPECTED_CORE_TABLES
      );
      const tablesFound = toNonNegativeInt(rpcPayload.tables_found, 0);
      const migrationsOk = tablesExpected > 0 && tablesFound >= tablesExpected;
      migrationsItem = {
        key: "migrations",
        label: `Semua migrasi teraplikasi (tabel inti ${tablesFound}/${tablesExpected})`,
        ok: migrationsOk,
        hint: migrationsOk
          ? `Seluruh ${tablesFound} dari ${tablesExpected} tabel inti MuseOS sudah tersedia.`
          : `Jalankan seluruh berkas di folder supabase/migrations secara berurutan (baru ditemukan ${tablesFound}/${tablesExpected} tabel inti).`,
      };

      const realtimeTables = toStringArray(rpcPayload.realtime_tables);
      const missingRealtime = REQUIRED_REALTIME_TABLES.filter(
        (table) => !realtimeTables.includes(table)
      );
      const realtimeOk = missingRealtime.length === 0;
      realtimeItem = {
        key: "realtime",
        label: "Publikasi Realtime memuat messages dan agent_inbox_items",
        ok: realtimeOk,
        hint: realtimeOk
          ? "Publikasi supabase_realtime sudah memuat messages dan agent_inbox_items untuk bel pintu."
          : `Aktifkan tabel ${missingRealtime.join(" dan ")} di publikasi supabase_realtime (Dashboard Supabase > Database > Replication) agar bel pintu bekerja.`,
      };

      const ownerCount = toNonNegativeInt(rpcPayload.owner_count, 0);
      const agentCount = toNonNegativeInt(rpcPayload.agent_count, 0);
      const bootstrapOk = ownerCount >= 1 && agentCount >= 1;
      bootstrapItem = {
        key: "bootstrap",
        label: "Akun Owner dan agent sudah ter-bootstrap",
        ok: bootstrapOk,
        hint: bootstrapOk
          ? `Terdeteksi ${ownerCount} akun Owner dan ${agentCount} agent siap digunakan.`
          : `Buat minimal 1 akun Owner lewat supabase/bootstrap_template.sql dan pastikan minimal 1 agent ada di tabel agents (saat ini: ${ownerCount} Owner, ${agentCount} agent).`,
      };

      const activeTokenCount = toNonNegativeInt(rpcPayload.active_token_count, 0);
      const tokensOk = activeTokenCount >= 1;
      tokensItem = {
        key: "tokens",
        label: "Minimal satu token agent aktif",
        ok: tokensOk,
        hint: tokensOk
          ? `Tersedia ${activeTokenCount} token API agent aktif.`
          : "Buat minimal satu token API agent di bagian Token API per Agent di bawah ini.",
      };
    }
  }

  const items: SetupCheckItem[] = [
    envItem,
    dbItem,
    migrationsItem,
    bucketItem,
    realtimeItem,
    bootstrapItem,
    tokensItem,
  ];
  const passedCount = items.filter((item) => item.ok).length;
  const problemCount = items.length - passedCount;

  return {
    items,
    allPassed: problemCount === 0,
    passedCount,
    problemCount,
    rpcMissing,
  };
}
