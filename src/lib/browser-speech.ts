import { translate, type Locale } from "./i18n.ts";

export interface BrowserSpeechRecognitionAlternative {
  transcript: string;
}

export interface BrowserSpeechRecognitionResult {
  isFinal: boolean;
  length: number;
  [index: number]: BrowserSpeechRecognitionAlternative;
}

export interface BrowserSpeechRecognitionResultList {
  length: number;
  [index: number]: BrowserSpeechRecognitionResult;
}

export interface BrowserSpeechRecognitionEvent {
  resultIndex?: number;
  results: BrowserSpeechRecognitionResultList;
}

export interface BrowserSpeechRecognitionErrorEvent {
  error?: string;
  message?: string;
}

export interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((event: BrowserSpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

export type BrowserSpeechRecognitionConstructor =
  new () => BrowserSpeechRecognition;

/**
 * Batas diam dikte suara di composer: sesudah suara terakhir terdengar,
 * mikrofon mati sendiri supaya tidak menyala terus (keputusan Owner
 * 15 Des 2026).
 */
export const DICTATION_SILENCE_TIMEOUT_MS = 5000;

export function getSpeechRecognitionConstructor(): BrowserSpeechRecognitionConstructor | null {
  if (typeof window === "undefined") return null;
  const speechWindow = window as unknown as {
    SpeechRecognition?: BrowserSpeechRecognitionConstructor;
    webkitSpeechRecognition?: BrowserSpeechRecognitionConstructor;
  };
  return (
    speechWindow.SpeechRecognition ??
    speechWindow.webkitSpeechRecognition ??
    null
  );
}

export function joinDictationText(base: string, addition: string): string {
  const cleanAddition = addition.trim();
  if (!cleanAddition) return base;
  if (!base) return cleanAddition;
  return /\s$/.test(base) ? `${base}${cleanAddition}` : `${base} ${cleanAddition}`;
}

export function getDictationErrorMessage(
  errorCode?: string,
  locale: Locale = "id"
): string {
  switch (errorCode) {
    case "not-allowed":
      return translate(locale, "dictation.notAllowed");
    case "service-not-allowed":
      return translate(locale, "dictation.serviceNotAllowed");
    case "audio-capture":
      return translate(locale, "dictation.audioCapture");
    case "network":
      return translate(locale, "dictation.network");
    case "no-speech":
      return translate(locale, "dictation.noSpeech");
    case "aborted":
      return translate(locale, "dictation.aborted");
    case "language-not-supported":
      return translate(
        locale,
        locale === "en"
          ? "dictation.languageNotSupportedEn"
          : "dictation.languageNotSupported"
      );
    default:
      return translate(locale, "dictation.notAllowed");
  }
}

export function getMicrophoneErrorMessage(
  error: unknown,
  locale: Locale = "id"
): string {
  const name = error instanceof Error ? error.name : "";
  if (name === "NotFoundError" || name === "OverconstrainedError") {
    return translate(locale, "dictation.micNotFound");
  }
  if (name === "NotAllowedError" || name === "SecurityError") {
    return translate(locale, "dictation.micNotAllowedYet");
  }
  return translate(locale, "dictation.micCannotOpen");
}
