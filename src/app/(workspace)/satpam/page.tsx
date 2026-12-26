import { redirect } from "next/navigation";
import { createServerAdminClient } from "@/lib/agent-api/auth";
import { getCurrentProfile } from "@/lib/auth/profile";
import { BUDGET_TOTAL_NEURONS } from "@/lib/server/satpam";
import { SatpamToggle } from "./satpam-toggle";

export const dynamic = "force-dynamic";

function fmtTime(iso: string | null): string {
  if (!iso) return "-";
  return new Date(iso).toLocaleString("id-ID", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Makassar",
  });
}

// Halaman Owner untuk pilot Satpam + Ronda mode shadow:
// penghitung pagar, label terakhir, catatan ronda terakhir, kill switch.
export default async function SatpamPage() {
  const { profile } = await getCurrentProfile();
  if (!profile) redirect("/login");
  if (profile.role !== "owner") redirect("/dashboard");
  const admin = await createServerAdminClient();

  const state = admin
    ? (
        await admin
          .from("satpam_pilot_state")
          .select("*")
          .eq("id", 1)
          .maybeSingle()
      ).data
    : null;
  const labels = admin
    ? (
        await admin
          .from("satpam_labels")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(30)
      ).data ?? []
    : [];
  const ronda = admin
    ? (
        await admin
          .from("ronda_records")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(30)
      ).data ?? []
    : [];

  const totalNeurons = Number(state?.total_neurons ?? 0);
  const totalUsd = (totalNeurons / 1000) * 0.011;

  return (
    <main className="mx-auto w-full max-w-4xl px-6 py-8">
      <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
        Pilot Satpam + Ronda (Shadow)
      </h1>
      <p className="mt-1 text-[14px] text-[var(--text-muted)] dark:text-[var(--text-secondary)]">
        Label GLM Flash dan catatan ronda hanya dicatat. Routing tidak berubah,
        tidak ada event yang ditahan, tidak ada yang diketuk beneran.
      </p>

      <section className="mt-6 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 dark:border-[#262628] dark:bg-[var(--bg-rail)]">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-[12px] uppercase tracking-wide text-slate-500">
              Pagar total $1
            </div>
            <div className="mt-1 text-xl font-semibold text-[var(--text-primary)]">
              ${totalUsd.toFixed(4)} dari $1,00
            </div>
            <div className="text-[13px] text-slate-500">
              {totalNeurons.toLocaleString("id-ID")} dari{" "}
              {BUDGET_TOTAL_NEURONS.toLocaleString("id-ID")} Neurons, hari ini{" "}
              {Number(state?.daily_neurons ?? 0).toLocaleString("id-ID")} dari
              2.000
            </div>
            <div className="text-[13px] text-slate-500">
              Ronda terakhir: {fmtTime(state?.last_ronda_at ?? null)}
              {state?.budget_exhausted_at
                ? `, pagar habis ${fmtTime(state.budget_exhausted_at)}`
                : ""}
            </div>
          </div>
          <SatpamToggle enabled={Boolean(state?.enabled ?? true)} />
        </div>
      </section>

      <h2 className="mt-8 text-lg font-semibold text-[var(--text-primary)]">
        Label Shadow Terakhir
      </h2>
      <div className="mt-3 space-y-2">
        {labels.length === 0 && (
          <p className="text-[14px] text-slate-500">
            Belum ada label. Label pertama muncul sesudah event berikutnya.
          </p>
        )}
        {labels.map((row) => (
          <div
            key={row.id}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 dark:border-[#262628] dark:bg-[var(--bg-rail)]"
          >
            <div className="flex flex-wrap gap-2 text-[12px] text-slate-500">
              <span>{fmtTime(row.created_at)}</span>
              <span>{row.event_type}</span>
              <span>{row.channel_slug ?? "-"}</span>
              <span>{row.sender_label ?? "-"}</span>
              <span>{row.status}</span>
              {row.target_agent && <span>target: {row.target_agent}</span>}
              {row.urgency && <span>{row.urgency}</span>}
              {row.needs_wake !== null && (
                <span>{row.needs_wake ? "perlu bangun" : "tidak perlu bangun"}</span>
              )}
              <span>{Number(row.neurons)} Neurons</span>
            </div>
            <div className="mt-1 text-[14px] text-slate-800 dark:text-slate-200">
              {row.content_preview ?? "-"}
            </div>
            {(row.reason || row.error) && (
              <div className="text-[13px] text-slate-500">
                {row.reason ?? row.error}
              </div>
            )}
          </div>
        ))}
      </div>

      <h2 className="mt-8 text-lg font-semibold text-[var(--text-primary)]">
        Catatan Ronda Terakhir
      </h2>
      <div className="mt-3 space-y-2">
        {ronda.length === 0 && (
          <p className="text-[14px] text-slate-500">
            Belum ada catatan ronda. Ronda berjalan tiap 1 menit, mencatat item
            belum dibaca yang lebih tua dari 3 menit.
          </p>
        )}
        {ronda.map((row) => (
          <div
            key={row.id}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 dark:border-[#262628] dark:bg-[var(--bg-rail)]"
          >
            <div className="flex flex-wrap gap-2 text-[12px] text-slate-500">
              <span>{fmtTime(row.created_at)}</span>
              <span>ambang {row.threshold_minutes} menit</span>
              <span>{row.status}</span>
              {row.urgency && <span>{row.urgency}</span>}
            </div>
            <div className="mt-1 text-[14px] text-slate-800 dark:text-slate-200">
              {row.note}
            </div>
          </div>
        ))}
      </div>
    </main>
  );
}
