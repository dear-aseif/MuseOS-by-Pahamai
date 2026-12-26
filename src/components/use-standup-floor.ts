import { useCallback, useEffect, useRef, useState } from "react";
import {
  createInitialStandupFloor,
  createStandupTurnId,
  getStandupReply,
  isStandupOwnerFloorMessage,
  mergeStandupMessages,
  readStandupTurnId,
  shouldRetryStandupPoll,
  STANDUP_MESSAGE_POLL_MS,
  type StandupFloor,
  type StandupMessagePayload,
  type StandupTranscriptEntry,
} from "@/lib/standup-floor";
import {
  subscribeStandupRealtime,
  type StandupSignalMode,
} from "@/lib/standup-realtime";
import type { ChatMessage } from "@/lib/workspace/messages";

interface StandupFloorControllerOptions {
  agents: Array<{ id: string; name: string; status: string }>;
  question: string;
  onTranscript: (entry: StandupTranscriptEntry) => boolean;
  speechPendingEntryIds?: string[];
}

export function useStandupFloorController({
  agents,
  question,
  onTranscript,
  speechPendingEntryIds = [],
}: StandupFloorControllerOptions) {
  const [floor, setFloor] = useState<StandupFloor>(createInitialStandupFloor);
  const [signalMode, setSignalMode] = useState<StandupSignalMode>("connecting");
  const [signalError, setSignalError] = useState<string | null>(null);
  const [sendingTurn, setSendingTurn] = useState(false);
  const sendingTurnRef = useRef(false);
  const pollingBlockedRef = useRef(false);
  const mountedRef = useRef(true);
  const floorRef = useRef(floor);
  const questionRef = useRef(question);
  const agentsRef = useRef(agents);
  const transcriptCallbackRef = useRef(onTranscript);
  const messagesRef = useRef<ChatMessage[]>([]);
  const cursorRef = useRef<string | null>(null);
  const requestPollRef = useRef<() => Promise<void>>(async () => {});
  const pollSequenceRef = useRef(0);
  const stopRequestedRef = useRef(false);
  const pendingStopRef = useRef<string | null>(null);
  const speechPendingRef = useRef(new Set<string>());
  const previousSpeechPendingRef = useRef(new Set<string>());

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  useEffect(() => {
    floorRef.current = floor;
  }, [floor]);
  useEffect(() => {
    questionRef.current = question;
  }, [question]);
  useEffect(() => {
    agentsRef.current = agents;
  }, [agents]);
  useEffect(() => {
    transcriptCallbackRef.current = onTranscript;
  }, [onTranscript]);
  const updateFloor = useCallback((next: StandupFloor) => {
    floorRef.current = next;
    if (mountedRef.current) setFloor(next);
  }, []);

  useEffect(() => {
    const nextPending = new Set(speechPendingEntryIds);
    const previousPending = previousSpeechPendingRef.current;
    previousSpeechPendingRef.current = nextPending;
    speechPendingRef.current = nextPending;
    const current = floorRef.current;
    if (
      current.status === "waiting" &&
      current.activeTurnId === null &&
      current.activeAgentId &&
      previousPending.size > 0 &&
      nextPending.size === 0
    ) {
      updateFloor({ ...current, status: "answered" });
    }
  }, [speechPendingEntryIds, updateFloor]);

  const updateSending = useCallback((sending: boolean) => {
    sendingTurnRef.current = sending;
    if (mountedRef.current) setSendingTurn(sending);
  }, []);

  const updateSignalError = useCallback((message: string | null) => {
    if (mountedRef.current) setSignalError(message);
  }, []);

  const processMessages = useCallback(
    (incoming: ChatMessage[]) => {
      const merged = mergeStandupMessages(messagesRef.current, incoming);
      messagesRef.current = merged.messages;
      const lastMessage = merged.messages[merged.messages.length - 1];
      const lastTimestamp = lastMessage ? Date.parse(lastMessage.created_at) : NaN;
      if (Number.isFinite(lastTimestamp)) {
        cursorRef.current = new Date(lastTimestamp - 1).toISOString();
      }

      for (const message of merged.added) {
        if (message.sender_agent_id) {
          const entry = getStandupReply(message, floorRef.current);
          if (!entry) continue;
          const current = floorRef.current;
          const holdForSpeech =
            transcriptCallbackRef.current(entry) === true ||
            speechPendingRef.current.has(entry.id);
          updateFloor({
            ...current,
            status: holdForSpeech ? "waiting" : "answered",
            activeAgentId: holdForSpeech ? current.activeAgentId : null,
            queueIds:
              holdForSpeech && current.queueIds.length > 1
                ? current.queueIds
                : [],
            activeTurnId: null,
            requestCreatedAt: null,
            lastError: null,
          });
          continue;
        }

        const turnId = readStandupTurnId(message.content);
        const current = floorRef.current;
        if (
          turnId &&
          turnId === current.activeTurnId &&
          current.status === "waiting" &&
          isStandupOwnerFloorMessage(message, turnId)
        ) {
          updateFloor({
            ...current,
            status: "stopped",
            activeAgentId: null,
            activeTurnId: null,
            requestCreatedAt: null,
          });
        }
      }
    },
    [updateFloor]
  );

  const requestPoll = useCallback(async () => {
    const requestId = ++pollSequenceRef.current;
    const after = cursorRef.current;
    const query = after ? `?after=${encodeURIComponent(after)}` : "";
    try {
      const response = await fetch(`/api/standup/messages${query}`, {
        cache: "no-store",
      });
      const payload = (await response.json().catch(() => ({}))) as StandupMessagePayload;
      if (requestId !== pollSequenceRef.current) return;
      if (!response.ok) {
        if (!shouldRetryStandupPoll(response.status)) pollingBlockedRef.current = true;
        updateSignalError(
          shouldRetryStandupPoll(response.status)
            ? payload.error ?? "Jawaban terbaru belum dapat dimuat."
            : "Sesi ruangan berakhir. Muat ulang setelah masuk kembali."
        );
        return;
      }
      processMessages(payload.messages ?? []);
      updateSignalError(null);
    } catch {
      updateSignalError(
        "Jawaban terbaru belum dapat dimuat. Polling akan mencoba lagi."
      );
    }
  }, [processMessages, updateSignalError]);

  useEffect(() => {
    requestPollRef.current = requestPoll;
  }, [requestPoll]);

  useEffect(() => {
    let active = true;
    let inFlight = false;
    const poll = async () => {
      if (!active || inFlight || document.hidden || pollingBlockedRef.current) return;
      inFlight = true;
      try {
        await requestPollRef.current();
      } finally {
        inFlight = false;
      }
    };
    const intervalId = setInterval(() => void poll(), STANDUP_MESSAGE_POLL_MS);
    const realtimeCleanup = subscribeStandupRealtime({
      onModeChange: (mode) => {
        if (!active) return;
        if (mountedRef.current) setSignalMode(mode);
      },
      onMessage: () => void poll(),
    });
    void poll();

    return () => {
      active = false;
      clearInterval(intervalId);
      realtimeCleanup();
    };
  }, []);

  const sendTurnMessage = useCallback(
    async (body: Record<string, string>) => {
      const response = await fetch("/api/standup/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        message?: ChatMessage;
        error?: string;
      };
      if (!response.ok || !payload.message) {
        throw new Error(payload.error ?? "Pesan lantai bicara gagal dikirim.");
      }
      processMessages([payload.message]);
      return payload.message;
    },
    [processMessages]
  );

  const sendStop = useCallback(async (turnId: string) => {
    updateSending(true);
    try {
      await sendTurnMessage({ action: "stop", turn_id: turnId });
      pendingStopRef.current = null;
      void requestPollRef.current();
    } catch {
      pendingStopRef.current = turnId;
      updateSignalError(
        "Giliran ditutup di ruangan, tetapi pesan Stop belum terkirim. Tekan Stop giliran untuk mencoba lagi."
      );
    } finally {
      updateSending(false);
    }
  }, [sendTurnMessage, updateSending, updateSignalError]);

  const dispatchNext = useCallback(
    async (queueIds: string[]) => {
      if (stopRequestedRef.current) return;
      const activeAgentId = queueIds[0];
      const agent = agentsRef.current.find((item) => item.id === activeAgentId);
      if (!agent) {
        updateFloor({
          ...createInitialStandupFloor(),
          status: "error",
          lastError: "Agent dalam antrean sudah tidak tersedia.",
        });
        return;
      }
      const turnId = createStandupTurnId();
      updateFloor({
        status: "waiting",
        queueIds,
        activeAgentId,
        activeTurnId: turnId,
        requestCreatedAt: null,
        lastError: null,
      });
      updateSending(true);
      let sentMessage: ChatMessage | null = null;
      try {
        sentMessage = await sendTurnMessage({
          action: "start",
          turn_id: turnId,
          agent_id: agent.id,
          agent_name: agent.name,
          question: questionRef.current,
        });
      } catch (error) {
        if (floorRef.current.activeTurnId === turnId) {
          updateFloor({
            ...floorRef.current,
            status: "error",
            lastError:
              error instanceof Error
                ? `${error.message} Tekan Stop untuk membatalkan sebelum mencoba lagi.`
              : "Pengiriman giliran belum pasti. Tekan Stop untuk membatalkan sebelum mencoba lagi.",
          });
        }
      }

      if (sentMessage && floorRef.current.activeTurnId === turnId) {
        const currentFloor = {
          ...floorRef.current,
          requestCreatedAt: sentMessage.created_at,
        };
        const reply = messagesRef.current.find(
          (message) =>
            message.id !== sentMessage!.id &&
            getStandupReply(message, currentFloor)
        );
        const entry = reply ? getStandupReply(reply, currentFloor) : null;
        if (entry) {
          const holdForSpeech =
            transcriptCallbackRef.current(entry) === true ||
            speechPendingRef.current.has(entry.id);
          updateFloor({
            ...currentFloor,
            status: holdForSpeech ? "waiting" : "answered",
            activeAgentId: holdForSpeech ? currentFloor.activeAgentId : null,
            queueIds:
              holdForSpeech && currentFloor.queueIds.length > 1
                ? currentFloor.queueIds
                : [],
            activeTurnId: null,
            requestCreatedAt: null,
          });
        } else {
          updateFloor(currentFloor);
        }
      }

      if (stopRequestedRef.current && pendingStopRef.current === turnId) {
        await sendStop(turnId);
      }
      updateSending(false);
    },
    [sendStop, sendTurnMessage, updateFloor, updateSending]
  );

  const startFloor = useCallback(
    (agentIds: string[]) => {
      stopRequestedRef.current = false;
      if (
        floorRef.current.status !== "idle" ||
        pendingStopRef.current !== null ||
        sendingTurnRef.current ||
        !questionRef.current.trim()
      ) {
        return;
      }
      const eligibleIds = new Set(
        agentsRef.current
          .filter((agent) => agent.status === "connected")
          .map((agent) => agent.id)
      );
      const queueIds = agentIds.filter(
        (id, index) => eligibleIds.has(id) && agentIds.indexOf(id) === index
      );
      if (queueIds.length === 0) {
        updateFloor({
          ...createInitialStandupFloor(),
          status: "error",
          lastError: "Pilih agent yang terhubung terlebih dahulu.",
        });
        return;
      }
      void dispatchNext(queueIds);
    },
    [dispatchNext, updateFloor]
  );

  const stopFloor = useCallback(async () => {
    if (sendingTurnRef.current && pendingStopRef.current !== null && floorRef.current.activeTurnId !== null) return;
    const current = floorRef.current;
    if (pendingStopRef.current && !current.activeTurnId) {
      await sendStop(pendingStopRef.current);
      return;
    }
    if (current.status === "answered") {
      updateFloor({ ...current, status: "idle", queueIds: [] });
      return;
    }
    if (!current.activeTurnId) {
      updateFloor(createInitialStandupFloor());
      return;
    }
    const turnId = current.activeTurnId;
    pendingStopRef.current = turnId;
    const startRequestPending =
      sendingTurnRef.current && current.requestCreatedAt === null;
    stopRequestedRef.current = true;
    updateFloor({
      ...current,
      status: "stopped",
      queueIds: [],
      activeAgentId: null,
      activeTurnId: null,
      requestCreatedAt: null,
      lastError: null,
    });
    if (startRequestPending) return;
    await sendStop(turnId);
  }, [sendStop, updateFloor]);

  useEffect(() => {
    if (floor.status !== "answered") return;
    const timeoutId = setTimeout(() => {
      const current = floorRef.current;
      if (current.status !== "answered") return;
      const remaining = current.activeAgentId
        ? current.queueIds.filter((id) => id !== current.activeAgentId)
        : current.queueIds;
      if (remaining.length > 0) {
        void dispatchNext(remaining);
      } else {
        updateFloor({ ...current, status: "idle", queueIds: [] });
      }
    }, 2000);
    return () => clearTimeout(timeoutId);
  }, [dispatchNext, floor.status, updateFloor]);

  return {
    floor,
    signalMode,
    signalError,
    sendingTurn,
    startFloor,
    stopFloor,
    requestPoll,
  };
}
