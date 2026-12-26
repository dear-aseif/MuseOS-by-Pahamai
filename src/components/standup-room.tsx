"use client";

import { useEffect, useRef, useState } from "react";
import {
  standupPresenceLabel,
  standupStatusLabel,
  type StandupAgentView,
  type StandupRoomData,
} from "@/lib/standup";
import {
  createStandupTurnId,
  formatStandupDuration,
  getStandupRemainingMs,
  STANDUP_DURATION_MS,
  type StandupFloorStatus,
  type StandupTranscriptEntry,
} from "@/lib/standup-floor";
import { AgentDisplayName } from "@/components/agent-display-name";
import { StandupClosing } from "@/components/standup-closing";
import {
  formatAgentDisplayName,
  getAgentDisplayParts,
} from "@/lib/workspace/agent-display-name";
import { useStandupFloorController } from "@/components/use-standup-floor";
import { useStandupSpeech } from "@/components/use-standup-speech";
import { useStandupTranscription } from "@/components/use-standup-transcription";

interface StandupRoomProps {
  ownerName: string;
  initialData: StandupRoomData;
}

type CameraState = "off" | "requesting" | "active" | "error";

const HEALTH_STYLE: Record<
  StandupAgentView["status"],
  { dotClass: string; textClass: string }
> = {
  connected: {
    dotClass: "bg-emerald-400",
    textClass: "text-emerald-300",
  },
  idle: {
    dotClass: "bg-amber-400",
    textClass: "text-amber-200",
  },
  offline: {
    dotClass: "bg-slate-500",
    textClass: "text-slate-300",
  },
};

const FLOOR_STATUS_LABEL: Record<StandupFloorStatus, string> = {
  idle: "Semua agent diam",
  waiting: "Menunggu jawaban",
  answered: "Jawaban diterima",
  stopped: "Giliran dihentikan",
  error: "Giliran perlu diperiksa",
};

function AgentTile({
  agent,
  isSpeaking,
  isAudible,
  isQueued,
  queuePosition,
  onSelect,
  disabled,
}: {
  agent: StandupAgentView;
  isSpeaking: boolean;
  isAudible: boolean;
  isQueued: boolean;
  queuePosition: number | null;
  onSelect: () => void;
  disabled: boolean;
}) {
  const healthStyle = HEALTH_STYLE[agent.status];
  const reasonText =
    agent.reason === "token"
      ? "Token agent tidak aktif"
      : agent.reason === "tidak ada sinyal"
        ? "Belum ada sinyal"
        : null;

  const agentDisplayName = formatAgentDisplayName(agent);

  return (
    <article
      className={`relative flex aspect-video min-h-48 flex-col overflow-hidden rounded-xl border bg-slate-800 shadow-lg transition-colors ${
        isSpeaking ? "border-emerald-400 ring-2 ring-emerald-400/50" : "border-slate-700"
      }`}
      data-testid={`standup-agent-tile-${agent.slug}`}
      data-health-status={agent.status}
      data-presence-state={agent.presenceState}
      data-floor-state={isSpeaking ? "speaking" : isQueued ? "queued" : "quiet"}
      data-speaking={isAudible ? "true" : "false"}
      aria-label={`${agentDisplayName}, ${standupStatusLabel(agent.status)}${isAudible ? ", sedang bicara" : ""}`}
    >
      <div className="flex flex-1 flex-col items-center justify-center px-4 py-6 text-center">
        <div className="relative">
          <span
            className={`flex h-20 w-20 items-center justify-center rounded-full border-4 text-3xl font-bold text-white shadow-xl sm:h-24 sm:w-24 ${
              isSpeaking ? "animate-pulse border-emerald-300" : "border-white/10"
            }`}
            style={{ backgroundColor: agent.brand_color }}
            aria-hidden="true"
          >
            {getAgentDisplayParts(agent).baseName.slice(0, 1).toUpperCase()}
          </span>
          <span
            className={`absolute bottom-1 right-1 h-5 w-5 rounded-full border-4 border-slate-800 ${healthStyle.dotClass}`}
            aria-hidden="true"
          />
        </div>
        <p className="mt-3 text-xs text-slate-400">
          {isAudible
            ? "Sedang membacakan jawaban"
            : isSpeaking
              ? "Memegang lantai bicara"
              : isQueued
                ? `Antrean ${queuePosition}`
                : "Agent tanpa kamera"}
        </p>
        {agent.status === "connected" ? (
          <button
            type="button"
            onClick={onSelect}
            disabled={disabled}
            data-testid={`standup-floor-select-${agent.slug}`}
            className="mt-2 min-h-8 rounded-md border border-slate-600 bg-slate-900 px-3 text-xs font-semibold text-slate-100 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-45"
          >
            Beri giliran
          </button>
        ) : null}
      </div>

      <div className="absolute inset-x-0 bottom-0 bg-slate-950/90 px-3 py-2.5 backdrop-blur-sm">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold text-white">
              <AgentDisplayName
                agent={agent}
                platformClassName="font-normal text-slate-400"
              />
            </h3>
            <p className="truncate text-[12px] text-slate-400" title={agent.division}>
              {agent.division}
            </p>
          </div>
          <span
            className={`inline-flex shrink-0 items-center gap-1.5 text-xs font-medium ${healthStyle.textClass}`}
            data-testid={`standup-health-${agent.slug}`}
          >
            <span className={`h-2 w-2 rounded-full ${healthStyle.dotClass}`} aria-hidden="true" />
            {standupStatusLabel(agent.status)}
          </span>
        </div>
        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] text-slate-400">
          <span data-testid={`standup-presence-${agent.slug}`}>
            Operator: {standupPresenceLabel(agent.presenceState)}
          </span>
          <span>
            {reasonText ??
              (agent.lastSeenWita ? `Sinyal ${agent.lastSeenWita}` : "Sinyal tidak tersedia")}
          </span>
        </div>
      </div>
    </article>
  );
}

