"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AGENT_API_SCOPES,
  type AgentApiScope,
  type AgentApiTokenView,
} from "@/lib/agent-api/tokens";
import {
  AGENT_PLATFORM_MAX_LENGTH,
  AGENT_PLATFORM_PRESETS,
  type AgentPlatformPreset,
} from "@/lib/workspace/agent-display-name";
import {
  AGENT_BRAND_COLOR_PRESETS,
  AGENT_DESCRIPTION_MAX_LENGTH,
  AGENT_DIVISION_MAX_LENGTH,
  AGENT_NAME_MAX_LENGTH,
  AGENT_SLUG_MAX_LENGTH,
  AGENT_SLUG_PATTERN,
  buildDefaultOperatorEmail,
  slugifyAgentName,
} from "@/lib/workspace/agent-registration";
import type { WorkspaceAgent } from "@/lib/workspace/data";
import type { AgentRow } from "@/types/database";
import { buttonClasses } from "@/components/ui/button";

export const ADD_AGENT_MODAL_EVENT = "museos:open-add-agent-modal";

export function openAddAgentModal(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(ADD_AGENT_MODAL_EVENT));
  }
}

// Origin instalasi ini sendiri, bukan domain maintainer: perintah curl
// berisi token asli dan tidak boleh terkirim ke server instalasi lain.
function museosApiBaseUrl(): string {
  return typeof window !== "undefined" ? window.location.origin : "";
}
const ALL_STANDARD_SCOPES: AgentApiScope[] = AGENT_API_SCOPES.map(
  (s) => s.value
);

type StepNumber = 1 | 2 | 3;
type SlugCheckStatus = "idle" | "checking" | "available" | "taken" | "invalid";
type ExpiryChoice = "30" | "90";

interface SlugCheckResult {
  slug: string;
  valid: boolean;
  available: boolean;
  reason: string | null;
  suggested_operator_email: string | null;
  email_adjusted: boolean;
}

interface CreatedAgentWithToken {
  agent: AgentRow;
  operatorEmail: string;
  operatorFullName: string;
  temporaryPassword: string;
  token: AgentApiTokenView;
  rawToken: string;
}

interface AddAgentModalProps {
  open: boolean;
  agents: WorkspaceAgent[];
  onClose: () => void;
}

