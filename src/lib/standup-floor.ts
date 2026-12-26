import type { ChatMessage } from "@/lib/workspace/messages";
import { formatAgentDisplayName } from "@/lib/workspace/agent-display-name";

export const STANDUP_CHANNEL_SLUG = "umum";
export const STANDUP_DURATION_MS = 10 * 60 * 1000;
export const STANDUP_MESSAGE_POLL_MS = 5000;
export const STANDUP_MAX_MESSAGE_LENGTH = 4000;
export const STANDUP_MAX_TURN_REPLY_MS = 24 * 60 * 60 * 1000;
const TURN_ID_PATTERN = /^[A-Za-z0-9_-]{8,80}$/;

export type StandupFloorStatus =
  | "idle"
  | "waiting"
  | "answered"
  | "stopped"
  | "error";

export interface StandupTranscriptEntry {
  id: string;
  source: "voice" | "typed" | "agent";
  speakerName: string;
  agentId: string | null;
  turnId: string | null;
  text: string;
  createdAt: string;
}

export interface StandupFloor {
  status: StandupFloorStatus;
  queueIds: string[];
  activeAgentId: string | null;
  activeTurnId: string | null;
  requestCreatedAt: string | null;
  lastError: string | null;
}

export interface StandupMessagePayload {
  messages?: ChatMessage[];
  error?: string;
}

export function createInitialStandupFloor(): StandupFloor {
  return {
    status: "idle",
    queueIds: [],
    activeAgentId: null,
    activeTurnId: null,
    requestCreatedAt: null,
    lastError: null,
  };
}

export function createStandupTurnId(now: number = Date.now()): string {
  const randomPart =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().replaceAll("-", "")
      : Math.random().toString(36).slice(2).padEnd(12, "0");
  return `s${now.toString(36)}${randomPart}`;
}

export function isValidStandupTurnId(value: string): boolean {
  return TURN_ID_PATTERN.test(value);
}

export function buildStandupTurnMessage(params: {
  turnId: string;
  agentName: string;
  question: string;
}): string {
  return [
    `[Standup ${params.turnId}] untuk ${params.agentName}`,
    "Ini giliran bicara untuk agent yang disebut. Agent lain tetap diam.",
    "Jawab di kanal umum lewat API agent, mulai jawaban dengan [Standup " +
      params.turnId +
      "], lalu berikan kabar singkat.",
    `Pertanyaan Owner: ${params.question.trim()}`,
  ].join("\n");
}

export function buildStandupStopMessage(turnId: string): string {
  return `[Standup ${turnId}] Giliran dihentikan Owner. Jangan kirim jawaban untuk giliran ini.`;
}

export function readStandupTurnId(content: string): string | null {
  const match = /^\[Standup ([A-Za-z0-9_-]{8,80})\]/.exec(content.trim());
  return match?.[1] ?? null;
}

export function stripStandupTurnMarker(content: string): string {
  return content.trim().replace(/^\[Standup [A-Za-z0-9_-]{8,80}\]\s*/, "");
}

export function mergeStandupMessages(
  current: ChatMessage[],
  incoming: ChatMessage[]
): { messages: ChatMessage[]; added: ChatMessage[] } {
  const knownIds = new Set(current.map((message) => message.id));
  const added = incoming.filter((message) => !knownIds.has(message.id));
  if (added.length === 0) return { messages: current, added: [] };

  const messages = [...current, ...added].sort((a, b) => {
    const timeDifference = Date.parse(a.created_at) - Date.parse(b.created_at);
    return timeDifference || a.id.localeCompare(b.id);
  });
  return { messages, added };
}

export function getStandupReply(
  message: ChatMessage,
  floor: StandupFloor,
  nowMs: number = Date.now()
): StandupTranscriptEntry | null {
  if (
    floor.status !== "waiting" ||
    !floor.activeAgentId ||
    !floor.activeTurnId ||
    !floor.requestCreatedAt ||
    message.sender_user_id !== null ||
    message.sender_agent_id !== floor.activeAgentId ||
    !message.content.trim() ||
    readStandupTurnId(message.content) !== floor.activeTurnId
  ) {
    return null;
  }

  const requestMs = Date.parse(floor.requestCreatedAt);
  const messageMs = Date.parse(message.created_at);
  if (
    !Number.isFinite(requestMs) ||
    !Number.isFinite(messageMs) ||
    messageMs < requestMs ||
    nowMs - requestMs > STANDUP_MAX_TURN_REPLY_MS
  ) {
    return null;
  }

  const text = stripStandupTurnMarker(message.content);
  if (!text) return null;
  return {
    id: message.id,
    source: "agent",
    speakerName: message.sender_agent
      ? formatAgentDisplayName(message.sender_agent)
      : "Agent",
    agentId: message.sender_agent_id,
    turnId: floor.activeTurnId,
    text,
    createdAt: message.created_at,
  };
}

export function isStandupOwnerFloorMessage(
  message: ChatMessage,
  turnId: string
): boolean {
  return (
    message.sender_agent_id === null &&
    message.sender_user?.role === "owner" &&
    readStandupTurnId(message.content) === turnId &&
    message.content.startsWith(`[Standup ${turnId}] Giliran dihentikan`)
  );
}

export function getStandupRemainingMs(
  startedAtMs: number | null,
  nowMs: number,
  durationMs: number = STANDUP_DURATION_MS
): number {
  if (startedAtMs === null) return durationMs;
  return Math.max(0, durationMs - Math.max(0, nowMs - startedAtMs));
}

export function formatStandupDuration(remainingMs: number): string {
  const totalSeconds = Math.ceil(Math.max(0, remainingMs) / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function shouldRetryStandupPoll(status: number): boolean {
  return status !== 401 && status !== 403 && status !== 404;
}
