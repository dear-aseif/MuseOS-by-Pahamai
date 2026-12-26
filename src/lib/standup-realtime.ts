import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

export type StandupSignalMode = "connecting" | "realtime" | "polling";
export const STANDUP_REALTIME_TIMEOUT_MS = 5000;

interface StandupRealtimeOptions {
  onModeChange: (mode: StandupSignalMode) => void;
  onMessage: () => void;
  timeoutMs?: number;
  createClient?: () => SupabaseClient;
}

export function subscribeStandupRealtime({
  onModeChange,
  onMessage,
  timeoutMs = STANDUP_REALTIME_TIMEOUT_MS,
  createClient = createSupabaseBrowserClient,
}: StandupRealtimeOptions): () => void {
  let active = true;
  let realtimeActive = false;
  let fellBack = false;
  let client: SupabaseClient | null = null;
  let channel: RealtimeChannel | null = null;

  const removeChannel = () => {
    if (!client || !channel) return;
    const channelToRemove = channel;
    channel = null;
    void client.removeChannel(channelToRemove).catch(() => {});
  };

  const switchToPolling = () => {
    if (!active) return;
    realtimeActive = false;
    fellBack = true;
    clearTimeout(timeoutId);
    onModeChange("polling");
    removeChannel();
  };

  const timeoutId = setTimeout(switchToPolling, timeoutMs);
  onModeChange("connecting");

  try {
    client = createClient();
    const realtimeChannel = client.channel("museos-standup-owner").on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "messages" },
      () => {
        if (active && realtimeActive) onMessage();
      }
    );
    channel = realtimeChannel;
    realtimeChannel.subscribe((status) => {
      if (!active) return;
      if (status === "SUBSCRIBED") {
        if (realtimeActive || fellBack) return;
        realtimeActive = true;
        clearTimeout(timeoutId);
        onModeChange("realtime");
        onMessage();
        return;
      }
      if (
        status === "CHANNEL_ERROR" ||
        status === "TIMED_OUT" ||
        status === "CLOSED"
      ) {
        switchToPolling();
      }
    });
  } catch {
    switchToPolling();
  }

  return () => {
    active = false;
    clearTimeout(timeoutId);
    removeChannel();
  };
}
