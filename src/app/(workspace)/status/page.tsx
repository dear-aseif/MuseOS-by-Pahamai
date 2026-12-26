import Link from "next/link";
import { redirect } from "next/navigation";
import { ErrorLogPanel } from "@/components/error-log-panel";
import { LandingSignupsPanel } from "@/components/landing-signups-panel";
import { PushNotificationsCard } from "@/components/push-notifications-card";
import { SetupCheckPanel } from "@/components/setup-check-panel";
import { getCurrentProfile } from "@/lib/auth/profile";
import { fetchRecentLandingSignups } from "@/lib/landing/signups";
import { fetchRecentAppErrorLogs } from "@/lib/server/error-log";
import { getVapidPublicKey } from "@/lib/server/push";
import {
  fetchAgentsConnectionProbe,
  type ConnectionState,
} from "@/lib/supabase/probe";
import { fetchSetupChecks } from "@/lib/workspace/setup-check";
import {
  fetchStorageUsageReport,
  formatBytesId,
} from "@/lib/workspace/storage-report";
import {
  fetchRecentErrors24hCount,
  markAttentionSeen,
} from "@/lib/workspace/attention";
import { buttonClasses } from "@/components/ui/button";

export const dynamic = "force-dynamic";

const STATUS_BADGE: Record<
  ConnectionState,
  { label: string; badgeClass: string; dotClass: string }
> = {
  connected: {
    label: "Terhubung ke Supabase",
    badgeClass:
      "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-300",
    dotClass: "bg-emerald-500",
  },
  unconfigured: {
    label: "Env Belum Dikonfigurasi",
    badgeClass:
      "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-200",
    dotClass: "bg-amber-500",
  },
  error: {
    label: "Koneksi Database Gagal",
    badgeClass:
      "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200",
    dotClass: "bg-rose-500",
  },
};

