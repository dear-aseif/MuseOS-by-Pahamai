"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  CALENDAR_EVENT_CATEGORIES,
  calendarCategoryLabel,
  type CalendarData,
  type CalendarEventCategory,
  type CalendarEventItem,
  type CalendarTaskDueItem,
} from "@/lib/workspace/calendar";
import { AgentDisplayName } from "@/components/agent-display-name";
import { formatActorDisplayName } from "@/lib/workspace/agent-display-name";
import { buttonClasses } from "@/components/ui/button";
import { StatusChip, TaskStatusChip } from "@/components/ui/status-chip";

interface SharedCalendarProps {
  initialData: CalendarData;
  currentUserId: string;
  isOwner: boolean;
}

const MONTH_NAMES_ID = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];

const MONTH_SHORT_ID = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "Mei",
  "Jun",
  "Jul",
  "Agu",
  "Sep",
  "Okt",
  "Nov",
  "Des",
];

const DAY_NAMES_ID = [
  "Minggu",
  "Senin",
  "Selasa",
  "Rabu",
  "Kamis",
  "Jumat",
  "Sabtu",
];

const WEEKDAY_HEADERS = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];

function parseYmd(ymd: string): { year: number; month: number; day: number } {
  const [y, m, d] = ymd.split("-").map(Number);
  return {
    year: Number.isFinite(y) ? y : 2026,
    month: Number.isFinite(m) ? m : 1,
    day: Number.isFinite(d) ? d : 1,
  };
}

function toYmd(year: number, month: number, day: number): string {
  const mm = String(month).padStart(2, "0");
  const dd = String(day).padStart(2, "0");
  return `${year}-${mm}-${dd}`;
}

function formatShortDateId(ymd: string): string {
  const { year, month, day } = parseYmd(ymd);
  const mon = MONTH_SHORT_ID[month - 1] ?? "";
  return `${day} ${mon} ${year}`;
}

function formatLongDateId(ymd: string): string {
  const { year, month, day } = parseYmd(ymd);
  const dt = new Date(Date.UTC(year, month - 1, day));
  const dayName = DAY_NAMES_ID[dt.getUTCDay()] ?? "";
  const monthName = MONTH_NAMES_ID[month - 1] ?? "";
  return `${dayName}, ${day} ${monthName} ${year}`;
}

function categoryBadgeStyle(category: CalendarEventCategory): string {
  switch (category) {
    case "content":
      return "border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-800/70 dark:bg-violet-950/50 dark:text-violet-300";
    case "maintenance":
      return "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-300";
    case "other":
      return "border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-800 dark:bg-slate-800 dark:text-slate-300";
  }
}

function categoryChipStyle(category: CalendarEventCategory): string {
  switch (category) {
    case "content":
      return "bg-violet-100 text-violet-800 border-violet-200 dark:bg-violet-950/70 dark:text-violet-300 dark:border-violet-800/70";
    case "maintenance":
      return "bg-amber-100 text-amber-900 border-amber-200 dark:bg-amber-950/70 dark:text-amber-200 dark:border-amber-800/70";
    case "other":
      return "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-800";
  }
}

function sortEvents(list: CalendarEventItem[]): CalendarEventItem[] {
  return [...list].sort((a, b) => {
    if (a.event_date !== b.event_date) {
      return a.event_date.localeCompare(b.event_date);
    }
    const ta = a.event_time ?? "99:99";
    const tb = b.event_time ?? "99:99";
    if (ta !== tb) return ta.localeCompare(tb);
    return a.title.localeCompare(b.title);
  });
}

interface GridCell {
  ymd: string;
  dayNumber: number;
  inCurrentMonth: boolean;
}

function buildMonthGrid(year: number, month: number): GridCell[] {
  const firstDayUtc = new Date(Date.UTC(year, month - 1, 1));
  const firstDowMon0 = (firstDayUtc.getUTCDay() + 6) % 7; // Senin = 0 .. Minggu = 6
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();

  const prevMonthYear = month === 1 ? year - 1 : year;
  const prevMonth = month === 1 ? 12 : month - 1;
  const daysInPrevMonth = new Date(
    Date.UTC(prevMonthYear, prevMonth, 0)
  ).getUTCDate();

  const cells: GridCell[] = [];

  for (let i = firstDowMon0 - 1; i >= 0; i--) {
    const dayNum = daysInPrevMonth - i;
    cells.push({
      ymd: toYmd(prevMonthYear, prevMonth, dayNum),
      dayNumber: dayNum,
      inCurrentMonth: false,
    });
  }

  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({
      ymd: toYmd(year, month, d),
      dayNumber: d,
      inCurrentMonth: true,
    });
  }

  const nextMonthYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  const remainder = cells.length % 7;
  if (remainder !== 0) {
    const needed = 7 - remainder;
    for (let d = 1; d <= needed; d++) {
      cells.push({
        ymd: toYmd(nextMonthYear, nextMonth, d),
        dayNumber: d,
        inCurrentMonth: false,
      });
    }
  }

  return cells;
}