async function copyTextSafe(value: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      // Lanjut ke cadangan execCommand di bawah.
    }
  }
  if (typeof document === "undefined") return false;
  try {
    const textarea = document.createElement("textarea");
    textarea.value = value;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    textarea.style.pointerEvents = "none";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function AddAgentModal({ open, agents, onClose }: AddAgentModalProps) {
  if (!open) {
    return null;
  }

  return <AddAgentModalContent agents={agents} onClose={onClose} />;
}

interface AddAgentModalContentProps {
  agents: WorkspaceAgent[];
  onClose: () => void;
}

function AddAgentModalContent({ agents, onClose }: AddAgentModalContentProps) {
  const router = useRouter();

  const existingDivisions = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const agent of agents) {
      const div = agent.division.trim();
      if (!div) continue;
      const key = div.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        list.push(div);
      }
    }
    return list;
  }, [agents]);

  const [step, setStep] = useState<StepNumber>(1);

  // Langkah 1: Identitas
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugManuallyEdited, setSlugManuallyEdited] = useState(false);
  const [platformChoice, setPlatformChoice] = useState<
    AgentPlatformPreset | "__other"
  >("Muse");
  const [customPlatform, setCustomPlatform] = useState("");
  const [divisionMode, setDivisionMode] = useState<"existing" | "new">(
    existingDivisions.length > 0 ? "existing" : "new"
  );
  const [selectedDivision, setSelectedDivision] = useState("");
  const [customDivision, setCustomDivision] = useState("");
  const [brandColor, setBrandColor] = useState(() => {
    const used = new Set(agents.map((a) => a.brand_color?.trim().toUpperCase()));
    return (
      AGENT_BRAND_COLOR_PRESETS.find((preset) => !used.has(preset.hex))?.hex ??
      AGENT_BRAND_COLOR_PRESETS[0].hex
    );
  });
  const [slugEditing, setSlugEditing] = useState(false);
  const [description, setDescription] = useState("");

  // Hasil cek slug & email operator otomatis dari server
  const [serverSlugCheck, setServerSlugCheck] = useState<{
    slug: string;
    result: SlugCheckResult | null;
    error: string | null;
  } | null>(null);

  // Langkah 2: Izin & token
  const [selectedScopes, setSelectedScopes] =
    useState<AgentApiScope[]>(ALL_STANDARD_SCOPES);
  const [expiryChoice, setExpiryChoice] = useState<ExpiryChoice>("90");
  const [tokenLabel, setTokenLabel] = useState("");
  const [tokenLabelEdited, setTokenLabelEdited] = useState(false);

  // Eksekusi & error
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [checkingBeforeNext, setCheckingBeforeNext] = useState(false);

  // Langkah 3: Pasang & buktikan
  const [created, setCreated] = useState<CreatedAgentWithToken | null>(null);
  const [tokenCopied, setTokenCopied] = useState(false);
  const [passwordCopied, setPasswordCopied] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [connectionState, setConnectionState] = useState<
    "waiting" | "connected"
  >("waiting");
  const [checkingConnection, setCheckingConnection] = useState(false);

  // Konfirmasi penutupan
  const [confirmCloseReason, setConfirmCloseReason] = useState<
    "unsaved" | "secrets" | null
  >(null);

  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const customPlatformInputRef = useRef<HTMLInputElement | null>(null);
  const customDivisionInputRef = useRef<HTMLInputElement | null>(null);
  const checkSeqRef = useRef(0);

  const trimmedSlug = slug.trim();
  const effectivePlatform =
    platformChoice === "__other" ? customPlatform.trim() : platformChoice;
  const effectiveDivision =
    divisionMode === "new" ? customDivision.trim() : selectedDivision.trim();

  const slugFormatError = useMemo(() => {
    if (!trimmedSlug) return null;
    if (trimmedSlug.length > AGENT_SLUG_MAX_LENGTH) {
      return `Slug maksimal ${AGENT_SLUG_MAX_LENGTH} karakter.`;
    }
    if (!AGENT_SLUG_PATTERN.test(trimmedSlug)) {
      return "Gunakan huruf kecil (a-z), angka (0-9), tanda hubung (-), atau garis bawah (_).";
    }
    return null;
  }, [trimmedSlug]);

  const currentServerCheck =
    trimmedSlug && serverSlugCheck?.slug === trimmedSlug
      ? serverSlugCheck
      : null;

  const slugStatus: SlugCheckStatus = !trimmedSlug
    ? "idle"
    : slugFormatError
      ? "invalid"
      : !currentServerCheck
        ? "checking"
        : currentServerCheck.error
          ? "idle"
          : !currentServerCheck.result?.valid
            ? "invalid"
            : currentServerCheck.result.available
              ? "available"
              : "taken";

  const slugStatusNote: string | null = slugFormatError
    ? slugFormatError
    : currentServerCheck?.error
      ? currentServerCheck.error
      : currentServerCheck?.result && !currentServerCheck.result.available
        ? (currentServerCheck.result.reason ?? "Slug sudah dipakai agent lain.")
        : null;

  const checkedSlug = currentServerCheck?.result ? trimmedSlug : "";
  const suggestedEmail =
    currentServerCheck?.result?.suggested_operator_email ?? "";
  const emailAdjusted = Boolean(currentServerCheck?.result?.email_adjusted);

  const displayOperatorEmail =
    suggestedEmail ||
    (trimmedSlug && !slugFormatError
      ? buildDefaultOperatorEmail(trimmedSlug)
      : "");

  const isDirty = useMemo(() => {
    if (step === 3) return false;
    return (
      step === 2 ||
      name.trim().length > 0 ||
      slug.trim().length > 0 ||
      selectedDivision.trim().length > 0 ||
      customDivision.trim().length > 0 ||
      description.trim().length > 0
    );
  }, [step, name, slug, selectedDivision, customDivision, description]);

  // Fokus otomatis ke Nama Agent saat pop-up dibuka
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      nameInputRef.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  const runSlugCheck = useCallback(
    async (targetSlug: string): Promise<SlugCheckResult | null> => {
      const clean = targetSlug.trim();
      const seq = ++checkSeqRef.current;

      if (
        !clean ||
        clean.length > AGENT_SLUG_MAX_LENGTH ||
        !AGENT_SLUG_PATTERN.test(clean)
      ) {
        return null;
      }

      try {
        const res = await fetch(
          `/api/agents/check?slug=${encodeURIComponent(clean)}`,
          { cache: "no-store" }
        );
        if (seq !== checkSeqRef.current) return null;
        if (!res.ok) {
          setServerSlugCheck({
            slug: clean,
            result: null,
            error: "Gagal memeriksa ketersediaan slug.",
          });
          return null;
        }
        const data = (await res.json()) as SlugCheckResult;
        if (seq !== checkSeqRef.current) return null;

        setServerSlugCheck({
          slug: clean,
          result: data,
          error: null,
        });
        return data;
      } catch {
        if (seq === checkSeqRef.current) {
          setServerSlugCheck({
            slug: clean,
            result: null,
            error: "Gangguan jaringan saat mengecek slug.",
          });
        }
        return null;
      }
    },
    []
  );

  // Debounce cek slug saat mengetik di Langkah 1
  useEffect(() => {
    if (step !== 1 || !trimmedSlug || slugFormatError) return;
    if (serverSlugCheck?.slug === trimmedSlug) return;

    const timer = setTimeout(() => {
      void runSlugCheck(trimmedSlug);
    }, 250);
    return () => clearTimeout(timer);
  }, [step, trimmedSlug, slugFormatError, serverSlugCheck?.slug, runSlugCheck]);

  // Polling ringan status terhubung di Langkah 3; berhenti otomatis saat terhubung atau ditutup.
  const pollConnectionOnce = useCallback(async (slugToPoll: string) => {
    setCheckingConnection(true);
    try {
      const res = await fetch(
        `/api/agents/${encodeURIComponent(slugToPoll)}/connection`,
        { cache: "no-store" }
      );
      if (!res.ok) return;
      const data = (await res.json()) as { connected?: boolean };
      if (data.connected) {
        setConnectionState("connected");
      }
    } catch {
      // Abaikan gangguan sementara pada polling
    } finally {
      setCheckingConnection(false);
    }
  }, []);

  useEffect(() => {
    if (step !== 3 || !created || connectionState === "connected") {
      return;
    }
    const agentSlug = created.agent.slug;
    let active = true;

    async function check() {
      if (!active) return;
      if (typeof document !== "undefined" && document.hidden) return;
      try {
        const res = await fetch(
          `/api/agents/${encodeURIComponent(agentSlug)}/connection`,
          { cache: "no-store" }
        );
        if (!res.ok || !active) return;
        const data = (await res.json()) as { connected?: boolean };
        if (active && data.connected) {
          setConnectionState("connected");
        }
      } catch {
        // Abaikan gangguan jaringan sementara
      }
    }

    const interval = setInterval(check, 3000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [step, created, connectionState]);

  const requestClose = useCallback(() => {
    if (submitting) return;
    if (step === 3 && created) {
      if (!tokenCopied || !passwordCopied) {
        setConfirmCloseReason("secrets");
        return;
      }
      onClose();
      return;
    }
    if (isDirty) {
      setConfirmCloseReason("unsaved");
      return;
    }
    onClose();
  }, [submitting, step, created, tokenCopied, passwordCopied, isDirty, onClose]);

  // Tutup aman via tombol Esc
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      if (confirmCloseReason) {
        setConfirmCloseReason(null);
        return;
      }
      requestClose();
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [confirmCloseReason, requestClose]);

  function handleNameChange(nextName: string) {
    setName(nextName);
    setErrorMsg(null);
    if (!slugManuallyEdited) {
      setSlug(slugifyAgentName(nextName));
    }
    if (!tokenLabelEdited) {
      const trimmed = nextName.trim();
      setTokenLabel(trimmed ? `Token utama ${trimmed}` : "");
    }
  }

  function handleSlugChange(nextSlug: string) {
    setSlug(nextSlug);
    setErrorMsg(null);
    setSlugManuallyEdited(nextSlug.trim().length > 0);
  }

  function handleSelectExistingDivision(division: string) {
    setDivisionMode("existing");
    setSelectedDivision(division);
    setErrorMsg(null);
  }

  function handleSelectNewDivisionMode() {
    setDivisionMode("new");
    setErrorMsg(null);
    requestAnimationFrame(() => {
      customDivisionInputRef.current?.focus();
    });
  }

  async function handleNextStep() {
    setErrorMsg(null);
    const cleanName = name.trim();
    const cleanSlug = trimmedSlug;
    const cleanDivision = effectiveDivision;

    if (!cleanName) {
      setErrorMsg("Nama agent wajib diisi.");
      nameInputRef.current?.focus();
      return;
    }
    if (!cleanSlug) {
      setErrorMsg("Slug agent wajib diisi.");
      return;
    }
    if (!AGENT_SLUG_PATTERN.test(cleanSlug)) {
      setErrorMsg(
        "Slug hanya boleh berisi huruf kecil, angka, tanda hubung (-), atau garis bawah (_)."
      );
      return;
    }
    if (!cleanDivision) {
      setErrorMsg("Pilih divisi atau isi nama divisi baru.");
      return;
    }
    if (!effectivePlatform) {
      setErrorMsg("Platform agent wajib diisi.");
      customPlatformInputRef.current?.focus();
      return;
    }
    if (effectivePlatform.length > AGENT_PLATFORM_MAX_LENGTH) {
      setErrorMsg(
        `Platform agent maksimal ${AGENT_PLATFORM_MAX_LENGTH} karakter.`
      );
      customPlatformInputRef.current?.focus();
      return;
    }

    // Pastikan cek ketersediaan slug sudah selesai untuk nilai terkini
    if (checkedSlug !== cleanSlug || slugStatus === "checking") {
      setCheckingBeforeNext(true);
      const checkRes = await runSlugCheck(cleanSlug);
      setCheckingBeforeNext(false);
      if (!checkRes || !checkRes.valid) {
        setErrorMsg(checkRes?.reason ?? "Format slug tidak valid.");
        return;
      }
      if (!checkRes.available) {
        setErrorMsg(`Slug @${cleanSlug} sudah dipakai agent lain.`);
        return;
      }
    } else if (slugStatus === "taken") {
      setErrorMsg(`Slug @${cleanSlug} sudah dipakai agent lain.`);
      return;
    } else if (slugStatus === "invalid") {
      setErrorMsg(slugStatusNote ?? "Format slug tidak valid.");
      return;
    }

    if (!tokenLabelEdited && !tokenLabel.trim()) {
      setTokenLabel(`Token utama ${cleanName}`);
    }
    setStep(2);
  }

  function toggleScope(scope: AgentApiScope) {
    setErrorMsg(null);
    setSelectedScopes((prev) =>
      prev.includes(scope)
        ? prev.filter((item) => item !== scope)
        : [...prev, scope]
    );
  }

  function applyStandardPreset() {
    setErrorMsg(null);
    setSelectedScopes(ALL_STANDARD_SCOPES);
  }

  async function handleCreateAgentAndToken() {
    setErrorMsg(null);

    const cleanName = name.trim();
    const cleanSlug = trimmedSlug;
    const cleanDivision = effectiveDivision;
    const cleanLabel = tokenLabel.trim() || `Token utama ${cleanName}`;

    if (selectedScopes.length === 0) {
      setErrorMsg("Aktifkan minimal satu izin untuk token pertama.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: cleanName,
          slug: cleanSlug,
          platform: effectivePlatform,
          division: cleanDivision,
          description: description.trim(),
          brand_color: brandColor,
          operator_email:
            displayOperatorEmail || buildDefaultOperatorEmail(cleanSlug),
          auto_resolve_email: true,
          token: {
            label: cleanLabel,
            scopes: selectedScopes,
            expires_in_days: Number(expiryChoice),
          },
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        agent?: AgentRow;
        operator?: { id: string; email: string; full_name: string };
        operator_email?: string;
        temporary_password?: string;
        token?: AgentApiTokenView;
        raw_token?: string;
        error?: string;
      };

      if (
        !res.ok ||
        !data.agent ||
        !data.operator_email ||
        !data.temporary_password ||
        !data.token ||
        !data.raw_token
      ) {
        setErrorMsg(data.error ?? "Gagal membuat agent dan token.");
        return;
      }

      setCreated({
        agent: data.agent,
        operatorEmail: data.operator_email,
        operatorFullName:
          data.operator?.full_name ?? `Operator ${data.agent.name}`,
        temporaryPassword: data.temporary_password,
        token: data.token,
        rawToken: data.raw_token,
      });
      setTokenCopied(false);
      setPasswordCopied(false);
      setCopiedKey(null);
      setConnectionState("waiting");
      setStep(3);

      // Segarkan sidebar dan daftar agent di belakang layar tanpa menutup pop-up.
      router.refresh();
    } catch {
      setErrorMsg("Gangguan jaringan saat membuat agent dan token.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCopyField(key: string, value: string) {
    const ok = await copyTextSafe(value);
    if (ok) {
      setCopiedKey(key);
      if (key === "token") setTokenCopied(true);
      if (key === "password") setPasswordCopied(true);
      setTimeout(() => {
        setCopiedKey((curr) => (curr === key ? null : curr));
      }, 2200);
    }
  }

  const isStandardPresetActive =
    selectedScopes.length === ALL_STANDARD_SCOPES.length;

  const stepMeta: ReadonlyArray<{ num: StepNumber; label: string }> = [
    { num: 1, label: "Identitas" },
    { num: 2, label: "Izin & Token" },
    { num: 3, label: "Pasang" },
  ];

  const stepHeading =
    step === 1
      ? {
          title: "Identitas agent",
          subtitle: "Tentukan nama, divisi, dan warna pengenal agent baru.",
        }
      : step === 2
        ? {
            title: "Izin dan token pertama",
            subtitle:
              "Semua izin standar sudah aktif. Matikan yang tidak diperlukan.",
          }
        : {
            title: "Pasang dan buktikan",
            subtitle:
              "Salin token dan kata sandi sementara, lalu uji koneksi agent.",
          };

  const authHeaderValue = created
    ? `Authorization: Bearer ${created.rawToken}`
    : "";
  const curlTestCommand = created
    ? `curl -H "Authorization: Bearer ${created.rawToken}" ${museosApiBaseUrl()}/api/agent/inbox`
    : "";

  const secretsMissingCopyText =
    !tokenCopied && !passwordCopied
      ? "Token API dan kata sandi sementara belum disalin. Keduanya hanya tampil satu kali dan tidak bisa dilihat lagi sesudah jendela ini ditutup."
      : !tokenCopied
        ? "Token API belum disalin. Token hanya tampil satu kali dan tidak bisa dilihat lagi sesudah jendela ini ditutup."
        : "Kata sandi sementara belum disalin. Kata sandi ini hanya tampil satu kali untuk akses login operator.";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 backdrop-blur-xs sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-agent-modal-title"
      data-testid="add-agent-modal"
      data-step={step}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          requestClose();
        }
      }}
    >
      <div className="relative flex max-h-[90dvh] w-full max-w-[880px] overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex min-w-0 flex-1 flex-col">
        {/* Header tenang ala Muse */}
        <div className="shrink-0 border-b border-slate-200/80 px-6 pb-4 pt-5 dark:border-slate-800 sm:px-7">
          <div className="flex items-center justify-between gap-3">
            <ol
              aria-label="Langkah pendaftaran agent"
              data-testid="add-agent-stepper"
              className="flex items-center gap-2 md:hidden"
            >
              {stepMeta.map((item, idx) => {
                const isActive = step === item.num;
                const isDone = step > item.num;
                return (
                  <li key={item.num} className="flex items-center gap-2">
                    <span
                      data-testid={`add-agent-step-indicator-${item.num}`}
                      data-state={
                        isActive ? "active" : isDone ? "done" : "upcoming"
                      }
                      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-medium transition-colors ${
                        isActive
                          ? "bg-[var(--btn-primary)] text-white"
                          : isDone
                            ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                            : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                      }`}
                    >
                      {isDone ? (
                        <svg
                          viewBox="0 0 20 20"
                          fill="currentColor"
                          className="h-3.5 w-3.5"
                          aria-hidden="true"
                        >
                          <path
                            fillRule="evenodd"
                            d="M16.704 5.29a1 1 0 010 1.42l-7.25 7.25a1 1 0 01-1.415 0l-3.25-3.25a1 1 0 111.414-1.42l2.543 2.543 6.543-6.543a1 1 0 011.415 0z"
                            clipRule="evenodd"
                          />
                        </svg>
                      ) : (
                        <span>{item.num}</span>
                      )}
                      <span className="hidden sm:inline">{item.label}</span>
                    </span>
                    {idx < stepMeta.length - 1 ? (
                      <span
                        className="h-px w-3 bg-slate-200 dark:bg-slate-700"
                        aria-hidden="true"
                      />
                    ) : null}
                  </li>
                );
              })}
            </ol>

            <button
              type="button"
              onClick={requestClose}
              disabled={submitting}
              aria-label="Tutup pop-up tambah agent"
              data-testid="add-agent-close-btn"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                className="h-4 w-4"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M6 18L18 6M6 6l12 12"
                />
              </svg>
            </button>
          </div>

          <h2
            id="add-agent-modal-title"
            className="mt-3.5 text-lg font-semibold tracking-tight text-slate-950 dark:text-slate-50"
          >
            {stepHeading.title}
          </h2>
          <p className="mt-0.5 text-[13px] text-slate-500 dark:text-slate-400">
            {stepHeading.subtitle}
          </p>
        </div>

        {/* Isi langkah */}
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4 sm:px-7">
          {errorMsg ? (
            <p
              role="alert"
              data-testid="add-agent-error"
              className="mb-4 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-[13px] font-medium text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200"
            >
              {errorMsg}
            </p>
          ) : null}

          {step === 1 ? (
            <div className="space-y-4" data-testid="add-agent-step-1">
              {/* Nama Agent */}
              <div>
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="add-agent-name"
                    className="text-[13px] font-semibold text-slate-800 dark:text-slate-200"
                  >
                    Nama Agent
                  </label>
                  <span title="Wajib diisi" aria-label="Wajib diisi" className="text-[13px] font-semibold text-rose-600 dark:text-rose-400">*</span>
                </div>
                <input
                  ref={nameInputRef}
                  id="add-agent-name"
                  data-testid="add-agent-name"
                  type="text"
                  maxLength={AGENT_NAME_MAX_LENGTH}
                  value={name}
                  onChange={(e) => handleNameChange(e.target.value)}
                  placeholder="Contoh: Raka"
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-950 outline-none transition-colors placeholder:text-slate-400 focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950/70 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-slate-400"
                />
              </div>

              {/* Slug dan email otomatis sebagai teks kecil, bisa diubah */}
              <div className="text-[12px] text-slate-500 dark:text-slate-400">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span data-testid="add-agent-slug-preview" className="font-mono font-medium text-slate-700 dark:text-slate-200">@{trimmedSlug || "nama-agent"}</span>
                  <span aria-hidden="true">·</span>
                  <span data-testid="add-agent-auto-email" className="font-mono">{displayOperatorEmail || "slug@museos.local"}</span>
                  <button type="button" data-testid="add-agent-slug-edit-btn" onClick={() => setSlugEditing((v) => !v)} className="font-medium text-slate-700 underline underline-offset-2 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white">{slugEditing ? "Selesai" : "Ubah"}</button>
                  <span data-testid="add-agent-slug-status" data-slug-status={slugStatus} className={slugStatus === "available" ? "font-medium text-emerald-700 dark:text-emerald-400" : slugStatus === "taken" || slugStatus === "invalid" ? "font-medium text-rose-600 dark:text-rose-400" : ""}>
                    {slugStatus === "checking" ? "Memeriksa ketersediaan..." : slugStatus === "available" ? "tersedia" : slugStatus === "taken" ? "sudah dipakai" : slugStatus === "invalid" ? (slugStatusNote ?? "Format slug tidak valid.") : "Slug tidak bisa diubah setelah dibuat."}
                  </span>
                </div>
                {emailAdjusted ? <p data-testid="add-agent-email-adjusted-note" className="mt-1 text-amber-700 dark:text-amber-400">Email bawaan sudah dipakai, otomatis disesuaikan.</p> : null}
                {slugEditing ? (
                  <input id="add-agent-slug" data-testid="add-agent-slug" type="text" maxLength={AGENT_SLUG_MAX_LENGTH} value={slug} onChange={(e) => handleSlugChange(e.target.value)} placeholder="raka" aria-label="Slug" className="mt-2 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm text-slate-950 outline-none placeholder:text-slate-400 focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950/70 dark:text-slate-100 dark:focus:border-slate-400" />
                ) : null}
              </div>

              {/* Platform agent */}
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold text-slate-800 dark:text-slate-200">
                    Platform
                  </span>
                  <span
                    title="Wajib diisi"
                    aria-label="Wajib diisi"
                    className="text-[13px] font-semibold text-rose-600 dark:text-rose-400"
                  >
                    *
                  </span>
                </div>
                <div
                  role="radiogroup"
                  aria-label="Platform agent"
                  data-testid="add-agent-platform-group"
                  className="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-4"
                >
                  {(
                    [
                      ...AGENT_PLATFORM_PRESETS.map((preset) => ({
                        value: preset as AgentPlatformPreset | "__other",
                        label: preset,
                        testId: `add-agent-platform-${preset.toLowerCase()}`,
                      })),
                      {
                        value: "__other" as const,
                        label: "Lainnya",
                        testId: "add-agent-platform-other",
                      },
                    ] as const
                  ).map((opt) => {
                    const active = platformChoice === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        data-testid={opt.testId}
                        onClick={() => {
                          setPlatformChoice(opt.value);
                          setErrorMsg(null);
                          if (opt.value === "__other") {
                            requestAnimationFrame(() => {
                              customPlatformInputRef.current?.focus();
                            });
                          }
                        }}
                        className={`flex h-9 items-center justify-center rounded-lg border px-2.5 text-[13px] font-medium transition-colors ${
                          active
                            ? "border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-950"
                            : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950/60 dark:text-slate-300 dark:hover:border-slate-600 dark:hover:bg-slate-800"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
                {platformChoice === "__other" ? (
                  <input
                    ref={customPlatformInputRef}
                    id="add-agent-platform-custom"
                    data-testid="add-agent-platform-custom"
                    type="text"
                    maxLength={AGENT_PLATFORM_MAX_LENGTH}
                    value={customPlatform}
                    onChange={(e) => {
                      setCustomPlatform(e.target.value);
                      setErrorMsg(null);
                    }}
                    placeholder="Contoh: Claude Code"
                    aria-label="Nama platform lainnya"
                    className="mt-2 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-950 outline-none placeholder:text-slate-400 focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950/70 dark:text-slate-100 dark:focus:border-slate-400"
                  />
                ) : null}
              </div>

              {/* Divisi dropdown dan warna pengenal satu baris */}
              <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
                <div>
                  <label htmlFor="add-agent-division-select" className="text-[13px] font-semibold text-slate-800 dark:text-slate-200">Divisi <span title="Wajib diisi" aria-label="Wajib diisi" className="text-rose-600 dark:text-rose-400">*</span></label>
                  <select id="add-agent-division-select" data-testid="add-agent-division-select" value={divisionMode === "new" ? "__new" : selectedDivision} onChange={(e) => { if (e.target.value === "__new") handleSelectNewDivisionMode(); else handleSelectExistingDivision(e.target.value); }} className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-950 outline-none focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950/70 dark:text-slate-100 dark:focus:border-slate-400">
                    <option value="" disabled>Pilih divisi</option>
                    {existingDivisions.map((div) => <option key={div} value={div}>{div}</option>)}
                    <option value="__new">+ Divisi baru</option>
                  </select>
                  {divisionMode === "new" ? (
                    <input ref={customDivisionInputRef} id="add-agent-custom-division" data-testid="add-agent-custom-division" type="text" maxLength={AGENT_DIVISION_MAX_LENGTH} value={customDivision} onChange={(e) => { setCustomDivision(e.target.value); setErrorMsg(null); }} placeholder="Contoh: Operasional dan Riset" className="mt-2 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-950 outline-none placeholder:text-slate-400 focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950/70 dark:text-slate-100 dark:focus:border-slate-400" />
                  ) : null}
                </div>
                <div>
                  <span className="text-[13px] font-semibold text-slate-800 dark:text-slate-200">Warna pengenal</span>
                  <div className="mt-2 flex items-center gap-1.5">
                    {AGENT_BRAND_COLOR_PRESETS.map((preset) => {
                      const selected = brandColor.trim().toUpperCase() === preset.hex;
                      return (
                        <button key={preset.hex} type="button" onClick={() => setBrandColor(preset.hex)} title={preset.label} aria-label={`Pilih warna ${preset.label}`} aria-pressed={selected} data-testid={`add-agent-color-swatch-${preset.hex.slice(1).toLowerCase()}`} className={`flex h-6 w-6 items-center justify-center rounded-full border-2 ${selected ? "border-slate-950 ring-2 ring-slate-900/20 dark:border-white dark:ring-white/30" : "border-transparent hover:scale-105"}`} style={{ backgroundColor: preset.hex }}>
                          {selected ? <span className="h-1.5 w-1.5 rounded-full bg-white" /> : null}
                        </button>
                      );
                    })}
                  </div>
                  <p className="mt-1.5 max-w-[220px] text-[11px] text-slate-500 dark:text-slate-400">Dipakai untuk avatar dan chip nama agent ini.</p>
                </div>
              </div>

              {/* Deskripsi peran (opsional) */}
              <div>
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="add-agent-description"
                    className="text-[13px] font-semibold text-slate-800 dark:text-slate-200"
                  >
                    Deskripsi peran
                  </label>
                  <span className="text-[12px] font-medium text-rose-600 dark:text-rose-400">
                    Wajib
                  </span>
                </div>
                <textarea
                  id="add-agent-description"
                  data-testid="add-agent-description"
                  rows={1}
                  maxLength={AGENT_DESCRIPTION_MAX_LENGTH}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Ringkasan singkat tugas utama agent ini"
                  className="mt-1 w-full resize-none rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-950 outline-none transition-colors placeholder:text-slate-400 focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950/70 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-slate-400"
                />
              </div>

            </div>
          ) : null}

          {step === 2 ? (
            <div className="space-y-4" data-testid="add-agent-step-2">
              {/* Preset Standar agent + saklar izin */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-[13px] font-semibold text-slate-800 dark:text-slate-200">
                      Izin token
                    </span>
                    <span
                      data-testid="add-agent-preset-badge"
                      className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                    >
                      {isStandardPresetActive
                        ? "Preset: Standar agent"
                        : `${selectedScopes.length} dari ${ALL_STANDARD_SCOPES.length} aktif`}
                    </span>
                  </div>
                  {!isStandardPresetActive ? (
                    <button
                      type="button"
                      onClick={applyStandardPreset}
                      data-testid="add-agent-restore-preset-btn"
                      className={buttonClasses("ghost", "sm")}
                    >
                      Aktifkan standar agent
                    </button>
                  ) : null}
                </div>

                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {AGENT_API_SCOPES.map((scope) => {
                    const checked = selectedScopes.includes(scope.value);
                    return (
                      <button
                        key={scope.value}
                        type="button"
                        role="switch"
                        aria-checked={checked}
                        onClick={() => toggleScope(scope.value)}
                        data-testid={`add-agent-scope-${scope.value}`}
                        className={`flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors ${
                          checked
                            ? "border-slate-300 bg-slate-50/90 dark:border-slate-700 dark:bg-slate-800/60"
                            : "border-slate-200/80 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/40 dark:hover:border-slate-700"
                        }`}
                      >
                        <div className="min-w-0">
                          <span className="block text-[13px] font-semibold text-slate-900 dark:text-slate-100">
                            {scope.label}
                          </span>
                          <span className="block font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            {scope.value}
                          </span>
                        </div>
                        <span
                          aria-hidden="true"
                          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                            checked
                              ? "bg-[var(--btn-primary)]"
                              : "bg-slate-200 dark:bg-slate-700"
                          }`}
                        >
                          <span
                            className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform dark:bg-slate-950 ${
                              checked ? "translate-x-6" : "translate-x-1"
                            }`}
                          />
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
              {/* Masa berlaku */}
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold text-slate-800 dark:text-slate-200">
                    Masa berlaku
                  </span>
                  <span className="text-[12px] text-slate-500 dark:text-slate-400">
                    Opsional
                  </span>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {(
                    [
                      { value: "30", label: "30 hari", id: "30" },
                      { value: "90", label: "90 hari (disarankan)", id: "90" },
                    ] as const
                  ).map((opt) => {
                    const active = expiryChoice === opt.value;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setExpiryChoice(opt.value)}
                        aria-pressed={active}
                        data-testid={`add-agent-expiry-${opt.id}`}
                        className={`flex h-9 items-center justify-center rounded-lg border px-2 text-[13px] font-medium transition-colors ${
                          active
                            ? "border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-950"
                            : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950/60 dark:text-slate-300 dark:hover:border-slate-600 dark:hover:bg-slate-800"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Label token */}
              <div>
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="add-agent-token-label"
                    className="text-[13px] font-semibold text-slate-800 dark:text-slate-200"
                  >
                    Label token
                  </label>
                  <span title="Wajib diisi" aria-label="Wajib diisi" className="text-[13px] font-semibold text-rose-600 dark:text-rose-400">*</span>
                </div>
                <input
                  id="add-agent-token-label"
                  data-testid="add-agent-token-label"
                  type="text"
                  maxLength={120}
                  value={tokenLabel}
                  onChange={(e) => {
                    setTokenLabel(e.target.value);
                    setTokenLabelEdited(true);
                  }}
                  placeholder={`Token utama ${name.trim() || "Raka"}`}
                  className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-950 outline-none transition-colors placeholder:text-slate-400 focus:border-slate-900 dark:border-slate-700 dark:bg-slate-950/70 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-slate-400"
                />
              </div>

              </div>
              {/* Ringkasan satu baris sebelum eksekusi */}
              <div
                data-testid="add-agent-summary"
                className="rounded-lg border border-slate-200/80 bg-slate-50/80 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-950/60"
              >
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-slate-800 dark:text-slate-200">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: brandColor }}
                    aria-hidden="true"
                  />
                  <span className="font-semibold">{name.trim()}</span>
                  <span className="text-slate-500 dark:text-slate-400">
                    • Agent {effectivePlatform}
                  </span>
                  <span className="font-mono text-slate-500 dark:text-slate-400">
                    @{trimmedSlug}
                  </span>
                  <span aria-hidden="true" className="text-slate-400">
                    ·
                  </span>
                  <span>{effectiveDivision}</span>
                  <span aria-hidden="true" className="text-slate-400">
                    ·
                  </span>
                  <span className="font-medium">
                    {selectedScopes.length} izin aktif
                  </span>
                </div>
                <p className="mt-1 text-[12px] text-slate-500 dark:text-slate-400">
                  Membuat identitas agent, akun operator, akses channel umum,
                  dan token API pertama dalam satu klik.
                </p>
              </div>
            </div>
          ) : null}

          {step === 3 && created ? (
            <div className="space-y-3.5" data-testid="add-agent-step-3">
              {/* Status hidup (polling ringan) tepat di atas agar langsung terlihat */}
              <div
                data-testid="add-agent-connection-status"
                data-connection-state={connectionState}
                className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 ${
                  connectionState === "connected"
                    ? "border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800/80 dark:bg-emerald-950/40 dark:text-emerald-200"
                    : "border-slate-200 bg-slate-50/80 text-slate-700 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300"
                }`}
              >
                <div className="flex items-center gap-2.5">
                  {connectionState === "connected" ? (
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
                      <svg
                        viewBox="0 0 20 20"
                        fill="currentColor"
                        className="h-4 w-4"
                        aria-hidden="true"
                      >
                        <path
                          fillRule="evenodd"
                          d="M16.704 5.29a1 1 0 010 1.42l-7.25 7.25a1 1 0 01-1.415 0l-3.25-3.25a1 1 0 111.414-1.42l2.543 2.543 6.543-6.543a1 1 0 011.415 0z"
                          clipRule="evenodd"
                        />
                      </svg>
                    </span>
                  ) : (
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full bg-amber-500"
                      aria-hidden="true"
                    />
                  )}
                  <div>
                    <p className="text-[13px] font-semibold">
                      {connectionState === "connected"
                        ? "Agent terhubung"
                        : "Menunggu agent terhubung..."}
                    </p>
                    <p className="text-[12px] opacity-80">
                      {connectionState === "connected"
                        ? "Panggilan API pertama sudah diterima MuseOS."
                        : "Berubah otomatis begitu panggilan API pertama masuk."}
                    </p>
                  </div>
                </div>

                {connectionState === "waiting" ? (
                  <button
                    type="button"
                    onClick={() => pollConnectionOnce(created.agent.slug)}
                    disabled={checkingConnection}
                    data-testid="add-agent-check-connection-btn"
                    className={buttonClasses("secondary")}
                  >
                    {checkingConnection ? "Mengecek..." : "Cek sekarang"}
                  </button>
                ) : null}
              </div>

              {/* Peringatan keamanan satu kali untuk token & kata sandi */}
              <div
                role="alert"
                className="rounded-2xl border border-amber-300/90 bg-amber-50 px-4 py-3 text-[13px] text-amber-950 dark:border-amber-700/70 dark:bg-amber-950/40 dark:text-amber-200"
              >
                <p className="font-semibold">
                  Tampil satu kali: salin token dan kata sandi sekarang
                </p>
                <p className="mt-1 text-[12px] leading-relaxed opacity-90">
                  Database hanya menyimpan hash SHA-256 token dan tidak
                  menyimpan kata sandi sementara. Sesudah jendela ini ditutup,
                  keduanya tidak dapat dilihat lagi di mana pun.
                </p>
              </div>

              {/* Kartu 1: Token API (sekali tampil) */}
              <div
                data-testid="add-agent-result-token-box"
                className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-[13px] font-semibold text-slate-900 dark:text-slate-100">
                      Token API
                    </span>
                    <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                      {created.token.label}
                    </span>
                  </div>
                  <span className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                    Tampil sekali
                  </span>
                </div>

                <code
                  data-testid="add-agent-result-token"
                  className="mt-2.5 block break-all rounded-xl border border-slate-200 bg-white px-3.5 py-3 font-mono text-[14px] font-semibold leading-snug text-slate-950 select-all dark:border-slate-800 dark:bg-slate-900 dark:text-slate-50"
                >
                  {created.rawToken}
                </code>

                <div className="mt-2.5 flex items-center justify-between gap-2">
                  <span className="text-[12px] text-slate-500 dark:text-slate-400">
                    {tokenCopied ? "Sudah disalin" : "Belum disalin"}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopyField("token", created.rawToken)}
                    data-testid="add-agent-copy-token-btn"
                    className={buttonClasses("ghost")}
                  >
                    {copiedKey === "token"
                      ? "Tersalin"
                      : tokenCopied
                        ? "Salin Ulang Token"
                        : "Salin Token"}
                  </button>
                </div>
              </div>

              {/* Kartu 2: Akun Operator (Email & Kata Sandi Sementara, sejajar token) */}
              <div
                data-testid="add-agent-result-operator-box"
                className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold text-slate-900 dark:text-slate-100">
                    Akun Operator ({created.operatorFullName})
                  </span>
                  <span className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                    Sandi tampil sekali
                  </span>
                </div>

                <div className="mt-2.5 space-y-3">
                  <div>
                    <span className="block text-[12px] font-medium text-slate-500 dark:text-slate-400">
                      Email Operator
                    </span>
                    <div className="mt-1 flex items-center gap-2">
                      <code
                        data-testid="add-agent-result-email"
                        className="block flex-1 break-all rounded-xl border border-slate-200 bg-white px-3.5 py-2 font-mono text-[13px] font-semibold text-slate-950 select-all dark:border-slate-800 dark:bg-slate-900 dark:text-slate-50"
                      >
                        {created.operatorEmail}
                      </code>
                      <button
                        type="button"
                        onClick={() =>
                          handleCopyField("email", created.operatorEmail)
                        }
                        data-testid="add-agent-copy-email-btn"
                        className={buttonClasses("secondary")}
                      >
                        {copiedKey === "email" ? "Tersalin" : "Salin Email"}
                      </button>
                    </div>
                  </div>

                  <div>
                    <span className="block text-[12px] font-medium text-slate-500 dark:text-slate-400">
                      Kata Sandi Sementara
                    </span>
                    <code
                      data-testid="add-agent-result-password"
                      className="mt-1 block break-all rounded-xl border border-slate-200 bg-white px-3.5 py-3 font-mono text-[14px] font-semibold leading-snug text-slate-950 select-all dark:border-slate-800 dark:bg-slate-900 dark:text-slate-50"
                    >
                      {created.temporaryPassword}
                    </code>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <span className="text-[12px] text-slate-500 dark:text-slate-400">
                        {passwordCopied ? "Sudah disalin" : "Belum disalin"}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          handleCopyField(
                            "password",
                            created.temporaryPassword
                          )
                        }
                        data-testid="add-agent-copy-password-btn"
                        className={buttonClasses("ghost")}
                      >
                        {copiedKey === "password"
                          ? "Tersalin"
                          : passwordCopied
                            ? "Salin Ulang Sandi"
                            : "Salin Kata Sandi"}
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Checklist pasang siap tempel */}
              <div
                data-testid="add-agent-install-checklist"
                className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-950/40"
              >
                <h3 className="text-[13px] font-semibold text-slate-900 dark:text-slate-100">
                  Panduan pasang cepat
                </h3>

                <div className="mt-3 space-y-2.5 text-[12px]">
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-900">
                    <div className="min-w-0">
                      <span className="block text-slate-500 dark:text-slate-400">
                        Alamat API
                      </span>
                      <code className="block truncate font-mono font-medium text-slate-900 dark:text-slate-100">
                        {museosApiBaseUrl()}
                      </code>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        handleCopyField("apiUrl", museosApiBaseUrl())
                      }
                      className={buttonClasses("ghost", "sm")}
                    >
                      {copiedKey === "apiUrl" ? "Tersalin" : "Salin"}
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-900">
                    <div className="min-w-0">
                      <span className="block text-slate-500 dark:text-slate-400">
                        Header otorisasi
                      </span>
                      <code className="block truncate font-mono font-medium text-slate-900 dark:text-slate-100">
                        {authHeaderValue}
                      </code>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        handleCopyField("authHeader", authHeaderValue)
                      }
                      className={buttonClasses("ghost", "sm")}
                    >
                      {copiedKey === "authHeader" ? "Tersalin" : "Salin"}
                    </button>
                  </div>

                  <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-900">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 dark:text-slate-400">
                        Uji koneksi (GET /api/agent/inbox)
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopyField("curl", curlTestCommand)}
                        data-testid="add-agent-copy-curl-btn"
                        className={buttonClasses("ghost", "sm")}
                      >
                        {copiedKey === "curl" ? "Tersalin" : "Salin perintah"}
                      </button>
                    </div>
                    <code className="mt-1.5 block break-all font-mono text-[12px] text-slate-800 select-all dark:text-slate-200">
                      {curlTestCommand}
                    </code>
                  </div>
                </div>
              </div>
            </div>
          ) : null}
        </div>

        {/* Footer dengan satu tombol utama pill */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-slate-200/80 px-6 py-3 dark:border-slate-800 sm:px-7">
          {step === 1 ? (
            <>
              <button
                type="button"
                onClick={requestClose}
                data-testid="add-agent-cancel-btn"
                className={buttonClasses("ghost")}
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => void handleNextStep()}
                disabled={checkingBeforeNext}
                data-testid="add-agent-next-btn"
                className={buttonClasses("primary")}
              >
                {checkingBeforeNext ? "Memeriksa..." : "Lanjut"}
              </button>
            </>
          ) : step === 2 ? (
            <>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg(null);
                    setStep(1);
                  }}
                  disabled={submitting}
                  data-testid="add-agent-back-btn"
                  className={buttonClasses("secondary")}
                >
                  Kembali
                </button>
                <button
                  type="button"
                  onClick={requestClose}
                  disabled={submitting}
                  data-testid="add-agent-cancel-btn"
                  className={buttonClasses("ghost")}
                >
                  Batal
                </button>
              </div>
              <button
                type="button"
                onClick={() => void handleCreateAgentAndToken()}
                disabled={submitting}
                data-testid="add-agent-create-btn"
                className={buttonClasses("primary")}
              >
                {submitting ? "Membuat..." : "Buat Agent & Token"}
              </button>
            </>
          ) : (
            <>
              <span className="text-[12px] text-slate-500 dark:text-slate-400">
                {tokenCopied && passwordCopied
                  ? "Token dan kata sandi sudah disalin."
                  : "Salin token dan kata sandi sebelum menutup."}
              </span>
              <button
                type="button"
                onClick={requestClose}
                data-testid="add-agent-done-btn"
                className={buttonClasses("secondary")}
              >
                Selesai
              </button>
            </>
          )}
        </div>

        </div>
        <aside className="hidden w-[180px] shrink-0 border-l border-slate-200/80 bg-slate-50/70 px-5 py-6 dark:border-slate-800 dark:bg-slate-950/50 md:block" aria-label="Langkah pendaftaran agent">
          <ol className="space-y-4" data-testid="add-agent-step-rail">
            {stepMeta.map((item) => {
              const isActive = step === item.num;
              const isDone = step > item.num;
              return (
                <li key={item.num} className="flex items-center gap-2.5 text-[13px]">
                  <span data-state={isActive ? "active" : isDone ? "done" : "upcoming"} className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold ${isActive ? "bg-[var(--btn-primary)] text-white" : isDone ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300" : "bg-slate-200 text-slate-500 dark:bg-slate-800 dark:text-slate-400"}`}>{isDone ? "✓" : item.num}</span>
                  <span className={isActive ? "font-semibold text-slate-950 dark:text-white" : "text-slate-500 dark:text-slate-400"}>{item.label}</span>
                </li>
              );
            })}
          </ol>
        </aside>

        {/* Lapisan konfirmasi penutupan di dalam modal */}
        {confirmCloseReason ? (
          <div
            data-testid="add-agent-close-confirm"
            className="absolute inset-0 z-10 flex items-center justify-center bg-black/45 p-5 backdrop-blur-xs"
          >
            <div className="w-full max-w-sm rounded-3xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
              <h3 className="text-base font-semibold text-slate-950 dark:text-slate-50">
                {confirmCloseReason === "secrets"
                  ? "Tutup sebelum menyalin?"
                  : "Batalkan pendaftaran?"}
              </h3>
              <p className="mt-2 text-[13px] leading-relaxed text-slate-600 dark:text-slate-400">
                {confirmCloseReason === "secrets"
                  ? secretsMissingCopyText
                  : "Data yang sudah diisi di formulir ini akan hilang."}
              </p>
              <div className="mt-5 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmCloseReason(null)}
                  data-testid="add-agent-cancel-close-btn"
                  className={buttonClasses("primary")}
                >
                  {confirmCloseReason === "secrets"
                    ? "Kembali salin"
                    : "Lanjut mengisi"}
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  data-testid="add-agent-confirm-close-btn"
                  className={buttonClasses("secondary-destructive")}
                >
                  {confirmCloseReason === "secrets"
                    ? "Tutup tanpa salin"
                    : "Ya, batalkan"}
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
