"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { StandupTranscriptEntry } from "@/lib/standup-floor";
import {
  getStandupVoiceProfile,
  getStandupSpeechTimeoutMs,
  selectStandupVoice,
} from "@/lib/standup-speech";

export type StandupSpeechState = "idle" | "speaking";

interface StandupSpeechAgent {
  id: string;
  slug: string;
}

interface StandupSpeechOptions {
  agents: StandupSpeechAgent[];
  onSettled: (entryId: string) => void;
}

const subscribeNoop = () => () => {};
const getClientSpeechSupport = () =>
  typeof window !== "undefined" &&
  "speechSynthesis" in window &&
  window.speechSynthesis !== null &&
  typeof window.speechSynthesis !== "undefined" &&
  typeof window.SpeechSynthesisUtterance === "function";
const getServerSpeechSupport = () => false;

export function useStandupSpeech({
  agents,
  onSettled,
}: StandupSpeechOptions) {
  const [enabled, setEnabled] = useState(true);
  const [speechState, setSpeechState] = useState<StandupSpeechState>("idle");
  const [speakingEntryId, setSpeakingEntryId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const supported = useSyncExternalStore(
    subscribeNoop,
    getClientSpeechSupport,
    getServerSpeechSupport
  );
  const queueRef = useRef<StandupTranscriptEntry[]>([]);
  const currentRef = useRef<StandupTranscriptEntry | null>(null);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const agentsRef = useRef(agents);
  const enabledRef = useRef(enabled);
  const mountedRef = useRef(false);
  const onSettledRef = useRef(onSettled);
  const startNextRef = useRef<() => void>(() => {});

  useEffect(() => {
    agentsRef.current = agents;
  }, [agents]);
  useEffect(() => {
    onSettledRef.current = onSettled;
  }, [onSettled]);

  const settleCurrent = useCallback(() => {
    if (timeoutRef.current !== null) clearTimeout(timeoutRef.current);
    timeoutRef.current = null;
    const current = currentRef.current;
    const utterance = utteranceRef.current;
    currentRef.current = null;
    utteranceRef.current = null;
    if (utterance) {
      utterance.onstart = null;
      utterance.onend = null;
      utterance.onerror = null;
    }
    if (mountedRef.current) setSpeakingEntryId(null);
    if (current) onSettledRef.current(current.id);
  }, []);

  const startNext = useCallback(() => {
    if (!mountedRef.current || currentRef.current) return;
    if (!enabledRef.current || !getClientSpeechSupport()) {
      const pending = queueRef.current.splice(0);
      for (const entry of pending) onSettledRef.current(entry.id);
      if (mountedRef.current) setSpeechState("idle");
      return;
    }

    const entry = queueRef.current.shift();
    if (!entry) {
      if (mountedRef.current) setSpeechState("idle");
      return;
    }

    const agent = agentsRef.current.find((item) => item.id === entry.agentId);
    if (!agent) {
      onSettledRef.current(entry.id);
      startNextRef.current();
      return;
    }

    try {
      const utterance = new SpeechSynthesisUtterance(entry.text);
      const profile = getStandupVoiceProfile(agent.slug);
      utterance.lang = "id-ID";
      utterance.pitch = profile.pitch;
      utterance.rate = profile.rate;
      const voice = selectStandupVoice(window.speechSynthesis.getVoices());
      if (voice) utterance.voice = voice;
      currentRef.current = entry;
      utteranceRef.current = utterance;
      if (mountedRef.current) {
        setError(null);
        setSpeechState("speaking");
        setSpeakingEntryId(entry.id);
      }
      utterance.onstart = () => {
        if (currentRef.current?.id !== entry.id || !mountedRef.current) return;
        setSpeechState("speaking");
        setSpeakingEntryId(entry.id);
      };
      utterance.onend = () => {
        if (currentRef.current?.id !== entry.id) return;
        settleCurrent();
        startNextRef.current();
      };
      utterance.onerror = () => {
        if (currentRef.current?.id !== entry.id) return;
        if (mountedRef.current) {
          setError("Suara jawaban tidak dapat diputar. Transkrip tetap tersedia.");
        }
        settleCurrent();
        startNextRef.current();
      };
      window.speechSynthesis.speak(utterance);
      timeoutRef.current = setTimeout(() => {
        if (currentRef.current?.id !== entry.id) return;
        if (mountedRef.current) {
          setError("Suara jawaban berhenti merespons. Transkrip tetap tersedia.");
        }
        try {
          window.speechSynthesis.cancel();
        } catch {
          // Antrean tetap dilepas saat browser tidak merespons.
        }
        settleCurrent();
        startNextRef.current();
      }, getStandupSpeechTimeoutMs(entry.text));
    } catch {
      if (timeoutRef.current !== null) clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
      currentRef.current = null;
      utteranceRef.current = null;
      if (mountedRef.current) {
        setSpeakingEntryId(null);
        setSpeechState("idle");
        setError("Suara jawaban tidak dapat dimulai. Transkrip tetap tersedia.");
      }
      onSettledRef.current(entry.id);
      startNextRef.current();
    }
  }, [settleCurrent]);

  useEffect(() => {
    startNextRef.current = startNext;
  }, [startNext]);

  useEffect(() => {
    mountedRef.current = true;
    const synthesis = getClientSpeechSupport() ? window.speechSynthesis : null;
    const handleVoicesChanged = () => {
      // Suara baru dipilih saat jawaban berikutnya dimulai.
    };
    synthesis?.addEventListener?.("voiceschanged", handleVoicesChanged);
    return () => {
      mountedRef.current = false;
      if (timeoutRef.current !== null) clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
      synthesis?.removeEventListener?.("voiceschanged", handleVoicesChanged);
      queueRef.current = [];
      const utterance = utteranceRef.current;
      currentRef.current = null;
      utteranceRef.current = null;
      if (utterance) {
        utterance.onstart = null;
        utterance.onend = null;
        utterance.onerror = null;
      }
      try {
        synthesis?.cancel();
      } catch {
        // Pembersihan terbaik saat halaman ditinggalkan.
      }
    };
  }, []);

  const enqueue = useCallback(
    (entry: StandupTranscriptEntry) => {
      if (entry.source !== "agent" || !entry.text.trim()) return false;
      if (!enabledRef.current || !getClientSpeechSupport()) {
        onSettledRef.current(entry.id);
        return false;
      }
      queueRef.current = [
        ...queueRef.current.filter((item) => item.id !== entry.id),
        entry,
      ];
      startNextRef.current();
      return (
        currentRef.current?.id === entry.id ||
        queueRef.current.some((item) => item.id === entry.id)
      );
    },
    []
  );

  const cancelSpeech = useCallback(() => {
    if (timeoutRef.current !== null) clearTimeout(timeoutRef.current);
    timeoutRef.current = null;
    const current = currentRef.current;
    const utterance = utteranceRef.current;
    const queued = queueRef.current.splice(0);
    currentRef.current = null;
    utteranceRef.current = null;
    if (utterance) {
      utterance.onstart = null;
      utterance.onend = null;
      utterance.onerror = null;
    }
    try {
      if (getClientSpeechSupport()) window.speechSynthesis.cancel();
    } catch {
      // Tombol Stop tetap menutup lantai walaupun audio tidak dapat dibatalkan.
    }
    if (mountedRef.current) {
      setSpeakingEntryId(null);
      setSpeechState("idle");
    }
    if (current) onSettledRef.current(current.id);
    for (const entry of queued) onSettledRef.current(entry.id);
  }, []);

  const toggleEnabled = useCallback(() => {
    const nextEnabled = !enabledRef.current;
    enabledRef.current = nextEnabled;
    setEnabled(nextEnabled);
    setError(null);
    if (!nextEnabled) cancelSpeech();
  }, [cancelSpeech]);

  return {
    enabled,
    supported,
    speechState,
    speakingEntryId,
    error,
    enqueue,
    cancelSpeech,
    toggleEnabled,
  };
}
