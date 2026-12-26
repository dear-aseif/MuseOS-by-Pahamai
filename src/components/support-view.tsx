"use client";

import { buttonClasses } from "@/components/ui/button";
import { useState } from "react";

export interface SupportReport {
  id: string;
  category: string;
  title: string;
  description: string;
  status: string;
  created_at: string;
  author_name?: string | null;
}

const CATEGORY_LABELS: Record<string, string> = {
  kendala: "Kendala",
  bug: "Laporan bug",
  pertanyaan: "Pertanyaan",
  saran: "Saran",
};

export function SupportView({ initialReports }: { initialReports: SupportReport[] }) {
  const [reports, setReports] = useState(initialReports);
  const [category, setCategory] = useState("kendala");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSending(true);
    setMessage(null);
    try {
      const res = await fetch("/api/support", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, title, description }),
      });
      const data = (await res.json().catch(() => null)) as {
        error?: string;
        report?: SupportReport;
      } | null;
      if (!res.ok) {
        setMessage(data?.error ?? "Laporan gagal terkirim.");
        return;
      }
      if (data?.report) setReports((prev) => [data.report as SupportReport, ...prev]);
      setTitle("");
      setDescription("");
      setMessage("Laporan terkirim. Terima kasih, kami tindak lanjuti.");
    } finally {
      setSending(false);
    }
  }

  const inputClass =
    "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-[14px] text-slate-900 outline-none focus:border-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100";

  return (
    <div className="mx-auto w-full max-w-3xl">
      <h1 className="text-[20px] font-semibold text-slate-900 dark:text-slate-100">Support</h1>
      <p className="mt-1 text-[14px] text-slate-600 dark:text-slate-400">
        Laporkan kendala, temuan bug, pertanyaan, atau saran. Untuk hal mendesak, email ke{" "}
        <a href="mailto:ask@pahamai.com" className="font-medium text-emerald-600 hover:underline dark:text-emerald-400">
          ask@pahamai.com
        </a>
        .
      </p>

      <form onSubmit={submit} className="mt-5 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900" data-testid="support-form">
        <label className="block text-[13px] font-medium text-slate-700 dark:text-slate-300">
          Jenis laporan
          <select value={category} onChange={(e) => setCategory(e.target.value)} className={`${inputClass} mt-1.5`} data-testid="support-category">
            <option value="kendala">Kendala</option>
            <option value="bug">Laporan bug</option>
            <option value="pertanyaan">Pertanyaan</option>
            <option value="saran">Saran</option>
          </select>
        </label>
        <label className="mt-4 block text-[13px] font-medium text-slate-700 dark:text-slate-300">
          Judul
          <input value={title} onChange={(e) => setTitle(e.target.value)} required minLength={3} maxLength={160} placeholder="Ringkas masalahnya" className={`${inputClass} mt-1.5`} data-testid="support-title" />
        </label>
        <label className="mt-4 block text-[13px] font-medium text-slate-700 dark:text-slate-300">
          Ceritakan detailnya
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} required minLength={3} maxLength={4000} rows={5} placeholder="Apa yang terjadi, di halaman mana, dan langkah sampai muncul masalahnya" className={`${inputClass} mt-1.5`} data-testid="support-description" />
        </label>
        {message ? <p className="mt-3 text-[13px] text-slate-600 dark:text-slate-300" data-testid="support-message">{message}</p> : null}
        <button type="submit" disabled={sending} data-testid="support-submit" className={buttonClasses("primary", "base", "base", "mt-4")}>
          {sending ? "Mengirim..." : "Kirim laporan"}
        </button>
      </form>

      <h2 className="mt-8 text-[15px] font-semibold text-slate-900 dark:text-slate-100">Laporan terakhir</h2>
      {reports.length === 0 ? (
        <p className="mt-2 text-[14px] text-slate-500 dark:text-slate-400">Belum ada laporan.</p>
      ) : (
        <ul className="mt-3 space-y-3">
          {reports.map((report) => (
            <li key={report.id} className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[12px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                  {CATEGORY_LABELS[report.category] ?? report.category}
                </span>
                <span className="text-[12px] text-slate-500 dark:text-slate-400">
                  {new Date(report.created_at).toLocaleString("id-ID", { timeZone: "Asia/Makassar" })} WITA
                  {report.author_name ? `, ${report.author_name}` : ""}
                </span>
                <span className="ml-auto text-[12px] font-medium capitalize text-slate-500 dark:text-slate-400">{report.status}</span>
              </div>
              <p className="mt-2 text-[14px] font-semibold text-slate-900 dark:text-slate-100">{report.title}</p>
              <p className="mt-1 whitespace-pre-wrap text-[14px] text-slate-600 dark:text-slate-300">{report.description}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
