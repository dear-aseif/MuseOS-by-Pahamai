"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  getDictationErrorMessage,
  getMicrophoneErrorMessage,
  getSpeechRecognitionConstructor,
  joinDictationText,
  type BrowserSpeechRecognition,
} from "@/lib/browser-speech";

export type StandupMicrophoneState = "off" | "requesting" | "active" | "error";

interface StandupTranscriptionOptions {
  onTranscript: (text: string, source: "voice" | "typed") => void;
}

const subscribeNoop = () => () => {};
const getClientSpeechSupport = () => getSpeechRecognitionConstructor() !== null;
const getServerSpeechSupport = () => false;

export function useStandupTranscription({
  onTranscript,
}: StandupTranscriptionOptions) {
  const [draft, setDraft] = useState("");
  const [microphoneState, setMicrophoneState] =
    useState<StandupMicrophoneState>("off");
  const [microphoneError, setMicrophoneError] = useState<string | null>(null);
  const [isListening, setIsListening] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState("");
  const microphoneStreamRef = useRef<MediaStream | null>(null);
  const microphoneRequestRef = useRef(0);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const shouldKeepListeningRef = useRef(false);
  const draftRef = useRef("");
  const onTranscriptRef = useRef(onTranscript);
  const startRecognitionRef = useRef<() => boolean>(() => false);
  const speechSupported = useSyncExternalStore(
    subscribeNoop,
    getClientSpeechSupport,
    getServerSpeechSupport
  );

  useEffect(() => {
    onTranscriptRef.current = onTranscript;
  }, [onTranscript]);

  const stopTracks = useCallback(() => {
    microphoneStreamRef.current?.getTracks().forEach((track) => track.stop());
    microphoneStreamRef.current = null;
  }, []);

  const stopRecognition = useCallback(() => {
    shouldKeepListeningRef.current = false;
    const recognition = recognitionRef.current;
    recognitionRef.current = null;
    if (recognition) {
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;
      try {
        recognition.stop();
      } catch {
        // Pengenal bisa sudah berhenti ketika izin dicabut.
      }
    }
    setInterimTranscript("");
    setIsListening(false);
  }, []);

  const stopMicrophone = useCallback(() => {
    microphoneRequestRef.current += 1;
    stopRecognition();
    stopTracks();
    setMicrophoneState("off");
    setMicrophoneError(null);
  }, [stopRecognition, stopTracks]);

  useEffect(() => {
    return () => {
      microphoneRequestRef.current += 1;
      shouldKeepListeningRef.current = false;
      const recognition = recognitionRef.current;
      recognitionRef.current = null;
      if (recognition) {
        recognition.onresult = null;
        recognition.onerror = null;
        recognition.onend = null;
        try {
          recognition.stop();
        } catch {
          // Pembersihan terbaik saat halaman ditinggalkan.
        }
      }
      microphoneStreamRef.current?.getTracks().forEach((track) => track.stop());
      microphoneStreamRef.current = null;
    };
  }, []);

  const startRecognition = useCallback((): boolean => {
    const SpeechRecognition = getSpeechRecognitionConstructor();
    if (!SpeechRecognition) {
      shouldKeepListeningRef.current = false;
      stopTracks();
      setIsListening(false);
      setMicrophoneState("error");
      setMicrophoneError(
        "Browser ini tidak mendukung pengenal suara. Ketik transkrip di bawah."
      );
      return false;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = "id-ID";
    recognition.interimResults = true;
    recognition.continuous = true;
    recognitionRef.current = recognition;

    recognition.onresult = (event) => {
      if (recognitionRef.current !== recognition) return;
      let finalChunk = "";
      let interimChunk = "";
      for (let index = event.resultIndex ?? 0; index < event.results.length; index += 1) {
        const result = event.results[index];
        const transcript = result?.[0]?.transcript ?? "";
        if (!transcript) continue;
        if (result.isFinal) {
          finalChunk = joinDictationText(finalChunk, transcript);
          onTranscriptRef.current(transcript, "voice");
        } else {
          interimChunk = joinDictationText(interimChunk, transcript);
        }
      }
      setInterimTranscript(interimChunk);
    };

    recognition.onerror = (event) => {
      if (recognitionRef.current !== recognition) return;
      shouldKeepListeningRef.current = false;
      recognitionRef.current = null;
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;
      try {
        recognition.stop();
      } catch {
        // Pengenal sudah berhenti setelah sebagian jenis error.
      }
      setInterimTranscript("");
      setIsListening(false);
      stopTracks();
      setMicrophoneState("error");
      setMicrophoneError(getDictationErrorMessage(event.error));
    };

    recognition.onend = () => {
      if (recognitionRef.current !== recognition) return;
      recognitionRef.current = null;
      setInterimTranscript("");
      if (shouldKeepListeningRef.current) {
        startRecognitionRef.current();
      } else {
        setIsListening(false);
      }
    };

    try {
      recognition.start();
      setIsListening(true);
      return true;
    } catch {
      shouldKeepListeningRef.current = false;
      recognitionRef.current = null;
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;
      setIsListening(false);
      stopTracks();
      setMicrophoneState("error");
      setMicrophoneError(
        "Pengenal suara tidak dapat dimulai. Anda tetap dapat mengetik transkrip."
      );
      return false;
    }
  }, [stopTracks]);

  useEffect(() => {
    startRecognitionRef.current = startRecognition;
  }, [startRecognition]);

  const startMicrophone = useCallback(async () => {
    if (
      microphoneState === "requesting" ||
      microphoneStreamRef.current ||
      !speechSupported
    ) {
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setMicrophoneState("error");
      setMicrophoneError(
        "Browser ini belum mendukung mikrofon. Anda tetap dapat mengetik transkrip."
      );
      return;
    }

    const requestId = ++microphoneRequestRef.current;
    setMicrophoneState("requesting");
    setMicrophoneError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
        },
        video: false,
      });
      if (requestId !== microphoneRequestRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      microphoneStreamRef.current = stream;
      setMicrophoneState("active");
      shouldKeepListeningRef.current = true;
      if (!startRecognitionRef.current()) {
        stopTracks();
        microphoneRequestRef.current += 1;
      }
    } catch (error) {
      if (requestId !== microphoneRequestRef.current) return;
      stopRecognition();
      stopTracks();
      setMicrophoneState("error");
      setMicrophoneError(getMicrophoneErrorMessage(error));
    }
  }, [microphoneState, speechSupported, stopRecognition, stopTracks]);

  const saveTypedTranscript = useCallback(() => {
    const text = draftRef.current.trim();
    if (!text) return;
    onTranscriptRef.current(text, "typed");
    draftRef.current = "";
    setDraft("");
  }, []);

  return {
    draft,
    interimTranscript,
    microphoneState,
    microphoneError,
    isListening,
    speechSupported,
    startMicrophone,
    stopMicrophone,
    updateDraft: (value: string) => {
      draftRef.current = value;
      setDraft(value);
      setMicrophoneError(null);
    },
    saveTypedTranscript,
  };
}