export function StandupRoom({ ownerName, initialData }: StandupRoomProps) {
  const [data, setData] = useState(initialData);
  const [pollError, setPollError] = useState<string | null>(null);
  const [cameraState, setCameraState] = useState<CameraState>("off");
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");
  const [startedAtMs, setStartedAtMs] = useState<number | null>(null);
  const [remainingMs, setRemainingMs] = useState(STANDUP_DURATION_MS);
  const [transcript, setTranscript] = useState<StandupTranscriptEntry[]>([]);
  const [pendingSpeechEntryIds, setPendingSpeechEntryIds] = useState<string[]>([]);
  const [question, setQuestion] = useState(
    "Apa yang sudah selesai, sedang dikerjakan, dan apa hambatannya?"
  );
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cameraRequestRef = useRef(0);

  const addTranscriptEntry = (entry: StandupTranscriptEntry) => {
    setTranscript((current) =>
      current.some((item) => item.id === entry.id) ? current : [...current, entry]
    );
  };
  const addOwnerTranscript = (text: string, source: "voice" | "typed") => {
    const cleanText = text.trim();
    if (!cleanText) return;
    addTranscriptEntry({
      id: `owner-${source}-${createStandupTurnId()}`,
      source,
      speakerName: ownerName,
      agentId: null,
      turnId: null,
      text: cleanText,
      createdAt: new Date().toISOString(),
    });
  };

  const speech = useStandupSpeech({
    agents: data.agents,
    onSettled: (entryId) => {
      setPendingSpeechEntryIds((current) => current.filter((id) => id !== entryId));
    },
  });
  const floorController = useStandupFloorController({
    agents: data.agents,
    question,
    speechPendingEntryIds: pendingSpeechEntryIds,
    onTranscript: (entry) => {
      addTranscriptEntry(entry);
      if (entry.source === "agent") {
        setPendingSpeechEntryIds((current) =>
          current.includes(entry.id) ? current : [...current, entry.id]
        );
        return speech.enqueue(entry);
      }
      return false;
    },
  });
  const transcription = useStandupTranscription({
    onTranscript: addOwnerTranscript,
  });

  useEffect(() => {
    let active = true;
    let inFlight = false;
    async function refreshRoom() {
      if (document.hidden || inFlight) return;
      inFlight = true;
      try {
        const response = await fetch("/api/standup", { cache: "no-store" });
        if (!response.ok) throw new Error("Permintaan status gagal");
        const fresh = (await response.json()) as StandupRoomData;
        if (!active || !Array.isArray(fresh.agents)) return;
        setData(fresh);
        setPollError(null);
      } catch {
        if (active) {
          setPollError("Status terbaru belum dapat dimuat. Status pada layar mungkin tertinggal.");
        }
      } finally {
        inFlight = false;
      }
    }
    const interval = setInterval(refreshRoom, 15000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    const requestCounter = cameraRequestRef;
    return () => {
      requestCounter.current += 1;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (startedAtMs === null) return;
    const updateRemaining = () => setRemainingMs(getStandupRemainingMs(startedAtMs, Date.now()));
    updateRemaining();
    const intervalId = setInterval(updateRemaining, 1000);
    return () => clearInterval(intervalId);
  }, [startedAtMs]);

  async function startCamera() {
    if (cameraState === "requesting" || streamRef.current) return;
    setCameraState("requesting");
    setCameraError(null);
    const requestId = ++cameraRequestRef.current;
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraState("error");
      setCameraError("Browser ini belum mendukung kamera lokal.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user" },
        audio: false,
      });
      if (requestId !== cameraRequestRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      if (videoRef.current) videoRef.current.srcObject = stream;
      setCameraState("active");
    } catch {
      if (requestId !== cameraRequestRef.current) return;
      setCameraState("error");
      setCameraError("Kamera belum dapat dibuka. Izinkan akses browser, lalu coba lagi.");
    }
  }

  function stopCamera() {
    cameraRequestRef.current += 1;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraState("off");
    setCameraError(null);
  }

  async function copyRoomLink() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/standup`);
      setCopyState("copied");
    } catch {
      setCopyState("error");
    }
  }

  function toggleTimer() {
    if (startedAtMs === null || remainingMs === 0) {
      setStartedAtMs(Date.now());
      setRemainingMs(STANDUP_DURATION_MS);
    } else {
      setStartedAtMs(null);
      setRemainingMs(STANDUP_DURATION_MS);
    }
  }

  const connectedCount = data.agents.filter((agent) => agent.status === "connected").length;
  const activeSpeaker = data.agents.find(
    (agent) => agent.id === floorController.floor.activeAgentId
  );
  const floor = floorController.floor;
  const speechAgentId =
    data.agents.find(
      (agent) =>
        agent.id === floor.activeAgentId &&
        transcript.some(
          (entry) => entry.id === speech.speakingEntryId && entry.agentId === agent.id
        )
    )?.id ?? null;
  const queueNames = floor.queueIds
    .filter((id) => id !== floor.activeAgentId)
    .map((id) => {
      const matched = data.agents.find((agent) => agent.id === id);
      return matched ? formatAgentDisplayName(matched) : null;
    })
    .filter((name): name is string => Boolean(name));
  const isFloorBusy =
    floor.status === "waiting" ||
    floor.status === "answered" ||
    floorController.sendingTurn;
  const signalLabel =
    floorController.signalMode === "realtime"
      ? "Sinyal langsung aktif, polling tetap berjalan"
      : floorController.signalMode === "connecting"
        ? "Mencoba sinyal langsung"
        : "Sinyal langsung belum aktif, polling berjalan";

  return (
    <div
      className="mx-auto max-w-7xl overflow-hidden rounded-2xl bg-slate-950 shadow-xl ring-1 ring-slate-800"
      data-testid="standup-room"
    >
      <header className="border-b border-slate-800 px-4 py-4 sm:px-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-bold tracking-tight text-white">Ruang Standup</h2>
              <span className="rounded-full bg-slate-800 px-2.5 py-1 text-[12px] font-medium text-slate-300">
                Owner + 4 agent
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-400">Satu ruangan untuk standup harian tim MuseOS.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-center" data-testid="standup-timer">
              <span className={`block text-xl font-bold tabular-nums ${remainingMs === 0 ? "text-amber-200" : "text-white"}`}>
                {formatStandupDuration(remainingMs)}
              </span>
              <span className="block text-[11px] text-slate-400">
                {startedAtMs === null ? "Timer 10 menit" : remainingMs === 0 ? "Waktu habis" : "Timer berjalan"}
              </span>
            </div>
            <button
              type="button"
              onClick={toggleTimer}
              data-testid="standup-timer-toggle"
              className="min-h-10 rounded-lg border border-slate-700 bg-slate-900 px-3 text-sm font-semibold text-slate-100 hover:bg-slate-800"
            >
              {startedAtMs === null || remainingMs === 0 ? "Mulai timer" : "Atur ulang"}
            </button>
            <button
              type="button"
              onClick={cameraState === "active" ? stopCamera : startCamera}
              disabled={cameraState === "requesting"}
              data-testid="standup-camera-toggle"
              className="inline-flex min-h-10 items-center justify-center rounded-lg bg-white px-4 text-sm font-semibold text-slate-950 transition-colors hover:bg-slate-200 disabled:cursor-wait disabled:opacity-60"
            >
              {cameraState === "active" ? "Matikan kamera" : cameraState === "requesting" ? "Meminta izin..." : "Nyalakan kamera"}
            </button>
            <button
              type="button"
              onClick={copyRoomLink}
              data-testid="standup-copy-link"
              className="inline-flex min-h-10 items-center justify-center rounded-lg border border-slate-700 bg-slate-900 px-4 text-sm font-semibold text-slate-100 transition-colors hover:bg-slate-800"
            >
              Salin link ruangan
            </button>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
          <span data-testid="standup-connected-count">{connectedCount} dari 4 agent terhubung</span>
          <span>Status diperbarui setiap 15 detik</span>
          <span>Polling pesan setiap 5 detik</span>
          <button
            type="button"
            onClick={() => void floorController.requestPoll()}
            className="underline decoration-slate-600 underline-offset-2 hover:text-slate-200"
            data-testid="standup-messages-refresh"
          >
            Muat ulang pesan
          </button>
          <span data-testid="standup-signal-mode">{signalLabel}</span>
          {copyState === "copied" ? <span className="text-emerald-300" role="status">Link ruangan tersalin</span> : null}
          {copyState === "error" ? <span className="text-amber-200" role="status">Salin alamat /standup dari bilah alamat browser.</span> : null}
        </div>
      </header>

      {data.error || pollError || floorController.signalError ? (
        <p className="border-b border-amber-900/60 bg-amber-950/40 px-4 py-2.5 text-xs text-amber-100 sm:px-5" role="status">
          {pollError ?? floorController.signalError ?? "Sebagian sinyal kesehatan atau kehadiran belum dapat dimuat. Agent tanpa sinyal ditandai offline."}
        </p>
      ) : null}

      <section
        aria-label="Peserta standup"
        className="grid gap-3 p-3 sm:grid-cols-2 sm:p-4 xl:grid-cols-3"
        data-testid="standup-grid"
      >
        <article
          className="relative flex aspect-video min-h-48 flex-col overflow-hidden rounded-xl border border-slate-700 bg-slate-800 shadow-lg"
          data-testid="standup-owner-tile"
          data-camera-state={cameraState}
        >
          <video
            ref={videoRef}
            autoPlay
            muted
            playsInline
            aria-label="Kamera lokal Owner"
            data-testid="standup-owner-video"
            className={`absolute inset-0 h-full w-full -scale-x-100 object-cover ${cameraState === "active" ? "block" : "hidden"}`}
          />
          {cameraState !== "active" ? (
            <div className="flex flex-1 flex-col items-center justify-center px-5 text-center">
              <span className="flex h-20 w-20 items-center justify-center rounded-full bg-slate-700 text-3xl font-bold text-white ring-4 ring-slate-600/50 sm:h-24 sm:w-24" aria-hidden="true">
                {ownerName.slice(0, 1).toUpperCase()}
              </span>
              <p className="mt-3 text-sm font-medium text-slate-200">
                {cameraState === "requesting" ? "Menunggu izin browser" : "Kamera belum aktif"}
              </p>
              <p className="mt-1 max-w-xs text-xs leading-relaxed text-slate-400">
                {cameraError ?? "Video hanya ditampilkan di browser ini."}
              </p>
            </div>
          ) : null}
          <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 bg-slate-950/90 px-3 py-2.5 backdrop-blur-sm">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="truncate text-sm font-semibold text-white">{ownerName}</h3>
                <span className="rounded bg-slate-700 px-1.5 py-0.5 text-[11px] font-semibold text-slate-200">Owner</span>
              </div>
              <p className="mt-0.5 text-[12px] text-slate-400">
                {cameraState === "active" ? "Kamera lokal aktif" : "Kamera lokal"}
              </p>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-emerald-300">
              <span className="h-2 w-2 rounded-full bg-emerald-400" aria-hidden="true" />
              Di ruangan
            </span>
          </div>
        </article>

        {data.agents.map((agent) => {
          const queuePosition = floor.queueIds.indexOf(agent.id);
          return (
            <AgentTile
              key={agent.id}
              agent={agent}
              isSpeaking={floor.activeAgentId === agent.id && floor.status === "waiting"}
              isAudible={speechAgentId === agent.id}
              isQueued={queuePosition >= 0 && floor.activeAgentId !== agent.id}
              queuePosition={queuePosition >= 0 ? queuePosition + 1 : null}
              onSelect={() => {
                setSelectedAgentId(agent.id);
                floorController.startFloor([agent.id]);
              }}
              disabled={isFloorBusy || !question.trim()}
            />
          );
        })}
      </section>

      <div className="grid gap-4 border-t border-slate-800 p-4 lg:grid-cols-3 lg:p-5">
        <section className="rounded-xl border border-slate-800 bg-slate-900 p-4" aria-labelledby="standup-floor-title">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 id="standup-floor-title" className="text-sm font-semibold text-white">Lantai bicara</h3>
              <p className="mt-1 text-xs text-slate-400">Owner memilih agent. Agent lain tetap diam.</p>
            </div>
            <span className="rounded-full bg-slate-800 px-2.5 py-1 text-xs text-slate-200" data-testid="standup-floor-status">
              {FLOOR_STATUS_LABEL[floor.status]}
            </span>
          </div>
          <label htmlFor="standup-question" className="mt-4 block text-xs font-medium text-slate-300">Pertanyaan untuk agent</label>
          <textarea
            id="standup-question"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            disabled={isFloorBusy}
            rows={3}
            maxLength={3500}
            className="mt-1.5 w-full resize-y rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-slate-500 disabled:opacity-60"
            data-testid="standup-floor-question"
          />
          <div className="mt-3 flex flex-wrap gap-2">
            <select
              aria-label="Pilih agent untuk giliran"
              value={selectedAgentId ?? ""}
              onChange={(event) => setSelectedAgentId(event.target.value || null)}
              disabled={isFloorBusy}
              className="min-h-10 min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm text-white"
              data-testid="standup-floor-agent"
            >
              <option value="">Pilih agent terhubung</option>
              {data.agents.filter((agent) => agent.status === "connected").map((agent) => (
                <option key={agent.id} value={agent.id}>{formatAgentDisplayName(agent)}</option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => {
                if (selectedAgentId) floorController.startFloor([selectedAgentId]);
              }}
              disabled={!selectedAgentId || !question.trim() || isFloorBusy}
              className="min-h-10 rounded-lg bg-white px-3 text-sm font-semibold text-slate-950 disabled:cursor-not-allowed disabled:opacity-45"
              data-testid="standup-floor-start"
            >
              Mulai giliran
            </button>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => floorController.startFloor(data.agents.filter((agent) => agent.status === "connected").map((agent) => agent.id))}
              disabled={connectedCount === 0 || !question.trim() || isFloorBusy}
              className="min-h-10 rounded-lg border border-slate-600 px-3 text-sm font-semibold text-slate-100 disabled:cursor-not-allowed disabled:opacity-45"
              data-testid="standup-floor-all"
            >
              Minta kabar semua
            </button>
            <button
              type="button"
              onClick={() => {
                speech.cancelSpeech();
                void floorController.stopFloor();
              }}
              disabled={(floorController.sendingTurn && floor.status !== "waiting") || (floor.status === "idle" && floor.queueIds.length === 0 && pendingSpeechEntryIds.length === 0)}
              className="min-h-10 rounded-lg bg-rose-600 px-3 text-sm font-semibold text-white hover:bg-rose-500 disabled:cursor-not-allowed disabled:opacity-45"
              data-testid="standup-floor-stop"
            >
              {floorController.sendingTurn ? "Memproses..." : "Stop giliran"}
            </button>
          </div>
          <div className="mt-3 min-h-12 rounded-lg bg-slate-950 px-3 py-2 text-xs leading-relaxed text-slate-300" role="status">
            {activeSpeaker ? (
              <p>
                {formatAgentDisplayName(activeSpeaker)} memegang lantai. {speechAgentId
                  ? "Jawaban sedang dibacakan."
                  : transcript.some(
                        (entry) =>
                          entry.agentId === activeSpeaker.id &&
                          pendingSpeechEntryIds.includes(entry.id)
                      )
                    ? "Jawaban diterima dan menunggu suara browser."
                    : "Menunggu jawaban lewat kanal umum."}
              </p>
            ) : null}
            {queueNames.length > 0 ? <p className="mt-1 text-slate-400">Antrean: {queueNames.join(", ")}</p> : null}
            {floor.lastError ? <p className="text-rose-300">{floor.lastError}</p> : null}
            {floor.status === "error" ? <p className="mt-1 text-slate-400">Tekan Stop untuk membatalkan giliran ini sebelum memulai lagi.</p> : null}
            {!activeSpeaker && !floor.lastError && floor.queueIds.length === 0 ? <p>Belum ada agent yang diberi giliran.</p> : null}
          </div>
        </section>

        <section className="rounded-xl border border-slate-800 bg-slate-900 p-4" aria-labelledby="standup-transcript-title">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 id="standup-transcript-title" className="text-sm font-semibold text-white">Mikrofon dan transkrip Owner</h3>
              <p className="mt-1 text-xs text-slate-400">Hasil suara bisa keliru. Periksa sebelum dipakai.</p>
            </div>
            <button
              type="button"
              onClick={transcription.microphoneState === "active" ? transcription.stopMicrophone : () => void transcription.startMicrophone()}
              disabled={!transcription.speechSupported || transcription.microphoneState === "requesting"}
              data-testid="standup-microphone-toggle"
              aria-pressed={transcription.microphoneState === "active"}
              className={`min-h-10 rounded-lg px-3 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${transcription.microphoneState === "active" ? "bg-rose-600 text-white" : "border border-slate-600 text-slate-100"}`}
            >
              {transcription.microphoneState === "requesting" ? "Meminta mikrofon..." : transcription.microphoneState === "active" ? "Matikan mikrofon" : "Nyalakan mikrofon"}
            </button>
          </div>
          {transcription.isListening ? <p className="mt-3 text-xs text-rose-300" role="status">Mendengarkan suara Owner...</p> : null}
          {transcription.microphoneError ? <p className="mt-3 text-xs text-amber-200" role="alert">{transcription.microphoneError}</p> : null}
          {!transcription.speechSupported ? <p className="mt-3 text-xs text-amber-200">Pengenal suara tidak tersedia. Gunakan kotak ketik.</p> : null}
          {transcription.interimTranscript ? <p className="mt-3 rounded-lg bg-slate-950 p-3 text-sm italic text-slate-400" data-testid="standup-interim-transcript">{transcription.interimTranscript}</p> : null}
          <form
            className="mt-3"
            onSubmit={(event) => {
              event.preventDefault();
              transcription.saveTypedTranscript();
            }}
          >
            <label htmlFor="standup-typed-transcript" className="block text-xs font-medium text-slate-300">Tambahkan lewat ketikan</label>
            <textarea
              id="standup-typed-transcript"
              value={transcription.draft}
              onChange={(event) => transcription.updateDraft(event.target.value)}
              rows={3}
              placeholder="Tulis ucapan Owner di sini..."
              className="mt-1.5 w-full resize-y rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder:text-slate-500 outline-none focus:border-slate-500"
              data-testid="standup-typed-input"
            />
            <button
              type="submit"
              disabled={!transcription.draft.trim()}
              className="mt-2 min-h-10 rounded-lg bg-white px-3 text-sm font-semibold text-slate-950 disabled:cursor-not-allowed disabled:opacity-45"
              data-testid="standup-typed-save"
            >
              Simpan ke transkrip
            </button>
          </form>
        </section>

        <section className="rounded-xl border border-slate-800 bg-slate-900 p-4" aria-labelledby="standup-agent-audio-title">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 id="standup-agent-audio-title" className="text-sm font-semibold text-white">Suara jawaban agent</h3>
              <p className="mt-1 text-xs text-slate-400">Setiap agent memakai nada dan kecepatan berbeda.</p>
            </div>
            <button
              type="button"
              onClick={speech.toggleEnabled}
              disabled={!speech.supported}
              aria-pressed={speech.enabled}
              data-testid="standup-speech-toggle"
              className="min-h-10 shrink-0 rounded-lg border border-slate-600 px-3 text-sm font-semibold text-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {speech.enabled ? "Bisukan suara" : "Aktifkan suara"}
            </button>
          </div>
          <p className="mt-3 rounded-lg bg-slate-950 p-3 text-xs leading-relaxed text-slate-300" role="status" data-testid="standup-speech-status">
            {!speech.supported
              ? "Browser ini belum mendukung suara jawaban. Transkrip tetap tersedia."
              : !speech.enabled
                ? "Suara dibisukan. Transkrip jawaban tetap tersedia."
                : speech.speechState === "speaking" && activeSpeaker
                  ? `${formatAgentDisplayName(activeSpeaker)} sedang berbicara.`
                  : "Suara siap membacakan jawaban berikutnya."}
          </p>
          {speech.error ? <p className="mt-2 text-xs text-amber-200" role="alert">{speech.error}</p> : null}
          <p className="mt-3 text-xs leading-relaxed text-slate-400">Jawaban dibacakan satu per satu. Stop giliran juga menghentikan suara.</p>
        </section>
      </div>

      <section className="border-t border-slate-800 px-4 py-4 sm:px-5" aria-labelledby="standup-transcript-list-title">
        <div className="flex items-center justify-between gap-2">
          <h3 id="standup-transcript-list-title" className="text-sm font-semibold text-white">Transkrip ruangan</h3>
          <span className="text-xs text-slate-400">{transcript.length} catatan</span>
        </div>
        {transcript.length === 0 ? (
          <p className="mt-3 rounded-lg bg-slate-900 p-4 text-sm text-slate-400" data-testid="standup-transcript-empty">
            Ucapan Owner dan jawaban agent akan tampil di sini.
          </p>
        ) : (
          <ol className="mt-3 max-h-80 space-y-2 overflow-y-auto" data-testid="standup-transcript-list" aria-live="polite">
            {transcript.map((entry) => (
              <li key={entry.id} className="rounded-lg border border-slate-800 bg-slate-900 px-3 py-2.5" data-testid={`standup-transcript-${entry.id}`} data-speaker={entry.speakerName} data-source={entry.source} data-speaking={entry.id === speech.speakingEntryId ? "true" : "false"}>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className={`font-semibold ${entry.source === "agent" ? "text-emerald-300" : "text-slate-100"}`}>{entry.speakerName}</span>
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[11px] text-slate-300">
                    {entry.source === "agent" ? "Transkrip jawaban" : entry.source === "voice" ? "Suara Owner" : "Ketikan Owner"}
                  </span>
                  <time className="text-slate-500" dateTime={entry.createdAt}>
                    {new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "Asia/Makassar" }).format(new Date(entry.createdAt))}
                  </time>
                  {entry.id === speech.speakingEntryId ? <span className="text-emerald-300">Sedang dibacakan</span> : null}
                </div>
                <p className="mt-1.5 whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-200">{entry.text}</p>
              </li>
            ))}
          </ol>
        )}
      </section>

      <StandupClosing agents={data.agents} />

      <footer className="border-t border-slate-800 px-4 py-3 text-xs leading-relaxed text-slate-400 sm:px-5">
        <p>Status agent berasal dari token API, kehadiran operator, dan aktivitas kanal. Giliran dikirim ke kanal umum. Video dan audio Owner belum dikirim ke peserta lain pada fase ini.</p>
        {data.agents.length < 4 ? <p className="mt-1 text-amber-200">Baru {data.agents.length} dari 4 agent aktif yang tersedia. Periksa data agent di Status Sistem.</p> : null}
      </footer>
    </div>
  );
}