type UpcomingEntry =
  | {
      kind: "task";
      sortDate: string;
      sortTime: string;
      task: CalendarTaskDueItem;
    }
  | {
      kind: "event";
      sortDate: string;
      sortTime: string;
      event: CalendarEventItem;
    };

export function SharedCalendar({
  initialData,
  currentUserId,
  isOwner,
}: SharedCalendarProps) {
  const searchParams = useSearchParams();
  const selectedEventId = searchParams.get("event");
  const todayWita = initialData.todayWita;
  const todayParts = parseYmd(todayWita);

  const [viewYear, setViewYear] = useState(todayParts.year);
  const [viewMonth, setViewMonth] = useState(todayParts.month);
  const [selectedDate, setSelectedDate] = useState(todayWita);
  const [mobileTab, setMobileTab] = useState<"month" | "upcoming">("month");

  const [events, setEvents] = useState<CalendarEventItem[]>(initialData.events);
  const tasks = initialData.tasks;
  const projects = initialData.projects;

  const selectedEvent = useMemo(
    () =>
      selectedEventId
        ? (events.find((ev) => ev.id === selectedEventId) ?? null)
        : null,
    [events, selectedEventId]
  );

  const [lastSyncedEventId, setLastSyncedEventId] = useState<string | null>(
    null
  );
  if (selectedEvent && selectedEvent.id !== lastSyncedEventId) {
    const p = parseYmd(selectedEvent.event_date);
    setLastSyncedEventId(selectedEvent.id);
    setViewYear(p.year);
    setViewMonth(p.month);
    setSelectedDate(selectedEvent.event_date);
    setMobileTab("month");
  }

  const [modalOpen, setModalOpen] = useState(false);
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [formTitle, setFormTitle] = useState("");
  const [formDate, setFormDate] = useState(todayWita);
  const [formTime, setFormTime] = useState("");
  const [formCategory, setFormCategory] =
    useState<CalendarEventCategory>("content");
  const [formDescription, setFormDescription] = useState("");
  const [formProjectId, setFormProjectId] = useState("");
  const [formRecurrence, setFormRecurrence] = useState<"none" | "daily" | "weekly" | "monthly">("none");
  const [formScope, setFormScope] = useState<"specific" | "all">("specific");
  const [formAgentIds, setFormAgentIds] = useState<string[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const gridCells = useMemo(
    () => buildMonthGrid(viewYear, viewMonth),
    [viewYear, viewMonth]
  );

  const tasksByDate = useMemo(() => {
    const map = new Map<string, CalendarTaskDueItem[]>();
    for (const t of tasks) {
      const list = map.get(t.due_date) ?? [];
      list.push(t);
      map.set(t.due_date, list);
    }
    return map;
  }, [tasks]);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEventItem[]>();
    for (const ev of events) {
      const list = map.get(ev.event_date) ?? [];
      list.push(ev);
      map.set(ev.event_date, list);
    }
    return map;
  }, [events]);

  const overdueTasks = useMemo(
    () => tasks.filter((t) => t.is_overdue),
    [tasks]
  );

  const upcomingEntries = useMemo<UpcomingEntry[]>(() => {
    const entries: UpcomingEntry[] = [];
    for (const t of tasks) {
      if (t.due_date >= todayWita) {
        entries.push({
          kind: "task",
          sortDate: t.due_date,
          sortTime: "23:59",
          task: t,
        });
      }
    }
    for (const ev of events) {
      if (ev.event_date >= todayWita) {
        entries.push({
          kind: "event",
          sortDate: ev.event_date,
          sortTime: ev.event_time ?? "23:58",
          event: ev,
        });
      }
    }
    entries.sort((a, b) => {
      if (a.sortDate !== b.sortDate) {
        return a.sortDate.localeCompare(b.sortDate);
      }
      if (a.sortTime !== b.sortTime) {
        return a.sortTime.localeCompare(b.sortTime);
      }
      const titleA = a.kind === "task" ? a.task.title : a.event.title;
      const titleB = b.kind === "task" ? b.task.title : b.event.title;
      return titleA.localeCompare(titleB);
    });
    return entries;
  }, [tasks, events, todayWita]);

  const selectedDayTasks = tasksByDate.get(selectedDate) ?? [];
  const selectedDayEvents = eventsByDate.get(selectedDate) ?? [];

  function canManageEvent(ev: CalendarEventItem): boolean {
    return isOwner || ev.created_by === currentUserId;
  }

  function goToPrevMonth() {
    if (viewMonth === 1) {
      setViewYear((y) => y - 1);
      setViewMonth(12);
    } else {
      setViewMonth((m) => m - 1);
    }
  }

  function goToNextMonth() {
    if (viewMonth === 12) {
      setViewYear((y) => y + 1);
      setViewMonth(1);
    } else {
      setViewMonth((m) => m + 1);
    }
  }

  function goToToday() {
    setViewYear(todayParts.year);
    setViewMonth(todayParts.month);
    setSelectedDate(todayWita);
  }

  function openCreateModal(prefillDate?: string) {
    setEditingEventId(null);
    setFormTitle("");
    setFormDate(prefillDate ?? selectedDate);
    setFormTime("");
    setFormCategory("content");
    setFormDescription("");
    setFormProjectId("");
    setFormRecurrence("none");
    setFormScope("specific");
    setFormAgentIds([]);
    setFormError(null);
    setModalOpen(true);
  }

  function openEditModal(ev: CalendarEventItem) {
    setEditingEventId(ev.id);
    setFormTitle(ev.title);
    setFormDate(ev.event_date);
    setFormTime(ev.event_time ?? "");
    setFormCategory(ev.category);
    setFormDescription(ev.description ?? "");
    setFormProjectId(ev.project_id ?? "");
    setFormRecurrence("none");
    setFormError(null);
    setModalOpen(true);
  }

  async function handleSaveEvent(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    const trimmedTitle = formTitle.trim();
    if (!trimmedTitle) {
      setFormError("Judul acara wajib diisi.");
      return;
    }
    if (!formDate) {
      setFormError("Tanggal acara wajib diisi.");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        title: trimmedTitle,
        event_date: formDate,
        event_time: formTime.trim() || null,
        category: formCategory,
        description: formDescription.trim() || null,
        project_id: formProjectId || null,
        recurrence:
          !editingEventId && formRecurrence !== "none"
            ? { type: formRecurrence, assignee_scope: formScope, agent_ids: formAgentIds }
            : null,
      };

      const url = editingEventId
        ? `/api/calendar/${editingEventId}`
        : "/api/calendar";
      const method = editingEventId ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const body = (await res.json()) as {
        event?: CalendarEventItem;
        routine?: { id: string; title: string };
        error?: string;
      };

      if (res.ok && body.routine) {
        setModalOpen(false);
        setFeedback(
          `Acara berulang "${body.routine.title}" dibuat sebagai rutinitas. Kelola di halaman Rutinitas, tenggat tugasnya tampil di kalender ini.`
        );
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("museos:templates-updated"));
        }
        return;
      }

      if (!res.ok || !body.event) {
        setFormError(body.error ?? "Gagal menyimpan acara.");
        return;
      }

      const saved = body.event;
      setEvents((prev) => {
        if (editingEventId) {
          return sortEvents(
            prev.map((item) => (item.id === saved.id ? saved : item))
          );
        }
        return sortEvents([...prev, saved]);
      });

      const savedParts = parseYmd(saved.event_date);
      setViewYear(savedParts.year);
      setViewMonth(savedParts.month);
      setSelectedDate(saved.event_date);
      setModalOpen(false);
      setFeedback(
        editingEventId
          ? "Acara berhasil diperbarui."
          : "Acara berhasil ditambahkan ke kalender."
      );
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("museos:calendar-updated"));
      }
    } catch {
      setFormError("Terjadi gangguan jaringan saat menyimpan acara.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteEvent(eventId: string) {
    setDeletingId(eventId);
    setFeedback(null);
    try {
      const res = await fetch(`/api/calendar/${eventId}`, {
        method: "DELETE",
      });
      const body = (await res.json()) as { deleted?: boolean; error?: string };
      if (!res.ok) {
        setFeedback(body.error ?? "Gagal menghapus acara.");
        return;
      }
      setEvents((prev) => prev.filter((item) => item.id !== eventId));
      setConfirmDeleteId(null);
      setFeedback("Acara berhasil dihapus.");
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("museos:calendar-updated"));
      }
    } catch {
      setFeedback("Terjadi gangguan jaringan saat menghapus acara.");
    } finally {
      setDeletingId(null);
    }
  }

  const currentMonthLabel = `${MONTH_NAMES_ID[viewMonth - 1]} ${viewYear}`;

  return (
    <div className="w-full space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:flex-row sm:items-center sm:justify-between sm:p-5 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h1 className="text-lg font-bold text-slate-950 sm:text-xl dark:text-slate-50">
            Kalender Bersama
          </h1>
          <p className="mt-0.5 text-xs text-slate-600 sm:text-sm dark:text-slate-400">
            Tenggat tugas proyek dan jadwal bersama tim dalam zona waktu WITA
            (Asia/Makassar).
          </p>
        </div>

        <button
          type="button"
          onClick={() => openCreateModal()}
          data-testid="calendar-add-event-btn"
          className={buttonClasses("primary", "base", "base", "shrink-0")}
        >
          + Tambah Acara
        </button>
      </div>

      {feedback ? (
        <div
          role="status"
          data-testid="calendar-feedback"
          className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-300"
        >
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-semibold text-emerald-900 hover:underline dark:text-emerald-200"
          >
            Tutup
          </button>
        </div>
      ) : null}

      {/* Rincian acara terpilih dari sidebar Kalender */}
      {selectedEvent ? (
        <section
          data-testid="calendar-selected-event-detail"
          data-event-id={selectedEvent.id}
          className="rounded-2xl border border-slate-900/20 bg-white p-4 shadow-xs sm:p-5 dark:border-slate-700 dark:bg-slate-900"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="text-[12px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Detail Acara Terpilih
              </p>
              <h2 className="mt-0.5 text-base font-bold text-slate-950 dark:text-slate-50">
                {selectedEvent.title}
              </h2>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                {formatLongDateId(selectedEvent.event_date)}
                {selectedEvent.event_time
                  ? ` · ${selectedEvent.event_time} WITA`
                  : ""}
                {" · "}
                {calendarCategoryLabel(selectedEvent.category)}
                {selectedEvent.project
                  ? ` · Proyek: ${selectedEvent.project.name}`
                  : ""}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {canManageEvent(selectedEvent) ? (
                <button
                  type="button"
                  onClick={() => openEditModal(selectedEvent)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  Sunting
                </button>
              ) : null}
              <Link
                href="/calendar"
                className="text-xs font-semibold text-slate-700 hover:text-slate-950 hover:underline dark:text-slate-300 dark:hover:text-white"
              >
                Tutup rincian
              </Link>
            </div>
          </div>
          {selectedEvent.description ? (
            <p className="mt-2 whitespace-pre-line text-xs text-slate-700 dark:text-slate-300">
              {selectedEvent.description}
            </p>
          ) : null}
        </section>
      ) : null}

      {/* Mobile View Switcher */}
      <div
        className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-white p-1.5 lg:hidden dark:border-slate-800 dark:bg-slate-900"
        role="tablist"
        aria-label="Pilih tampilan kalender"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === "month"}
          data-testid="calendar-tab-month"
          onClick={() => setMobileTab("month")}
          className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${
            mobileTab === "month"
              ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950"
              : "text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          }`}
        >
          Tampilan Bulan
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === "upcoming"}
          data-testid="calendar-tab-upcoming"
          onClick={() => setMobileTab("upcoming")}
          className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${
            mobileTab === "upcoming"
              ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950"
              : "text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          }`}
        >
          Mendatang ({upcomingEntries.length + overdueTasks.length})
        </button>
      </div>

      {/* Main Layout */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Month Grid + Selected Day Details */}
        <div
          className={`space-y-5 lg:col-span-8 ${
            mobileTab === "month" ? "block" : "hidden lg:block"
          }`}
        >
          {/* Month Grid */}
          <section
            aria-label="Tampilan bulan"
            data-testid="calendar-month-grid"
            className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={goToPrevMonth}
                  data-testid="calendar-prev-month"
                  aria-label="Bulan sebelumnya"
                  className="inline-flex h-9 items-center justify-center rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  Sebelumnya
                </button>
                <button
                  type="button"
                  onClick={goToToday}
                  data-testid="calendar-today-btn"
                  className="inline-flex h-9 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  Hari Ini
                </button>
                <button
                  type="button"
                  onClick={goToNextMonth}
                  data-testid="calendar-next-month"
                  aria-label="Bulan berikutnya"
                  className="inline-flex h-9 items-center justify-center rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  Berikutnya
                </button>
              </div>

              <h2
                data-testid="calendar-month-label"
                className="text-base font-bold text-slate-950 sm:text-lg dark:text-slate-50"
              >
                {currentMonthLabel}
              </h2>
            </div>

            {/* Legend */}
            <div className="mb-3 flex flex-wrap items-center gap-3 text-[12px] text-slate-600 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-rose-500" />
                Lewat tenggat
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-sky-500" />
                Tenggat tugas
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-violet-500" />
                Konten
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
                Pemeliharaan
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-slate-400" />
                Lainnya
              </span>
            </div>

            {/* Weekday Header */}
            <div className="grid grid-cols-7 gap-1 text-center text-[12px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              {WEEKDAY_HEADERS.map((day) => (
                <div key={day} className="py-1.5">
                  {day}
                </div>
              ))}
            </div>

            {/* Date Cells */}
            <div className="grid grid-cols-7 gap-1">
              {gridCells.map((cell) => {
                const cellTasks = tasksByDate.get(cell.ymd) ?? [];
                const cellEvents = eventsByDate.get(cell.ymd) ?? [];
                const isToday = cell.ymd === todayWita;
                const isSelected = cell.ymd === selectedDate;
                const hasOverdue = cellTasks.some((t) => t.is_overdue);
                const totalItems = cellTasks.length + cellEvents.length;

                return (
                  <button
                    key={cell.ymd}
                    type="button"
                    data-testid={`calendar-cell-${cell.ymd}`}
                    onClick={() => {
                      setSelectedDate(cell.ymd);
                      if (!cell.inCurrentMonth) {
                        const p = parseYmd(cell.ymd);
                        setViewYear(p.year);
                        setViewMonth(p.month);
                      }
                    }}
                    className={`flex min-h-20 flex-col items-stretch rounded-xl border p-1.5 text-left transition sm:min-h-24 ${
                      isSelected
                        ? "border-slate-900 bg-slate-50 ring-1 ring-slate-900 dark:border-slate-100 dark:bg-slate-800/70 dark:ring-slate-100"
                        : hasOverdue
                          ? "border-rose-200 bg-rose-50/40 hover:border-rose-300 dark:border-rose-800/70 dark:bg-rose-950/35 dark:hover:border-rose-600"
                          : cell.inCurrentMonth
                            ? "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-600 dark:hover:bg-slate-800/70"
                            : "border-slate-100 bg-slate-50/40 text-slate-400 hover:border-slate-200 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-400 dark:hover:border-slate-700"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold ${
                          isToday
                            ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950"
                            : cell.inCurrentMonth
                              ? "text-slate-800 dark:text-slate-200"
                              : "text-slate-400 dark:text-slate-400"
                        }`}
                      >
                        {cell.dayNumber}
                      </span>
                      {hasOverdue ? (
                        <span
                          title="Ada tugas lewat tenggat"
                          className="inline-flex h-4 items-center rounded-full bg-rose-600 px-1 text-[11px] font-bold text-white"
                        >
                          !
                        </span>
                      ) : null}
                    </div>

                    <div className="mt-1 space-y-1 overflow-hidden">
                      {cellTasks.slice(0, 2).map((t) => (
                        <span
                          key={t.id}
                          className={`block truncate rounded border px-1 py-0.5 text-[11px] font-medium leading-tight ${
                            t.is_overdue || t.is_urgent
                              ? "border-rose-300 bg-rose-100 font-semibold text-rose-800 dark:border-rose-700/80 dark:bg-rose-950/70 dark:text-rose-200"
                              : t.status === "done"
                                ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-300"
                                : "border-sky-200 bg-sky-50 text-sky-900 dark:border-sky-800/70 dark:bg-sky-950/50 dark:text-sky-200"
                          }`}
                        >
                          {t.is_urgent ? "[Urgen] " : ""}
                          {t.title}
                        </span>
                      ))}
                      {cellEvents
                        .slice(0, Math.max(0, 3 - Math.min(cellTasks.length, 2)))
                        .map((ev) => (
                          <span
                            key={ev.id}
                            className={`block truncate rounded border px-1 py-0.5 text-[11px] font-medium leading-tight ${categoryChipStyle(ev.category)}`}
                          >
                            {ev.title}
                          </span>
                        ))}
                      {totalItems > 3 ? (
                        <span className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          +{totalItems - 3} lagi
                        </span>
                      ) : null}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Selected Day Details */}
          <section
            aria-label="Rincian tanggal terpilih"
            data-testid="calendar-day-details"
            className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
              <div>
                <p className="text-[12px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Rincian Tanggal
                </p>
                <h2
                  data-testid="calendar-selected-date-label"
                  className="text-base font-bold text-slate-950 dark:text-slate-50"
                >
                  {formatLongDateId(selectedDate)}
                  {selectedDate === todayWita ? " (Hari Ini)" : ""}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => openCreateModal(selectedDate)}
                className="inline-flex h-8 items-center justify-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                + Acara di Tanggal Ini
              </button>
            </div>

            {selectedDayTasks.length === 0 && selectedDayEvents.length === 0 ? (
              <p
                data-testid="calendar-day-empty"
                className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-6 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400"
              >
                Belum ada tenggat tugas atau acara bersama pada tanggal ini.
              </p>
            ) : (
              <div className="space-y-3">
                {selectedDayTasks.map((task) => (
                  <div
                    key={task.id}
                    data-testid={`day-task-${task.id}`}
                    className={`rounded-xl border p-3.5 transition ${
                      task.is_overdue
                        ? "border-rose-300 bg-rose-50/70 dark:border-rose-700/80 dark:bg-rose-950/45"
                        : "border-slate-200 bg-slate-50/40 dark:border-slate-800 dark:bg-slate-800/40"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <span className="rounded-full bg-sky-100 px-2 py-0.5 font-semibold text-sky-800 dark:bg-sky-950/70 dark:text-sky-300">
                          Tenggat Tugas
                        </span>
                        {task.is_urgent ? (
                          <StatusChip tone="danger" testId="calendar-urgent-badge">Urgen</StatusChip>
                        ) : null}
                        {task.is_overdue ? (
                          <StatusChip tone="danger" testId="overdue-badge">Lewat Tenggat</StatusChip>
                        ) : null}
                        <TaskStatusChip status={task.status} />
                        {task.agent ? (
                          <span
                            className="agent-brand-pill inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold"
                            style={{ "--agent-color": task.agent.brand_color } as React.CSSProperties}
                          >
                            <span
                              className="h-1.5 w-1.5 rounded-full"
                              style={{ backgroundColor: task.agent.brand_color }}
                            />
                            <AgentDisplayName
                              agent={task.agent}
                              platformClassName="font-normal opacity-75"
                            />
                          </span>
                        ) : null}
                      </div>
                      <Link
                        href={task.href}
                        data-testid={`day-task-link-${task.id}`}
                        className="text-xs font-semibold text-slate-900 underline-offset-2 hover:underline dark:text-slate-100"
                      >
                        Buka Detail Tugas
                      </Link>
                    </div>
                    <Link
                      href={task.href}
                      className="mt-1.5 block text-sm font-bold text-slate-950 hover:underline dark:text-slate-50"
                    >
                      {task.title}
                    </Link>
                    <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                      Proyek: {task.project_name}
                    </p>
                  </div>
                ))}

                {selectedDayEvents.map((ev) => (
                  <div
                    key={ev.id}
                    data-testid={`day-event-${ev.id}`}
                    className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <span
                          className={`rounded-full border px-2 py-0.5 font-semibold ${categoryBadgeStyle(ev.category)}`}
                        >
                          {calendarCategoryLabel(ev.category)}
                        </span>
                        {ev.event_time ? (
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                            {ev.event_time} WITA
                          </span>
                        ) : null}
                        {ev.project ? (
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                            Proyek: {ev.project.name}
                          </span>
                        ) : null}
                      </div>

                      {canManageEvent(ev) ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(ev)}
                            data-testid={`edit-event-${ev.id}`}
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                          >
                            Sunting
                          </button>
                          {confirmDeleteId === ev.id ? (
                            <>
                              <button
                                type="button"
                                disabled={deletingId === ev.id}
                                onClick={() => handleDeleteEvent(ev.id)}
                                data-testid={`confirm-delete-event-${ev.id}`}
                                className="rounded-lg bg-rose-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                              >
                                {deletingId === ev.id
                                  ? "Menghapus..."
                                  : "Ya, Hapus"}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400 dark:hover:bg-slate-800"
                              >
                                Batal
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(ev.id)}
                              data-testid={`delete-event-${ev.id}`}
                              className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-300 dark:hover:bg-rose-900/60"
                            >
                              Hapus
                            </button>
                          )}
                        </div>
                      ) : null}
                    </div>

                    <h3 className="mt-1.5 text-sm font-bold text-slate-950 dark:text-slate-50">
                      {ev.title}
                    </h3>
                    {ev.description ? (
                      <p className="mt-1 whitespace-pre-line text-xs text-slate-600 dark:text-slate-400">
                        {ev.description}
                      </p>
                    ) : null}
                    <p className="mt-1.5 text-[12px] text-slate-500 dark:text-slate-400">
                      Dibuat oleh{" "}
                      {formatActorDisplayName({
                        agent: ev.author_agent,
                        user: ev.author_user,
                        fallback: "Anggota",
                      })}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Right: Overdue + Upcoming List */}
        <aside
          aria-label="Daftar mendatang dan lewat tenggat"
          data-testid="calendar-upcoming-panel"
          className={`space-y-4 lg:col-span-4 ${
            mobileTab === "upcoming" ? "block" : "hidden lg:block"
          }`}
        >
          {/* Overdue Section */}
          {overdueTasks.length > 0 ? (
            <section
              aria-label="Tugas lewat tenggat"
              data-testid="calendar-overdue-section"
              className="rounded-2xl border-2 border-rose-300 bg-rose-50/70 p-4 shadow-xs dark:border-rose-700/80 dark:bg-rose-950/45"
            >
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-rose-900 dark:text-rose-200">
                  Lewat Tenggat
                </h2>
                <span className="inline-flex min-w-6 items-center justify-center rounded-full bg-rose-600 px-2 py-0.5 text-xs font-bold text-white">
                  {overdueTasks.length}
                </span>
              </div>
              <div className="space-y-2.5">
                {overdueTasks.map((task) => (
                  <Link
                    key={task.id}
                    href={task.href}
                    data-testid={`overdue-task-${task.id}`}
                    className="block rounded-xl border border-rose-200 bg-white p-3 transition hover:border-rose-400 dark:border-rose-800/70 dark:bg-slate-900 dark:hover:border-rose-500"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex flex-wrap items-center gap-1">
                        <StatusChip tone="danger">Lewat Tenggat</StatusChip>
                        {task.is_urgent ? (
                          <StatusChip tone="danger" testId="calendar-urgent-badge">Urgen</StatusChip>
                        ) : null}
                      </div>
                      <span className="text-[12px] font-semibold text-rose-700 dark:text-rose-300">
                        {formatShortDateId(task.due_date)}
                      </span>
                    </div>
                    <p className="mt-1.5 text-sm font-bold text-slate-950 dark:text-slate-50">
                      {task.title}
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[12px] text-slate-600 dark:text-slate-400">
                      <span>{task.project_name}</span>
                      {task.agent ? (
                        <span
                          className="agent-brand-pill rounded-full px-1.5 py-0.5 font-semibold"
                          style={{ "--agent-color": task.agent.brand_color } as React.CSSProperties}
                        >
                          <AgentDisplayName
                            agent={task.agent}
                            platformClassName="font-normal opacity-75"
                          />
                        </span>
                      ) : null}
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          ) : null}

          {/* Upcoming Section */}
          <section
            aria-label="Daftar mendatang"
            data-testid="calendar-upcoming-section"
            className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="mb-3 flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5 dark:border-slate-800">
              <div>
                <h2 className="text-sm font-bold text-slate-950 dark:text-slate-50">Mendatang</h2>
                <p className="text-[12px] text-slate-500 dark:text-slate-400">
                  Mulai hari ini ({formatShortDateId(todayWita)} WITA)
                </p>
              </div>
              <span className="inline-flex min-w-6 items-center justify-center rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                {upcomingEntries.length}
              </span>
            </div>

            {upcomingEntries.length === 0 ? (
              <p
                data-testid="calendar-upcoming-empty"
                className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-3 py-6 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400"
              >
                Belum ada tenggat tugas atau acara mendatang.
              </p>
            ) : (
              <div className="space-y-2.5">
                {upcomingEntries.map((entry) => {
                  if (entry.kind === "task") {
                    const task = entry.task;
                    return (
                      <Link
                        key={`task-${task.id}`}
                        href={task.href}
                        data-testid={`upcoming-task-${task.id}`}
                        data-sort-date={task.due_date}
                        className="block rounded-xl border border-slate-200 bg-slate-50/40 p-3 transition hover:border-slate-300 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-800/40 dark:hover:border-slate-600 dark:hover:bg-slate-800"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-800 dark:bg-sky-950/70 dark:text-sky-300">
                              Tenggat Tugas
                            </span>
                            {task.is_urgent ? (
                              <StatusChip tone="danger" testId="calendar-urgent-badge">Urgen</StatusChip>
                            ) : null}
                          </div>
                          <span className="text-[12px] font-semibold text-slate-600 dark:text-slate-400">
                            {formatShortDateId(task.due_date)}
                          </span>
                        </div>
                        <p className="mt-1 text-sm font-bold text-slate-950 dark:text-slate-50">
                          {task.title}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[12px] text-slate-600 dark:text-slate-400">
                          <span>{task.project_name}</span>
                          {task.agent ? (
                            <span
                              className="agent-brand-pill rounded-full px-1.5 py-0.5 font-semibold"
                              style={{ "--agent-color": task.agent.brand_color } as React.CSSProperties}
                            >
                              <AgentDisplayName
                                agent={task.agent}
                                platformClassName="font-normal opacity-75"
                              />
                            </span>
                          ) : null}
                        </div>
                      </Link>
                    );
                  }

                  const ev = entry.event;
                  return (
                    <div
                      key={`event-${ev.id}`}
                      data-testid={`upcoming-event-${ev.id}`}
                      data-sort-date={ev.event_date}
                      className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${categoryBadgeStyle(ev.category)}`}
                        >
                          {calendarCategoryLabel(ev.category)}
                        </span>
                        <span className="text-[12px] font-semibold text-slate-600 dark:text-slate-400">
                          {formatShortDateId(ev.event_date)}
                          {ev.event_time ? `, ${ev.event_time} WITA` : ""}
                        </span>
                      </div>
                      <p className="mt-1 text-sm font-bold text-slate-950 dark:text-slate-50">
                        {ev.title}
                      </p>
                      {ev.description ? (
                        <p className="mt-0.5 line-clamp-2 text-xs text-slate-600 dark:text-slate-400">
                          {ev.description}
                        </p>
                      ) : null}
                      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[12px] text-slate-500 dark:text-slate-400">
                        <span>
                          {formatActorDisplayName({
                            agent: ev.author_agent,
                            user: ev.author_user,
                            fallback: "Anggota",
                          })}
                          {ev.project ? ` / ${ev.project.name}` : ""}
                        </span>
                        {canManageEvent(ev) ? (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => openEditModal(ev)}
                              className="font-semibold text-slate-700 hover:underline dark:text-slate-300"
                            >
                              Sunting
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedDate(ev.event_date);
                                const p = parseYmd(ev.event_date);
                                setViewYear(p.year);
                                setViewMonth(p.month);
                                setConfirmDeleteId(ev.id);
                                setMobileTab("month");
                              }}
                              className="font-semibold text-rose-700 hover:underline dark:text-rose-300"
                            >
                              Hapus
                            </button>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </aside>
      </div>

      {/* Create / Edit Event Modal */}
      {modalOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={editingEventId ? "Sunting acara" : "Tambah acara bersama"}
          data-testid="calendar-event-modal"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-4 flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-slate-950 dark:text-slate-50">
                {editingEventId ? "Sunting Acara Bersama" : "Tambah Acara Bersama"}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              >
                Tutup
              </button>
            </div>

            {formError ? (
              <div
                role="alert"
                data-testid="calendar-form-error"
                className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-300"
              >
                {formError}
              </div>
            ) : null}

            <form onSubmit={handleSaveEvent} className="space-y-3.5">
              <div>
                <label
                  htmlFor="cal-event-title"
                  className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Judul Acara
                </label>
                <input
                  id="cal-event-title"
                  type="text"
                  required
                  maxLength={200}
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder="Mis. Jadwal publikasi konten mingguan"
                  data-testid="calendar-form-title"
                  className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:border-slate-400"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="cal-event-date"
                    className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Tanggal (WITA)
                  </label>
                  <input
                    id="cal-event-date"
                    type="date"
                    required
                    value={formDate}
                    onChange={(e) => setFormDate(e.target.value)}
                    data-testid="calendar-form-date"
                    className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:border-slate-400"
                  />
                </div>
                <div>
                  <label
                    htmlFor="cal-event-time"
                    className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Jam (WITA, opsional)
                  </label>
                  <input
                    id="cal-event-time"
                    type="time"
                    value={formTime}
                    onChange={(e) => setFormTime(e.target.value)}
                    data-testid="calendar-form-time"
                    className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:border-slate-400"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="cal-event-category"
                    className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Kategori
                  </label>
                  <select
                    id="cal-event-category"
                    value={formCategory}
                    onChange={(e) =>
                      setFormCategory(e.target.value as CalendarEventCategory)
                    }
                    data-testid="calendar-form-category"
                    className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:border-slate-400"
                  >
                    {CALENDAR_EVENT_CATEGORIES.map((cat) => (
                      <option key={cat.value} value={cat.value}>
                        {cat.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="cal-event-project"
                    className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Proyek Terkait (opsional)
                  </label>
                  <select
                    id="cal-event-project"
                    value={formProjectId}
                    onChange={(e) => setFormProjectId(e.target.value)}
                    data-testid="calendar-form-project"
                    className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:border-slate-400"
                  >
                    <option value="">Tidak terkait proyek</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {!editingEventId ? (
                <div className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                  <label
                    htmlFor="cal-event-recurrence"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Pengulangan
                  </label>
                  <select
                    id="cal-event-recurrence"
                    value={formRecurrence}
                    onChange={(e) => setFormRecurrence(e.target.value as typeof formRecurrence)}
                    data-testid="calendar-form-recurrence"
                    className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:border-slate-400"
                  >
                    <option value="none">Tidak berulang (acara sekali)</option>
                    <option value="daily">Berulang harian (jadi rutinitas)</option>
                    <option value="weekly">Berulang mingguan (jadi rutinitas)</option>
                    <option value="monthly">Berulang bulanan (jadi rutinitas)</option>
                  </select>
                  {formRecurrence !== "none" ? (
                    <>
                      <p className="text-[12px] text-slate-500 dark:text-slate-400">
                        Acara berulang dibuat sebagai rutinitas pada proyek terkait, mulai tanggal acara ini.
                      </p>
                      <select
                        value={formScope}
                        onChange={(e) => setFormScope(e.target.value as typeof formScope)}
                        data-testid="calendar-form-scope"
                        className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-slate-900 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:border-slate-400"
                      >
                        <option value="specific">Agent tertentu</option>
                        <option value="all">Semua agent proyek</option>
                      </select>
                      {formScope === "specific" ? (
                        <div className="flex flex-wrap gap-1.5" data-testid="calendar-form-agents">
                          {(projects.find((p) => p.id === formProjectId)?.member_agents ?? []).map((a) => {
                            const checked = formAgentIds.includes(a.id);
                            return (
                              <label
                                key={a.id}
                                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${checked ? "border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-950" : "border-slate-300 text-slate-700 dark:border-slate-700 dark:text-slate-300"}`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={(e) =>
                                    setFormAgentIds((prev) =>
                                      e.target.checked ? [...prev, a.id] : prev.filter((id) => id !== a.id)
                                    )
                                  }
                                  className="h-3.5 w-3.5"
                                />
                                {a.name}
                              </label>
                            );
                          })}
                        </div>
                      ) : null}
                    </>
                  ) : null}
                </div>
              ) : null}

              <div>
                <label
                  htmlFor="cal-event-description"
                  className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Keterangan (opsional)
                </label>
                <textarea
                  id="cal-event-description"
                  rows={3}
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  placeholder="Catatan singkat terkait jadwal ini"
                  data-testid="calendar-form-description"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:border-slate-400"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="h-10 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  data-testid="calendar-form-submit"
                  className={buttonClasses("primary", "base", "base")}
                >
                  {saving
                    ? "Menyimpan..."
                    : editingEventId
                      ? "Simpan Perubahan"
                      : "Simpan Acara"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