function formatIndonesianTimestamp(iso: string): string {
  try {
    return new Intl.DateTimeFormat("id-ID", {
      dateStyle: "medium",
      timeStyle: "medium",
      timeZone: "Asia/Makassar",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export default async function StatusPage() {
  // Halaman ini khusus Owner (probe sistem, pemeriksaan penyiapan, laporan penyimpanan file).
  const { supabase, profile } = await getCurrentProfile();
  if (profile?.role !== "owner") {
    redirect("/");
  }

  const [probe, storageReport, errorLogsRes, landingSignupsRes, vapidPublicKey] =
    await Promise.all([
      fetchAgentsConnectionProbe(),
      fetchStorageUsageReport(supabase),
      fetchRecentAppErrorLogs(supabase, 20),
      fetchRecentLandingSignups(supabase, 20),
      getVapidPublicKey(),
    ]);
  // Owner membuka halaman Status = error 24 jam sudah dilihat, angka
  // lonceng untuk komponen itu hilang sampai ada error baru.
  if (profile) {
    const errorCount = await fetchRecentErrors24hCount(supabase);
    await markAttentionSeen(supabase, profile.id, "recent_errors", errorCount);
  }

  const setupReport = await fetchSetupChecks({ probe });
  const badge = STATUS_BADGE[probe.state];

  return (
    <div className="mx-auto flex max-w-5xl flex-col py-2" data-testid="status-page">
      <header className="flex flex-col gap-4 border-b border-slate-200 pb-6 dark:border-slate-800 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-slate-500 dark:text-slate-400">
            Status Sistem MuseOS (Khusus Owner)
          </p>
          <h2 className="mt-1.5 text-2xl font-bold tracking-tight text-slate-950 dark:text-slate-50 sm:text-3xl">
            Status Sistem
          </h2>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            Ringkasan kesehatan koneksi Next.js, Supabase, Cloudflare Workers,
            serta evaluasi pemakaian penyimpanan file workspace.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
          <div
            className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm font-medium ${badge.badgeClass}`}
          >
            <span
              className={`h-2.5 w-2.5 rounded-full ${badge.dotClass}`}
              aria-hidden="true"
            />
            <span>{badge.label}</span>
          </div>
        </div>
      </header>

      <section
        id="status-koneksi"
        aria-labelledby="status-koneksi-heading"
        className="mt-6 scroll-mt-16 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3
              id="status-koneksi-heading"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              Status Koneksi Database
            </h3>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              {probe.message}
            </p>
          </div>

          <div className="flex flex-wrap gap-3 text-xs text-slate-500 dark:text-slate-400">
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-800/60">
              <span className="block text-slate-400 dark:text-slate-400">
                Jumlah Agent
              </span>
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                {probe.agents.length} aktif
              </span>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-800/60">
              <span className="block text-slate-400 dark:text-slate-400">
                Latensi Query
              </span>
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                {probe.latencyMs !== null ? `${probe.latencyMs} ms` : "N/A"}
              </span>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-800/60">
              <span className="block text-slate-400 dark:text-slate-400">
                Pemeriksaan (WITA)
              </span>
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                {formatIndonesianTimestamp(probe.checkedAt)}
              </span>
            </div>
          </div>
        </div>

        {probe.missingVars.length > 0 ? (
          <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-200">
            <p className="font-semibold">
              Variabel lingkungan yang belum tersedia:
            </p>
            <ul className="mt-1.5 list-inside list-disc space-y-0.5 font-mono">
              {probe.missingVars.map((name) => (
                <li key={name}>{name}</li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>

      {/* Bagian Pemeriksaan Penyiapan Cepat */}
      <div id="status-penyiapan" className="scroll-mt-16">
        <SetupCheckPanel report={setupReport} />
      </div>

      {/* Bagian Pendaftar Halaman Depan */}
      <div id="status-pendaftar" className="scroll-mt-16">
        <LandingSignupsPanel
          signups={landingSignupsRes.signups}
          error={landingSignupsRes.error}
        />
      </div>

      {/* Bagian Notifikasi Push ke HP Owner */}
      <div id="status-push" className="scroll-mt-16">
        <PushNotificationsCard vapidPublicKey={vapidPublicKey} />
      </div>

      {/* Bagian Catatan Error Server Terbaru */}
      <div id="status-error" className="scroll-mt-16">
        <ErrorLogPanel logs={errorLogsRes.logs} error={errorLogsRes.error} />
      </div>

      {/* Bagian Penyimpanan File */}
      <section
        id="status-penyimpanan"
        aria-labelledby="penyimpanan-file-heading"
        data-testid="status-storage-section"
        className="mt-8 scroll-mt-16 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3
              id="penyimpanan-file-heading"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              Penyimpanan File
            </h3>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 sm:text-sm">
              Ringkasan pemakaian bucket privat Supabase Storage (
              <span className="font-mono">{storageReport.bucketName}</span>)
              untuk seluruh lampiran tugas dan file proyek.
            </p>
          </div>
          <span className="inline-flex self-start rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 sm:self-auto">
            Ambang migrasi R2: 70% kuota
          </span>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-800/60">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Jumlah File
            </p>
            <p
              data-testid="storage-total-files"
              className="mt-1 text-2xl font-bold text-slate-950 dark:text-slate-50"
            >
              {storageReport.totalFiles}
            </p>
            <p className="mt-0.5 text-[12px] text-slate-500 dark:text-slate-400">
              {storageReport.taskAttachmentCount} lampiran tugas,{" "}
              {storageReport.projectFileCount} file proyek
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-800/60">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Total Ukuran Terpakai
            </p>
            <p
              data-testid="storage-total-size"
              data-total-bytes={storageReport.totalBytes}
              className="mt-1 text-2xl font-bold text-slate-950 dark:text-slate-50"
            >
              {formatBytesId(storageReport.totalBytes)}
            </p>
            <p className="mt-0.5 text-[12px] text-slate-500 dark:text-slate-400">
              {storageReport.totalBytes.toLocaleString("id-ID")} byte
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-800/60">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Status Penyimpanan
            </p>
            <p className="mt-1 text-base font-bold text-emerald-700 dark:text-emerald-400">
              Bertahan di Supabase Storage
            </p>
            <p className="mt-0.5 text-[12px] text-slate-500 dark:text-slate-400">
              Evaluasi migrasi ke R2 di 700 MB (Free) atau 70 GB (Pro)
            </p>
          </div>
        </div>

        <div className="mt-5">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Rincian per Proyek
          </h4>

          {storageReport.byProject.length === 0 ? (
            <p
              data-testid="storage-empty"
              className="mt-2 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-5 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-800/40 dark:text-slate-400"
            >
              Belum ada file yang tersimpan pada proyek mana pun.
            </p>
          ) : (
            <div className="mt-2 overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="bg-slate-50 text-[12px] font-semibold uppercase tracking-wider text-slate-500 dark:bg-slate-800/80 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-2.5">Proyek</th>
                    <th className="px-4 py-2.5 text-right">Lampiran Tugas</th>
                    <th className="px-4 py-2.5 text-right">File Proyek</th>
                    <th className="px-4 py-2.5 text-right">Total File</th>
                    <th className="px-4 py-2.5 text-right">Total Ukuran</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white dark:divide-slate-800 dark:bg-slate-900">
                  {storageReport.byProject.map((row) => (
                    <tr
                      key={row.projectId ?? "unassigned"}
                      data-testid={`storage-project-row-${row.projectId ?? "unassigned"}`}
                      data-file-count={row.fileCount}
                      data-total-bytes={row.totalBytes}
                    >
                      <td className="px-4 py-2.5 font-semibold text-slate-900 dark:text-slate-100">
                        {row.projectName}
                      </td>
                      <td className="px-4 py-2.5 text-right text-slate-600 dark:text-slate-400">
                        {row.taskAttachmentCount}
                      </td>
                      <td className="px-4 py-2.5 text-right text-slate-600 dark:text-slate-400">
                        {row.projectFileCount}
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold text-slate-800 dark:text-slate-200">
                        {row.fileCount}
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold text-slate-900 dark:text-slate-100">
                        {formatBytesId(row.totalBytes)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {/* Urusan agent pindah ke menu Agent di rail (11 Des 2026) */}
      <section
        aria-labelledby="urusan-agent-heading"
        data-testid="status-agents-pointer"
        className="mt-8 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900"
      >
        <h3
          id="urusan-agent-heading"
          className="text-base font-semibold text-slate-900 dark:text-slate-100"
        >
          Urusan Agent Ada di Menu Agent
        </h3>
        <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-600 sm:text-sm dark:text-slate-400">
          Kesehatan agent, pendaftaran agent baru, token API, daftar agent,
          dan Monitor Resource VM sekarang tinggal di menu Agent pada rail
          workspace, satu halaman untuk setiap agent. Halaman status ini
          khusus urusan sistem.
        </p>
        <Link
          href="/agents"
          className={buttonClasses("secondary", "base", "base", "mt-4")}
        >
          Buka Menu Agent
        </Link>
      </section>

      <footer className="mt-10 border-t border-slate-200 pt-5 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <span>MuseOS: Next.js App Router + Supabase + Cloudflare Workers</span>
          <span>Adapter deploy: OpenNext Cloudflare</span>
        </div>
      </footer>
    </div>
  );
}
