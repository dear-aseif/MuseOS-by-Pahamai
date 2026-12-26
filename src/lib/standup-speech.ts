export const STANDUP_SPEECH_MIN_TIMEOUT_MS = 15000;
export const STANDUP_SPEECH_MAX_TIMEOUT_MS = 120000;

export function getStandupSpeechTimeoutMs(text: string): number {
  const estimatedMs = (text.trim().length / 14) * 1000 + 4000;
  return Math.min(
    STANDUP_SPEECH_MAX_TIMEOUT_MS,
    Math.max(STANDUP_SPEECH_MIN_TIMEOUT_MS, estimatedMs)
  );
}

export interface StandupVoiceProfile {
  pitch: number;
  rate: number;
}

const VOICE_PROFILES: Record<string, StandupVoiceProfile> = {
  elsa: { pitch: 1.12, rate: 0.96 },
  sam: { pitch: 0.88, rate: 1.02 },
  deva: { pitch: 0.96, rate: 0.9 },
  lulu: { pitch: 1.2, rate: 1.08 },
};

export function getStandupVoiceProfile(agentSlug: string): StandupVoiceProfile {
  return VOICE_PROFILES[agentSlug.trim().toLowerCase()] ?? { pitch: 1, rate: 1 };
}

export function selectStandupVoice(
  voices: SpeechSynthesisVoice[]
): SpeechSynthesisVoice | null {
  const indonesianVoices = voices.filter((voice) =>
    voice.lang.toLowerCase().replace("_", "-").startsWith("id")
  );
  return (
    indonesianVoices.find((voice) => voice.localService) ??
    indonesianVoices[0] ??
    voices.find((voice) => voice.default) ??
    voices[0] ??
    null
  );
}
