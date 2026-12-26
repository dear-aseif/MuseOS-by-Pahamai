"use client";

import {
  Fragment,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { AgentDisplayName } from "@/components/agent-display-name";
import { UserAvatar } from "@/components/user-avatar";
import {
  formatActorDisplayName,
  formatAgentDisplayName,
  formatAgentDmLabel,
  getAgentDisplayParts,
} from "@/lib/workspace/agent-display-name";
import { isTouchPrimaryDevice, shouldSendOnEnter } from "@/lib/composer";
import {
  DICTATION_SILENCE_TIMEOUT_MS,
  getDictationErrorMessage,
  getSpeechRecognitionConstructor,
  joinDictationText,
  type BrowserSpeechRecognition,
} from "@/lib/browser-speech";
import {
  buildOwnMessageReadStatusText,
  CHANNEL_ACTIVITY_UPDATED_EVENT,
  computeEffectiveActivityState,
  formatReadTimeWita,
  type ChannelActivityUpdatedDetail,
  type ChannelAgentActivity,
} from "@/lib/workspace/channel-activity";
import type {
  WorkspaceAgent,
  WorkspaceChannel,
  WorkspaceDmTarget,
} from "@/lib/workspace/data";
import {
  isInlinePreviewImageMime,
  MAX_ATTACHMENTS_PER_MESSAGE,
  MAX_MESSAGE_ATTACHMENT_BYTES,
  type ChatMessageAttachment,
  type StagedAttachmentMetadata,
} from "@/lib/workspace/message-attachments";
import type { ChatMessage } from "@/lib/workspace/messages";
import { buttonClasses } from "@/components/ui/button";
import {
  clampMessageMenuPosition,
  longPressMovedBeyond,
  shouldSuppressMenuClose,
} from "@/lib/workspace/message-reply";
import { formatFileSize } from "@/lib/workspace/task-details";
import { useLanguage } from "@/components/language-provider";
import { useIsPreview } from "@/lib/preview/navigation-context";
import { translate, type Locale } from "@/lib/i18n";

function intlLocale(locale: Locale): string {
  return locale === "en" ? "en-GB" : "id-ID";
}

interface ChannelChatProps {
  channel: WorkspaceChannel;
  currentUserId: string;
  initialMessages: ChatMessage[];
  initialActivities?: ChannelAgentActivity[];
  dmTarget?: WorkspaceDmTarget | null;
  dmParticipants?: WorkspaceAgent[];
  readOnly?: boolean;
  readOnlyReason?: "dm_viewer" | "owner_only_write" | "preview";
  replyContext?: string;
}

interface PendingComposerAttachment {
  localId: string;
  fileName: string;
  sizeBytes: number;
  mimeType: string;
  status: "uploading" | "ready" | "error";
  attachmentId: string | null;
  errorMessage: string | null;
}

const subscribeNoop = () => () => {};
const getClientSpeechSupport = () => getSpeechRecognitionConstructor() !== null;
const getServerSpeechSupport = () => false;

const POLL_INTERVAL_MS = 5000;

function mergeUniqueMessages(
  current: ChatMessage[],
  incoming: ChatMessage[]
): { next: ChatMessage[]; addedCount: number } {
  if (incoming.length === 0) {
    return { next: current, addedCount: 0 };
  }

  const seen = new Set(current.map((item) => item.id));
  const additions = incoming.filter((item) => !seen.has(item.id));
  if (additions.length === 0) {
    return { next: current, addedCount: 0 };
  }

  const combined = [...current, ...additions].sort((a, b) => {
    const timeDiff =
      new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
    if (timeDiff !== 0) return timeDiff;
    return a.id.localeCompare(b.id);
  });

  return { next: combined, addedCount: additions.length };
}

function formatMessageTime(iso: string, locale: Locale): string {
  try {
    const date = new Date(iso);
    const now = new Date();
    const sameDay =
      date.toLocaleDateString(intlLocale(locale), { timeZone: "Asia/Makassar" }) ===
      now.toLocaleDateString(intlLocale(locale), { timeZone: "Asia/Makassar" });

    if (sameDay) {
      return new Intl.DateTimeFormat(intlLocale(locale), {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Asia/Makassar",
      }).format(date);
    }

    return new Intl.DateTimeFormat(intlLocale(locale), {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Makassar",
    }).format(date);
  } catch {
    return iso;
  }
}

function messageDayKey(iso: string): string {
  return new Date(iso).toLocaleDateString("en-CA", {
    timeZone: "Asia/Makassar",
  });
}

function formatDateDivider(iso: string, locale: Locale): string {
  const key = messageDayKey(iso);
  if (key === messageDayKey(new Date().toISOString()))
    return translate(locale, "chat.today");
  if (key === messageDayKey(new Date(Date.now() - 86400000).toISOString())) {
    return translate(locale, "chat.yesterday");
  }
  return new Intl.DateTimeFormat(intlLocale(locale), {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Makassar",
  }).format(new Date(iso));
}

export function ChannelChat({
  channel,
  currentUserId,
  initialMessages,
  initialActivities = [],
  dmTarget = null,
  dmParticipants = [],
  readOnly = false,
  readOnlyReason = "dm_viewer",
  replyContext = "",
}: ChannelChatProps) {
  const { locale, t } = useLanguage();
  const isPreview = useIsPreview();
  const [messages, setMessages] = useState<ChatMessage[]>(initialMessages);
  const [activities, setActivities] =
    useState<ChannelAgentActivity[]>(initialActivities);
  const [draft, setDraft] = useState("");
  const [activeReplyContext, setActiveReplyContext] = useState(replyContext);
  const [replyTarget, setReplyTarget] = useState<ChatMessage | null>(null);
  const [messageMenu, setMessageMenu] = useState<{
    message: ChatMessage;
    x: number;
    y: number;
  } | null>(null);
  const [copiedFeedback, setCopiedFeedback] = useState(false);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressFiredRef = useRef(false);
  const longPressStartRef = useRef<{ x: number; y: number } | null>(null);
  // Batas waktu menahan klik sintetis dan contextmenu susulan sesudah tekan
  // lama, supaya menu yang baru dibuka tidak langsung tertutup olehnya.
  const suppressMenuCloseUntilRef = useRef(0);
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [hasUnreadBelow, setHasUnreadBelow] = useState(false);
  const [pendingAttachments, setPendingAttachments] = useState<
    PendingComposerAttachment[]
  >([]);
  const [lightboxImage, setLightboxImage] =
    useState<ChatMessageAttachment | null>(null);
  const [isListening, setIsListening] = useState(false);
  const [dictationError, setDictationError] = useState<string | null>(null);

  const speechSupported = useSyncExternalStore(
    subscribeNoop,
    getClientSpeechSupport,
    getServerSpeechSupport
  );

  const listRef = useRef<HTMLDivElement | null>(null);
  const chatRootRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const composerTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const isNearBottomRef = useRef(true);
  const draftRef = useRef("");
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const dictationSilenceTimerRef = useRef<number | null>(null);
  const shouldKeepListeningRef = useRef(false);
  const dictationBaseRef = useRef("");
  const dictationInterimRef = useRef("");
  const lastCreatedAtRef = useRef<string | null>(
    initialMessages.length > 0
      ? initialMessages[initialMessages.length - 1].created_at
      : null
  );

  useEffect(() => {
    lastCreatedAtRef.current =
      messages.length > 0 ? messages[messages.length - 1].created_at : null;
  }, [messages]);

  // Siarkan aktivitas agent kanal ini agar daftar anggota di sidebar bisa
  // menampilkan kalimat kegiatan yang hidup (Task 49). Data yang disiarkan
  // sama dengan yang dipakai bilah aktivitas di bawah, sudah ternormalisasi
  // dengan aturan kesegaran 120 detik di channel-activity.ts.
  useEffect(() => {
    if (readOnly || typeof window === "undefined") return;
    const detail: ChannelActivityUpdatedDetail = {
      channelId: channel.id,
      activities,
    };
    window.dispatchEvent(
      new CustomEvent(CHANNEL_ACTIVITY_UPDATED_EVENT, { detail })
    );
  }, [activities, channel.id, readOnly]);

  // Tutup lightbox pratinjau gambar dengan tombol Escape
  useEffect(() => {
    if (!lightboxImage) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setLightboxImage(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightboxImage]);

  // Lebar scrollbar daftar pesan diukur supaya composer 760 px sejajar dengan
  // kolom pesan di layar lebar (scrollbar klasik menggeser tengah kolom pesan).
  useEffect(() => {
    const list = listRef.current;
    const root = chatRootRef.current;
    if (!list || !root || typeof ResizeObserver === "undefined") return;
    const sync = () => {
      root.style.setProperty(
        "--chat-sbw",
        `${Math.max(0, list.offsetWidth - list.clientWidth)}px`
      );
    };
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(list);
    return () => observer.disconnect();
  }, []);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = "auto") => {
    const el = listRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
    isNearBottomRef.current = true;
  }, []);

  // Gulir ke pesan terbaru saat pertama kali membuka channel,
  // kecuali bila URL membawa anchor #msg-<id> (lompat ke pesan hasil rutinitas).
  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const hash = typeof window !== "undefined" ? window.location.hash : "";
    if (hash.startsWith("#msg-")) {
      const targetId = decodeURIComponent(hash.slice("#msg-".length));
      const targetEl = document.getElementById(`msg-${targetId}`);
      if (targetEl && el.contains(targetEl)) {
        targetEl.scrollIntoView({ behavior: "auto", block: "center" });
        setHighlightedMessageId(targetId);
        isNearBottomRef.current = false;
        const timer = window.setTimeout(
          () => setHighlightedMessageId(null),
          2200
        );
        return () => window.clearTimeout(timer);
      }
    }
    el.scrollTo({ top: el.scrollHeight, behavior: "auto" });
    isNearBottomRef.current = true;
  }, []);

  const handleScroll = useCallback(() => {
    const el = listRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom < 80;
    isNearBottomRef.current = nearBottom;
    if (nearBottom) {
      setHasUnreadBelow(false);
    }
  }, [setHasUnreadBelow]);

  // Polling sederhana setiap 5 detik hanya untuk pesan yang lebih baru
  useEffect(() => {
    if (isPreview) return;
    let active = true;
    let inFlight = false;
    let controller: AbortController | null = null;
    let timerId: ReturnType<typeof setInterval> | null = null;

    const pollNewMessages = async () => {
      if (!active || inFlight) return;
      if (typeof document !== "undefined" && document.hidden) return;
      inFlight = true;
      controller = new AbortController();

      try {
        const after = lastCreatedAtRef.current;
        const query = after ? `?after=${encodeURIComponent(after)}` : "";
        const res = await fetch(
          `/api/channels/${encodeURIComponent(channel.slug)}/messages${query}`,
          {
            method: "GET",
            cache: "no-store",
            signal: controller.signal,
          }
        );

        if (!active) return;

        // Bila sesi berakhir (logout), hentikan polling
        if (res.status === 401 || res.status === 403 || res.status === 404) {
          if (timerId) {
            clearInterval(timerId);
            timerId = null;
          }
          return;
        }

        if (!res.ok) return;

        const payload = (await res.json()) as {
          messages?: ChatMessage[];
          activities?: ChannelAgentActivity[];
        };
        if (!readOnly && Array.isArray(payload.activities)) {
          setActivities(payload.activities);
        }
        const incoming = payload.messages ?? [];
        if (incoming.length === 0) return;

        let added = 0;
        setMessages((prev) => {
          const result = mergeUniqueMessages(prev, incoming);
          added = result.addedCount;
          return result.next;
        });

        if (added > 0) {
          if (isNearBottomRef.current) {
            requestAnimationFrame(() => scrollToBottom("smooth"));
          } else {
            setHasUnreadBelow(true);
          }
        }
      } catch {
        // Abaikan pembatalan abort atau gangguan jaringan sementara
      } finally {
        inFlight = false;
      }
    };

    const handleVisibilityChange = () => {
      if (typeof document !== "undefined" && !document.hidden) {
        void pollNewMessages();
      }
    };

    timerId = setInterval(pollNewMessages, POLL_INTERVAL_MS);
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleVisibilityChange);
    }

    return () => {
      active = false;
      if (timerId) {
        clearInterval(timerId);
      }
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", handleVisibilityChange);
      }
      if (controller) {
        controller.abort();
      }
    };
  }, [channel.id, channel.slug, readOnly, scrollToBottom, isPreview]);

  const uploadSingleAttachment = useCallback(
    async (localId: string, file: File) => {
      try {
        const formData = new FormData();
        formData.append("file", file);

        const res = await fetch(
          `/api/channels/${encodeURIComponent(channel.slug)}/attachments`,
          {
            method: "POST",
            body: formData,
          }
        );

        const payload = (await res.json().catch(() => ({}))) as {
          attachment?: StagedAttachmentMetadata;
          error?: string;
        };

        if (!res.ok || !payload.attachment?.id) {
          const msg = payload.error ?? t("chat.uploadFailed");
          setPendingAttachments((prev) =>
            prev.map((item) =>
              item.localId === localId
                ? { ...item, status: "error", errorMessage: msg }
                : item
            )
          );
          setSendError(msg);
          return;
        }

        const uploaded = payload.attachment;
        setPendingAttachments((prev) =>
          prev.map((item) =>
            item.localId === localId
              ? {
                  ...item,
                  fileName: uploaded.file_name,
                  sizeBytes: uploaded.size_bytes,
                  mimeType: uploaded.mime_type,
                  status: "ready",
                  attachmentId: uploaded.id,
                  errorMessage: null,
                }
              : item
          )
        );
      } catch {
        const msg = t("chat.uploadDisconnected");
        setPendingAttachments((prev) =>
          prev.map((item) =>
            item.localId === localId
              ? { ...item, status: "error", errorMessage: msg }
              : item
          )
        );
        setSendError(msg);
      }
    },
    [channel.slug, setSendError, t]
  );

  const stageFiles = useCallback(
    (files: File[]) => {
      if (readOnly) return;
      if (files.length === 0) return;

      setSendError(null);

      const activeCount = pendingAttachments.filter(
        (item) => item.status !== "error"
      ).length;
      const availableSlots = Math.max(
        0,
        MAX_ATTACHMENTS_PER_MESSAGE - activeCount
      );

      const errors: string[] = [];
      const toUpload: Array<{ localId: string; file: File }> = [];

      if (availableSlots === 0) {
        setSendError(
          t("chat.maxFiles", { count: MAX_ATTACHMENTS_PER_MESSAGE })
        );
        return;
      }

      let overflowed = false;
      for (const file of files) {
        if (toUpload.length >= availableSlots) {
          overflowed = true;
          break;
        }

        if (file.size === 0) {
          errors.push(t("chat.fileEmpty", { name: file.name }));
          continue;
        }

        if (file.size > MAX_MESSAGE_ATTACHMENT_BYTES) {
          errors.push(
            t("chat.fileTooLarge", { name: file.name })
          );
          continue;
        }

        const localId =
          typeof crypto !== "undefined" && "randomUUID" in crypto
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
        toUpload.push({ localId, file });
      }

      if (overflowed) {
        errors.push(
          t("chat.maxFilesOverflow", { count: MAX_ATTACHMENTS_PER_MESSAGE })
        );
      }

      if (errors.length > 0) {
        setSendError(errors[0]);
      }

      if (toUpload.length === 0) return;

      const newItems: PendingComposerAttachment[] = toUpload.map(
        ({ localId, file }) => ({
          localId,
          fileName: file.name || t("chat.attachmentFallbackName"),
          sizeBytes: file.size,
          mimeType: file.type || "application/octet-stream",
          status: "uploading",
          attachmentId: null,
          errorMessage: null,
        })
      );

      setPendingAttachments((prev) => [...prev, ...newItems]);

      for (const entry of toUpload) {
        void uploadSingleAttachment(entry.localId, entry.file);
      }
    },
    [pendingAttachments, readOnly, t, uploadSingleAttachment, setSendError]
  );

  const handleFileInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(e.target.files ?? []);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      stageFiles(files);
    },
    [stageFiles]
  );

  // Seret dan lepas berkas di mana pun di area chat, plus tempel dari
  // clipboard. Keduanya masuk jalur lampiran yang sama dengan tombol +.
  const [isDragOver, setIsDragOver] = useState(false);
  const dragDepthRef = useRef(0);

  const hasDraggedFiles = (e: React.DragEvent) =>
    Array.from(e.dataTransfer?.types ?? []).includes("Files");

  const handleDragEnter = (e: React.DragEvent) => {
    if (readOnly || !hasDraggedFiles(e)) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setIsDragOver(true);
  };

  const handleDragOver = (e: React.DragEvent) => {
    if (readOnly || !hasDraggedFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (readOnly || !hasDraggedFiles(e)) return;
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    if (readOnly || !hasDraggedFiles(e)) return;
    e.preventDefault();
    dragDepthRef.current = 0;
    setIsDragOver(false);
    stageFiles(Array.from(e.dataTransfer.files ?? []));
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    if (readOnly) return;
    const files = Array.from(e.clipboardData?.files ?? []);
    if (files.length === 0) return;
    e.preventDefault();
    stageFiles(files);
  };

  useEffect(() => {
    if (readOnly) return;
    const prevent = (e: DragEvent) => e.preventDefault();
    window.addEventListener("dragover", prevent);
    window.addEventListener("drop", prevent);
    return () => {
      window.removeEventListener("dragover", prevent);
      window.removeEventListener("drop", prevent);
    };
  }, [readOnly]);

  const removePendingAttachment = useCallback((localId: string) => {
    setPendingAttachments((prev) =>
      prev.filter((item) => item.localId !== localId)
    );
  }, []);

  const readyAttachmentIds = pendingAttachments
    .filter((item) => item.status === "ready" && item.attachmentId !== null)
    .map((item) => item.attachmentId!);
  const hasUploadingAttachments = pendingAttachments.some(
    (item) => item.status === "uploading"
  );
  const activeAttachmentCount = pendingAttachments.filter(
    (item) => item.status !== "error"
  ).length;

  const clearDictationSilenceTimer = useCallback(() => {
    if (dictationSilenceTimerRef.current !== null) {
      window.clearTimeout(dictationSilenceTimerRef.current);
      dictationSilenceTimerRef.current = null;
    }
  }, []);

  const stopDictation = useCallback(
    (clearError = false): string => {
      shouldKeepListeningRef.current = false;
      clearDictationSilenceTimer();
      const activeRec = recognitionRef.current;
      recognitionRef.current = null;

      if (activeRec) {
        activeRec.onresult = null;
        activeRec.onerror = null;
        activeRec.onend = null;
        try {
          activeRec.stop();
        } catch {
          // Abaikan bila pengenal sudah berhenti sebelumnya
        }
      }

      setIsListening(false);
      if (clearError) {
        setDictationError(null);
      }

      if (dictationInterimRef.current) {
        // Simpan sisa ucapan yang belum final supaya kata terakhir yang
        // sudah terdengar tidak hilang saat mikrofon berhenti, termasuk
        // saat berhenti sendiri karena diam.
        const committed = joinDictationText(
          dictationBaseRef.current,
          dictationInterimRef.current
        );
        dictationInterimRef.current = "";
        dictationBaseRef.current = committed;
        draftRef.current = committed;
        setDraft(committed);
        return committed;
      }

      return draftRef.current;
    },
    [clearDictationSilenceTimer, setDictationError]
  );

  // Mikrofon mati sendiri sesudah 5 detik tidak ada suara terdengar.
  // Timer dipasang ulang tiap ada hasil ucapan baru.
  const armDictationSilenceTimer = useCallback(() => {
    clearDictationSilenceTimer();
    dictationSilenceTimerRef.current = window.setTimeout(() => {
      dictationSilenceTimerRef.current = null;
      stopDictation(false);
    }, DICTATION_SILENCE_TIMEOUT_MS);
  }, [clearDictationSilenceTimer, stopDictation]);

  const startRecognitionInstance = useCallback((): boolean => {
    const launch = (): boolean => {
      const SpeechRecognitionCtor = getSpeechRecognitionConstructor();
      if (!SpeechRecognitionCtor) {
        shouldKeepListeningRef.current = false;
        setIsListening(false);
        setDictationError(
          t("chat.dictationUnsupported")
        );
        return false;
      }

      const rec = new SpeechRecognitionCtor();
      rec.lang = locale === "en" ? "en-US" : "id-ID";
      rec.interimResults = true;
      rec.continuous = true;
      recognitionRef.current = rec;

      rec.onresult = (event) => {
        if (recognitionRef.current !== rec) return;
        // Ada suara terdengar, hitung ulang batas diam 5 detik.
        armDictationSilenceTimer();

        let finalChunk = "";
        let interimChunk = "";
        const startIndex = event.resultIndex ?? 0;

        for (let i = startIndex; i < event.results.length; i += 1) {
          const result = event.results[i];
          const transcript = result?.[0]?.transcript ?? "";
          if (!transcript) continue;
          if (result.isFinal) {
            finalChunk = joinDictationText(finalChunk, transcript);
          } else {
            interimChunk = joinDictationText(interimChunk, transcript);
          }
        }

        if (finalChunk) {
          dictationBaseRef.current = joinDictationText(
            dictationBaseRef.current,
            finalChunk
          );
        }

        dictationInterimRef.current = interimChunk;
        const nextDraft = joinDictationText(
          dictationBaseRef.current,
          dictationInterimRef.current
        );
        draftRef.current = nextDraft;
        setDraft(nextDraft);
      };

      rec.onerror = (event) => {
        if (recognitionRef.current !== rec) return;

        shouldKeepListeningRef.current = false;
        clearDictationSilenceTimer();
        recognitionRef.current = null;
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;

        try {
          rec.stop();
        } catch {
          // Abaikan bila sudah berhenti
        }

        if (dictationInterimRef.current) {
          dictationInterimRef.current = "";
          const finalOnly = dictationBaseRef.current;
          draftRef.current = finalOnly;
          setDraft(finalOnly);
        }

        setIsListening(false);
        setDictationError(getDictationErrorMessage(event?.error, locale));
      };

      rec.onend = () => {
        if (recognitionRef.current !== rec) return;
        recognitionRef.current = null;

        if (shouldKeepListeningRef.current) {
          // Buang sisa interim sebelum memulai ulang agar tidak tertinggal
          if (dictationInterimRef.current) {
            dictationInterimRef.current = "";
            const finalOnly = dictationBaseRef.current;
            draftRef.current = finalOnly;
            setDraft(finalOnly);
          }
          launch();
          return;
        }

        if (dictationInterimRef.current) {
          dictationInterimRef.current = "";
          const finalOnly = dictationBaseRef.current;
          draftRef.current = finalOnly;
          setDraft(finalOnly);
        }
        setIsListening(false);
      };

      try {
        rec.start();
        setIsListening(true);
        armDictationSilenceTimer();
        return true;
      } catch {
        shouldKeepListeningRef.current = false;
        clearDictationSilenceTimer();
        recognitionRef.current = null;
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        if (dictationInterimRef.current) {
          dictationInterimRef.current = "";
          const finalOnly = dictationBaseRef.current;
          draftRef.current = finalOnly;
          setDraft(finalOnly);
        }
        setIsListening(false);
        setDictationError(
          t("chat.micUnavailable")
        );
        return false;
      }
    };

    return launch();
  }, [armDictationSilenceTimer, clearDictationSilenceTimer, locale, t]);

  const toggleDictation = useCallback(() => {
    if (readOnly || sending) return;
    if (isListening || shouldKeepListeningRef.current) {
      stopDictation(false);
      return;
    }

    setDictationError(null);
    setSendError(null);
    dictationBaseRef.current = draftRef.current;
    dictationInterimRef.current = "";
    shouldKeepListeningRef.current = true;
    startRecognitionInstance();
  }, [isListening, readOnly, sending, startRecognitionInstance, stopDictation, setDictationError, setSendError]);

  // Hentikan dikte dan bersihkan keadaan saat berpindah kanal atau komponen dilepas
  useEffect(() => {
    return () => {
      shouldKeepListeningRef.current = false;
      clearDictationSilenceTimer();
      const activeRec = recognitionRef.current;
      recognitionRef.current = null;
      if (activeRec) {
        activeRec.onresult = null;
        activeRec.onerror = null;
        activeRec.onend = null;
        try {
          activeRec.stop();
        } catch {
          // Abaikan
        }
      }
      dictationBaseRef.current = "";
      dictationInterimRef.current = "";
    };
  }, [channel.id, clearDictationSilenceTimer]);

  const startReply = useCallback((message: ChatMessage) => {
    setReplyTarget(message);
    setActiveReplyContext("");
    composerTextareaRef.current?.focus();
  }, []);

  const openMessageMenu = useCallback(
    (message: ChatMessage, x: number, y: number) => {
      const pos = clampMessageMenuPosition({
        x,
        y,
        menuWidth: 192,
        menuHeight: readOnly ? 60 : 104,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
      });
      setMessageMenu({ message, x: pos.x, y: pos.y });
    },
    [readOnly]
  );

  const cancelLongPress = useCallback(() => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  const copyMessageText = useCallback(async (message: ChatMessage) => {
    const text = message.content.trim();
    setMessageMenu(null);
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const area = document.createElement("textarea");
      area.value = text;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      document.execCommand("copy");
      area.remove();
    }
    setCopiedFeedback(true);
    window.setTimeout(() => setCopiedFeedback(false), 1600);
  }, []);

  // Menu hanya tertutup oleh ketukan di luar, pilihan menu, atau Esc.
  // Scroll momentum sesudah tekan lama tidak boleh ikut menutupnya.
  useEffect(() => {
    if (!messageMenu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMessageMenu(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [messageMenu]);

  const jumpToMessage = useCallback((messageId: string) => {
    const el = listRef.current?.querySelector(
      `[data-message-id="${messageId}"]`
    );
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    setHighlightedMessageId(messageId);
    window.setTimeout(() => setHighlightedMessageId(null), 1600);
  }, []);

  const submitMessage = useCallback(async () => {
    if (readOnly) return;
    const cleanDraft =
      shouldKeepListeningRef.current || recognitionRef.current
        ? stopDictation(true)
        : draft;
    const trimmed = cleanDraft.trim();
    if (sending || hasUploadingAttachments) return;
    if (!trimmed && readyAttachmentIds.length === 0) return;

    setSending(true);
    setSendError(null);

    try {
      const requestBody: {
        content: string;
        attachment_ids?: string[];
        reply_to_message_id?: string;
        quote_context?: string;
      } = { content: trimmed };
      if (replyTarget) {
        requestBody.reply_to_message_id = replyTarget.id;
      } else if (activeReplyContext) {
        requestBody.quote_context = activeReplyContext.trim();
      }
      if (readyAttachmentIds.length > 0) {
        requestBody.attachment_ids = readyAttachmentIds;
      }

      const res = await fetch(
        `/api/channels/${encodeURIComponent(channel.slug)}/messages`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(requestBody),
        }
      );

      const payload = (await res.json()) as {
        message?: ChatMessage;
        error?: string;
      };

      if (!res.ok || !payload.message) {
        setSendError(payload.error ?? t("chat.sendFailed"));
        return;
      }

      const created = payload.message;
      setMessages((prev) => mergeUniqueMessages(prev, [created]).next);
      draftRef.current = "";
      dictationBaseRef.current = "";
      dictationInterimRef.current = "";
      setDraft("");
      setActiveReplyContext("");
      setReplyTarget(null);
      setPendingAttachments([]);
      requestAnimationFrame(() => scrollToBottom("smooth"));
    } catch {
      setSendError(t("chat.serverUnreachable"));
    } finally {
      setSending(false);
    }
  }, [
    activeReplyContext,
    replyTarget,
    channel.slug,
    draft,
    hasUploadingAttachments,
    readOnly,
    readyAttachmentIds,
    scrollToBottom,
    sending,
    stopDictation,
    setSendError,
    t,
  ]);

  const handleFormSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    void submitMessage();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Di mobile Enter membuat baris baru, kirim lewat tombol kirim.
    // Di desktop Enter mengirim, Shift+Enter membuat baris baru.
    if (
      shouldSendOnEnter({
        key: e.key,
        shiftKey: e.shiftKey,
        isComposing: e.nativeEvent.isComposing,
        isTouchPrimary: isTouchPrimaryDevice(),
      })
    ) {
      e.preventDefault();
      void submitMessage();
    }
  };

  const isInterAgentDm = !dmTarget && channel.kind === "dm";
  const interAgentTitle = formatAgentDmLabel(dmParticipants, channel.name);
  const canSend =
    !readOnly &&
    (draft.trim().length > 0 || readyAttachmentIds.length > 0) &&
    !sending &&
    !hasUploadingAttachments;
  const composerPlaceholder = dmTarget
    ? t("chat.placeholderDm", { name: dmTarget.display_name })
    : t("chat.placeholderChannel", { name: channel.name });
  // Composer pill memanjang mengikuti isi, maksimal sekitar 8 baris,
  // sesudah itu bergulir di dalam.
  useEffect(() => {
    const el = composerTextareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 192)}px`;
  }, [draft]);

  // Konteks tanggapan laporan: fokuskan composer supaya Owner tinggal
  // menulis pertanyaannya, konteksnya tampil sebagai kartu di atas composer.
  useEffect(() => {
    if (!replyContext) return;
    composerTextareaRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Hitung indikator hidup agent (hanya reading/working yang masih segar <= 120 detik)
  const activeIndicators = readOnly
    ? []
    : activities.filter((item) => {
        if (!item.agent) return false;
        const effective = computeEffectiveActivityState(
          item.effective_state,
          item.state_updated_at
        );
        return effective === "reading" || effective === "working";
      });

  // Penanda aktivitas tinggal di dalam main content di bawah pesan terakhir.
  // Saat penanda baru muncul dan pengguna sedang di dekat bawah, gulir halus
  // supaya penanda kelihatan; kalau pengguna membaca riwayat di atas, jangan
  // ganggu posisinya.
  const prevIndicatorCountRef = useRef(0);
  useEffect(() => {
    const count = activeIndicators.length;
    const prev = prevIndicatorCountRef.current;
    prevIndicatorCountRef.current = count;
    if (count > prev && isNearBottomRef.current) {
      requestAnimationFrame(() => scrollToBottom("smooth"));
    }
  }, [activeIndicators.length, scrollToBottom]);

  // Cari pesan terakhir yang dikirim pengguna yang sedang masuk untuk tanda sudah dibaca
  let lastOwnMessage: ChatMessage | null = null;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i].sender_user_id === currentUserId) {
      lastOwnMessage = messages[i];
      break;
    }
  }

  const lastOwnMessageTimeMs = lastOwnMessage
    ? Date.parse(lastOwnMessage.created_at)
    : Number.NaN;

  const readReceipts =
    lastOwnMessage && !Number.isNaN(lastOwnMessageTimeMs)
      ? activities
          .filter((item) => {
            if (!item.agent || !item.last_read_at) return false;
            const readMs = Date.parse(item.last_read_at);
            if (Number.isNaN(readMs)) return false;
            return (
              readMs >= lastOwnMessageTimeMs ||
              item.last_read_message_id === lastOwnMessage.id
            );
          })
          .map((item) => ({
            agentId: item.agent_id,
            agentName: formatAgentDisplayName(item.agent!),
            readMs: Date.parse(item.last_read_at!),
            readTimeWita: formatReadTimeWita(item.last_read_at),
          }))
          .filter(
            (item): item is {
              agentId: string;
              agentName: string;
              readMs: number;
              readTimeWita: string;
            } => item.readTimeWita !== null
          )
          .sort((a, b) => a.readMs - b.readMs)
      : [];

  // Status baca minimal: hanya di bawah pesan pengguna yang paling akhir
  // dan belum dibalas siapa pun. Terbaca berarti agent sudah menerima,
  // belum terbaca ditulis apa adanya.
  const lastOwnMessageIsLatest =
    lastOwnMessage !== null &&
    messages.length > 0 &&
    messages[messages.length - 1].id === lastOwnMessage.id;
  const readReceiptsText =
    !readOnly && lastOwnMessageIsLatest
      ? buildOwnMessageReadStatusText(readReceipts, locale)
      : null;

  return (
    <div
      ref={chatRootRef}
      className="relative flex min-h-0 flex-1 flex-col bg-[var(--bg-card)] dark:bg-[var(--bg-page)]"
      data-testid="channel-chat"
      data-readonly={readOnly ? "true" : "false"}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onPaste={handlePaste}
    >
      {isDragOver ? (
        <div
          data-testid="chat-drop-overlay"
          className="pointer-events-none absolute inset-3 z-30 flex items-center justify-center rounded-3xl border-2 border-dashed border-[var(--action)] bg-[var(--bg-page)]/85"
        >
          <p className="rounded-full bg-[var(--bg-raised)] px-4 py-2 text-sm font-semibold text-[var(--text-primary)]">
            {t("chat.dropToAttach")}
          </p>
        </div>
      ) : null}
      {/* Daftar pesan */}
      <div className="relative min-h-0 flex-1">
        <div
          ref={listRef}
          onScroll={handleScroll}
          data-testid="chat-message-list"
          className="h-full overflow-y-auto px-3 py-3 sm:px-5"
        >
          {messages.length === 0 ? (
            <div
              className="flex h-full flex-col items-center justify-center px-4 py-12 text-center"
              data-testid="chat-empty-state"
            >
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--bg-raised)] text-[var(--text-muted)] dark:bg-slate-800 dark:text-[var(--text-secondary)]">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.75}
                  className="h-5 w-5"
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M7.5 8.25h9m-9 3H12m-9.75 1.51c0 1.6 1.123 2.994 2.707 3.227 1.129.166 2.27.293 3.423.379.35.026.67.21.865.501L12 21l2.755-4.133a1.14 1.14 0 01.865-.501 48.172 48.172 0 003.423-.379c1.584-.233 2.707-1.626 2.707-3.228V6.741c0-1.602-1.123-2.995-2.707-3.228A48.394 48.394 0 0012 3c-2.392 0-4.744.175-7.043.513C3.373 3.746 2.25 5.14 2.25 6.741v6.018z"
                  />
                </svg>
              </div>
              <p className="mt-3 text-sm font-semibold text-[var(--text-primary)]">
                {dmTarget
                  ? t("chat.emptyDm", { name: dmTarget.display_name })
                  : isInterAgentDm
                    ? t("chat.emptyConversation", { name: interAgentTitle })
                    : t("chat.emptyChannel", { name: channel.name })}
              </p>
              <p className="mt-1 max-w-sm text-xs leading-relaxed text-[var(--text-muted)] dark:text-[var(--text-secondary)]">
                {readOnly
                  ? t("chat.emptyReadOnly")
                  : t("chat.emptyStart")}
              </p>
            </div>
          ) : (
            <ol
              className="mx-auto w-full max-w-[760px] space-y-1"
              data-testid="chat-message-column"
            >
              {messages.map((message, messageIndex) => {
                const previousMessage =
                  messageIndex > 0 ? messages[messageIndex - 1] : null;
                const showDateDivider =
                  !previousMessage ||
                  messageDayKey(previousMessage.created_at) !==
                    messageDayKey(message.created_at);
                const isOwner = message.sender_user?.role === "owner";
                const agent = message.sender_agent;
                const isAgentSender =
                  !isOwner &&
                  (Boolean(agent) ||
                    message.sender_user?.role === "operator" ||
                    Boolean(
                      message.sender_user?.full_name &&
                        /^operator\s+\S/i.test(message.sender_user.full_name.trim())
                    ));
                const senderName = formatActorDisplayName({
                  agent,
                  user: message.sender_user,
                  fallback: t("chat.userFallback"),
                });
                const avatarName = isAgentSender
                  ? getAgentDisplayParts(
                      agent ?? { name: message.sender_user?.full_name }
                    ).baseName
                  : senderName;
                const avatarUrl =
                  message.sender_user?.avatar_url ?? agent?.avatar_url ?? null;
                const attachments = message.attachments ?? [];
                const imageAttachments = attachments.filter((att) =>
                  isInlinePreviewImageMime(att.mime_type)
                );
                const fileAttachments = attachments.filter(
                  (att) => !isInlinePreviewImageMime(att.mime_type)
                );

                return (
                  <Fragment key={message.id}>
                    {showDateDivider ? (
                      <li
                        aria-hidden="true"
                        data-testid="chat-date-divider"
                        className="flex items-center gap-3 px-1 pb-1 pt-4 first:pt-1"
                      >
                        <span className="h-px flex-1 bg-[var(--border-subtle)]" />
                        <span className="shrink-0 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-0.5 text-[12px] font-semibold text-[var(--text-secondary)] dark:border-slate-700 dark:bg-[var(--bg-rail)] dark:text-slate-300">
                          {formatDateDivider(message.created_at, locale)}
                        </span>
                        <span className="h-px flex-1 bg-[var(--border-subtle)]" />
                      </li>
                    ) : null}
                  <li
                    id={`msg-${message.id}`}
                    data-testid="chat-message-item"
                    data-message-id={message.id}
                    onContextMenu={(e) => {
                      // Ada teks terpilih: biarkan menu bawaan browser
                      // (salin seleksi) yang muncul, seperti di Muse.
                      if (window.getSelection()?.toString()) return;
                      e.preventDefault();
                      // Android menembakkan contextmenu susulan sesudah tekan
                      // lama; menu sudah dibuka timer, jangan dibuka ulang.
                      if (longPressFiredRef.current) return;
                      openMessageMenu(message, e.clientX, e.clientY);
                    }}
                    onTouchStart={(e) => {
                      const touch = e.touches[0];
                      longPressFiredRef.current = false;
                      longPressStartRef.current = {
                        x: touch.clientX,
                        y: touch.clientY,
                      };
                      cancelLongPress();
                      longPressTimerRef.current = window.setTimeout(() => {
                        longPressFiredRef.current = true;
                        suppressMenuCloseUntilRef.current = Date.now() + 1000;
                        navigator.vibrate?.(10);
                        openMessageMenu(message, touch.clientX, touch.clientY);
                      }, 450);
                    }}
                    onTouchMove={(e) => {
                      if (longPressFiredRef.current) return;
                      const start = longPressStartRef.current;
                      const touch = e.touches[0];
                      if (
                        start &&
                        touch &&
                        longPressMovedBeyond(start, {
                          x: touch.clientX,
                          y: touch.clientY,
                        })
                      ) {
                        cancelLongPress();
                      }
                    }}
                    onTouchEnd={(e) => {
                      cancelLongPress();
                      if (longPressFiredRef.current) {
                        // Cegah klik sintetis saat jari diangkat mendarat di
                        // backdrop menu dan langsung menutupnya.
                        e.preventDefault();
                        suppressMenuCloseUntilRef.current = Date.now() + 700;
                      }
                      longPressStartRef.current = null;
                    }}
                    onTouchCancel={() => {
                      cancelLongPress();
                      longPressStartRef.current = null;
                    }}
                    className={`group relative flex select-none items-start lg:select-text gap-2.5 rounded-lg px-2 py-1.5 transition-colors [-webkit-touch-callout:none] ${
                      highlightedMessageId === message.id
                        ? "bg-[var(--bg-raised)] ring-1 ring-[var(--border-strong,var(--border-subtle))]"
                        : ""
                    }`}
                  >
                    <UserAvatar
                      name={avatarName}
                      avatarUrl={avatarUrl}
                      brandColor={agent?.brand_color ?? null}
                      sizeClassName="h-8 w-8 text-[12px]"
                      roundedClassName="rounded-full"
                      className="mt-0.5 shadow-2xs"
                      testId="chat-sender-avatar"
                    />

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-1.5 leading-tight">
                        <span
                          className="text-[14px] font-semibold text-slate-950 dark:text-slate-50"
                          data-testid="chat-sender-name"
                        >
                          {isAgentSender ? (
                            <AgentDisplayName
                              agent={agent ?? { name: message.sender_user?.full_name }}
                            />
                          ) : (
                            senderName
                          )}
                        </span>

                        {isOwner ? (
                          <span
                            data-testid="chat-sender-badge"
                            className="inline-flex items-center gap-1 self-center rounded-md bg-slate-200/80 px-1.5 py-0.5 text-[11px] font-semibold leading-none text-slate-700 dark:bg-slate-700/70 dark:text-slate-200"
                          >
                            <svg
                              viewBox="0 0 24 24"
                              fill="currentColor"
                              className="h-3 w-3 text-amber-500"
                              aria-hidden="true"
                            >
                              <path d="M3 18h18M4.5 16.5 3 7l5.5 4L12 5l3.5 6L21 7l-1.5 9.5h-15Z" />
                            </svg>
                            Owner
                          </span>
                        ) : null}

                        <time
                          dateTime={message.created_at}
                          className="text-[11px] text-slate-400 dark:text-[var(--text-secondary)]"
                        >
                          {formatMessageTime(message.created_at, locale)}
                        </time>
                      </div>

                      {message.reply_to ? (
                        <button
                          type="button"
                          data-testid="chat-message-quote"
                          onClick={() => jumpToMessage(message.reply_to!.id)}
                          className="mt-1 block w-fit max-w-full rounded-xl bg-[var(--bg-raised)] px-3 py-1.5 text-left opacity-80 transition-opacity hover:opacity-100 dark:bg-slate-800/50"
                        >
                          <span className="block text-[11px] font-medium text-[var(--text-muted)]">
                            {t("chat.replyingTo", { name: message.reply_to.sender_name })}
                          </span>
                          <span className="block truncate text-[13px] text-[var(--text-secondary)]">
                            {message.reply_to.content}
                          </span>
                        </button>
                      ) : message.quote_context ? (
                        <div
                          data-testid="chat-message-quote"
                          className="mt-1 w-fit max-w-full rounded-xl bg-[var(--bg-raised)] px-3 py-1.5 opacity-80 dark:bg-slate-800/50"
                        >
                          <span className="block text-[11px] font-medium text-[var(--text-muted)]">
                            {t("chat.respondingToReport")}
                          </span>
                          <span className="block truncate text-[13px] text-[var(--text-secondary)]">
                            {message.quote_context}
                          </span>
                        </div>
                      ) : null}

                      {message.content.trim().length > 0 ||
                      attachments.length > 0 ? (
                        <div
                          data-testid="chat-message-bubble"
                          className="mt-1 w-fit max-w-full rounded-2xl bg-[var(--bg-raised)] px-3.5 py-2.5 dark:bg-slate-800/70"
                        >
                      {message.content.trim().length > 0 ? (
                        <p
                          className="whitespace-pre-wrap break-words text-[16px] leading-[1.5] text-slate-800 dark:text-slate-200"
                          data-testid="chat-message-content"
                        >
                          {message.content}
                        </p>
                      ) : null}

                      {attachments.length > 0 ? (
                        <div
                          data-testid="chat-message-attachments"
                          className={`${message.content.trim().length > 0 ? "mt-2" : ""} space-y-2`}
                        >
                          {imageAttachments.length > 0 ? (
                            <div className="flex flex-wrap gap-2">
                              {imageAttachments.map((att) => (
                                <div
                                  key={att.id}
                                  data-testid="chat-attachment-image-card"
                                  data-attachment-id={att.id}
                                  className="max-w-full overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] shadow-2xs sm:max-w-[260px] dark:bg-[var(--bg-rail)]"
                                >
                                  <button
                                    type="button"
                                    onClick={() => setLightboxImage(att)}
                                    data-testid="chat-attachment-image-preview"
                                    className="block w-full bg-[var(--bg-raised)] text-left focus:outline-none focus:ring-2 focus:ring-slate-400 dark:bg-slate-800"
                                    aria-label={t("chat.viewImagePreview", { name: att.file_name })}
                                  >
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img
                                      src={`/api/attachments/${att.id}/download?inline=1`}
                                      alt={att.file_name}
                                      loading="lazy"
                                      className="max-h-48 w-full object-cover transition-opacity hover:opacity-95"
                                    />
                                  </button>
                                  <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[12px]">
                                    <div className="min-w-0 flex-1">
                                      <p
                                        className="truncate font-medium text-slate-800 dark:text-slate-200"
                                        data-testid="chat-attachment-name"
                                      >
                                        {att.file_name}
                                      </p>
                                      <p
                                        className="text-slate-400 dark:text-[var(--text-secondary)]"
                                        data-testid="chat-attachment-size"
                                      >
                                        {formatFileSize(att.size_bytes)}
                                      </p>
                                    </div>
                                    <a
                                      href={`/api/attachments/${att.id}/download`}
                                      data-testid="chat-attachment-download"
                                      className="shrink-0 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-page)] px-2 py-1 font-semibold text-slate-700 hover:bg-[var(--bg-raised)] dark:bg-slate-800/70 dark:text-slate-300 dark:hover:bg-slate-800"
                                    >
                                      {t("chat.download")}
                                    </a>
                                  </div>
                                </div>
                              ))}
                            </div>
                          ) : null}

                          {fileAttachments.length > 0 ? (
                            <div className="flex flex-wrap gap-2">
                              {fileAttachments.map((att) => (
                                <div
                                  key={att.id}
                                  data-testid="chat-attachment-chip"
                                  data-attachment-id={att.id}
                                  className="flex max-w-full items-center gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-2 shadow-2xs dark:bg-[var(--bg-rail)]"
                                >
                                  <span
                                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-raised)] text-[var(--text-secondary)] dark:bg-slate-800"
                                    aria-hidden="true"
                                  >
                                    <svg
                                      viewBox="0 0 24 24"
                                      fill="none"
                                      stroke="currentColor"
                                      strokeWidth={1.75}
                                      className="h-4 w-4"
                                    >
                                      <path
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m2.25 0H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z"
                                      />
                                    </svg>
                                  </span>
                                  <div className="min-w-0 flex-1">
                                    <p
                                      className="truncate text-xs font-semibold text-[var(--text-primary)]"
                                      data-testid="chat-attachment-name"
                                    >
                                      {att.file_name}
                                    </p>
                                    <p
                                      className="text-[12px] text-[var(--text-muted)] dark:text-[var(--text-secondary)]"
                                      data-testid="chat-attachment-size"
                                    >
                                      {formatFileSize(att.size_bytes)}
                                    </p>
                                  </div>
                                  <a
                                    href={`/api/attachments/${att.id}/download`}
                                    data-testid="chat-attachment-download"
                                    className="inline-flex min-h-8 shrink-0 items-center rounded-lg border border-slate-300 bg-[var(--bg-card)] px-2.5 text-xs font-semibold text-slate-800 hover:bg-[var(--bg-raised)] dark:border-slate-700 dark:bg-[var(--bg-rail)] dark:text-slate-200 dark:hover:bg-slate-800"
                                  >
                                    {t("chat.download")}
                                  </a>
                                </div>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      ) : null}
                        </div>
                      ) : null}

                      {lastOwnMessage &&
                      message.id === lastOwnMessage.id &&
                      readReceiptsText ? (
                        <p
                          data-testid="chat-read-receipts"
                          data-read-state={
                            readReceipts.length > 0 ? "read" : "unread"
                          }
                          className="mt-1.5 text-[12px] leading-relaxed text-slate-400 dark:text-[var(--text-secondary)]"
                        >
                          {readReceiptsText}
                        </p>
                      ) : null}
                    </div>

                  </li>
                  </Fragment>
                );
              })}
            </ol>
          )}
          {/* Penanda aktivitas agent yang masih segar (<= 120 detik), di dalam
              main content sejajar kolom pesan, seperti indikator mengetik */}
          {activeIndicators.length > 0 ? (
            <div
              data-testid="chat-agent-activity-bar"
              role="status"
              aria-live="polite"
              className="mx-auto w-full max-w-[760px] px-2 pt-2"
            >
              <ul className="flex flex-wrap items-center gap-x-4 gap-y-1">
                {activeIndicators.map((item) => {
                  const agent = item.agent!;
                  const isWorking = item.effective_state === "working";
                  const agentDisplayName = formatAgentDisplayName(agent);
                  const baseText = isWorking
                    ? t("chat.agentWorking", { name: agentDisplayName })
                    : t("chat.agentReading", { name: agentDisplayName });
                  const detailText = item.effective_detail ?? null;

                  return (
                    <li
                      key={item.agent_id}
                      data-testid="chat-agent-activity-item"
                      data-agent-slug={agent.slug}
                      data-activity-state={item.effective_state}
                      className="flex min-w-0 max-w-full items-center gap-2 text-xs text-[var(--text-secondary)]"
                    >
                      <span
                        className="h-2 w-2 shrink-0 animate-pulse rounded-full"
                        style={{ backgroundColor: agent.brand_color }}
                        aria-hidden="true"
                      />
                      <span className="shrink-0 font-medium text-slate-700 dark:text-slate-300">{baseText}</span>
                      {detailText ? (
                        <span
                          title={detailText}
                          className="min-w-0 truncate text-[var(--text-muted)] dark:text-[var(--text-secondary)]"
                        >
                          · {detailText}
                        </span>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
        </div>

        {hasUnreadBelow ? (
          <button
            type="button"
            onClick={() => {
              setHasUnreadBelow(false);
              scrollToBottom("smooth");
            }}
            data-testid="chat-scroll-new-btn"
            className={buttonClasses("secondary", "sm", "base", "absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full! px-3.5! shadow-md")}
          >
            {t("chat.newMessagesBelow")}
          </button>
        ) : null}
      </div>

      {messageMenu ? (
        <>
          <button
            type="button"
            aria-label={t("chat.closeMessageMenu")}
            data-testid="chat-message-menu-backdrop"
            className="fixed inset-0 z-[70] cursor-default"
            onClick={() => {
              if (
                shouldSuppressMenuClose(suppressMenuCloseUntilRef.current, Date.now())
              ) {
                return;
              }
              setMessageMenu(null);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              if (
                shouldSuppressMenuClose(suppressMenuCloseUntilRef.current, Date.now())
              ) {
                return;
              }
              setMessageMenu(null);
            }}
          />
          <div
            role="menu"
            data-testid="chat-message-menu"
            className="fixed z-[80] w-48 overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-1.5 shadow-lg dark:bg-[var(--bg-rail)]"
            style={{ left: messageMenu.x, top: messageMenu.y }}
          >
            {!readOnly ? (
              <button
                type="button"
                role="menuitem"
                data-testid="chat-reply-button"
                className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[15px] text-[var(--text-primary)] hover:bg-[var(--bg-raised)] active:bg-[var(--bg-raised)]"
                onClick={() => {
                  startReply(messageMenu.message);
                  setMessageMenu(null);
                }}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} className="h-4 w-4" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 15 3 9m0 0 6-6M3 9h12a6 6 0 0 1 6 6v3" />
                </svg>
                {t("chat.reply")}
              </button>
            ) : null}
            <button
              type="button"
              role="menuitem"
              data-testid="chat-copy-button"
              className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[15px] text-[var(--text-primary)] hover:bg-[var(--bg-raised)] active:bg-[var(--bg-raised)]"
              onClick={() => void copyMessageText(messageMenu.message)}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} className="h-4 w-4" aria-hidden="true">
                <rect x="9" y="9" width="11" height="11" rx="2" />
                <path strokeLinecap="round" d="M5 15V6a2 2 0 0 1 2-2h9" />
              </svg>
              {t("chat.copy")}
            </button>
          </div>
        </>
      ) : null}

      {copiedFeedback ? (
        <div
          role="status"
          data-testid="chat-copied-feedback"
          className="fixed bottom-24 left-1/2 z-50 -translate-x-1/2 rounded-full bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white shadow-md dark:bg-slate-100 dark:text-slate-950"
        >
          {t("chat.copied")}
        </div>
      ) : null}

      {/* Kotak tulis pesan atau pemberitahuan mode hanya lihat */}
      {readOnly && readOnlyReason === "preview" ? (
        <div
          data-testid="chat-readonly-composer"
          className="relative shrink-0 px-3 pb-3 pt-1.5 sm:px-5 sm:pb-4 min-[760px]:pr-[calc(1.25rem+var(--chat-sbw,0px))]"
        >
          <div
            aria-hidden="true"
            data-testid="chat-composer-fade"
            className="pointer-events-none absolute inset-x-0 -top-10 z-0 h-10 bg-[linear-gradient(to_top,var(--bg-card)_0%,rgba(255,255,255,0)_100%)] dark:bg-[linear-gradient(to_top,var(--bg-page)_0%,rgba(18,18,18,0)_100%)]"
          />
          <div
            className="relative z-10 mx-auto w-full max-w-[760px]"
            data-testid="chat-composer-column"
          >
            <div className="rounded-[24px] border border-[var(--border-subtle)] bg-slate-50/90 opacity-85 shadow-xs dark:border-slate-800 dark:bg-[var(--bg-rail)]/80">
              <div className="flex items-center gap-1 px-1.5 py-1.5">
                <button
                  type="button"
                  aria-disabled="true"
                  data-preview-disabled="true"
                  aria-label={t("chat.attachFile")}
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--text-muted)]"
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2}
                    className="h-5 w-5"
                    aria-hidden="true"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M12 4.5v15m7.5-7.5h-15"
                    />
                  </svg>
                </button>
                <input
                  type="text"
                  readOnly
                  aria-disabled="true"
                  data-preview-disabled="true"
                  value=""
                  aria-label={composerPlaceholder}
                  data-testid="chat-input"
                  placeholder={composerPlaceholder}
                  className="min-h-9 min-w-0 flex-1 bg-transparent px-1.5 py-1.5 text-[15px] text-[var(--text-muted)] placeholder:text-slate-400 outline-none dark:placeholder:text-slate-500"
                />
                <button
                  type="button"
                  aria-disabled="true"
                  data-preview-disabled="true"
                  data-testid="chat-send-btn"
                  aria-label={t("chat.sendMessage")}
                  className={buttonClasses("secondary", "base", "circle", "rounded-full!")}
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2.2}
                    className="h-4.5 w-4.5"
                    aria-hidden="true"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M12 19.5v-15m0 0l-6.75 6.75M12 4.5l6.75 6.75"
                    />
                  </svg>
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : readOnly ? (
        <div
          data-testid="chat-readonly-notice"
          role="status"
          className="shrink-0 border-t border-[var(--border-subtle)] bg-slate-50/80 px-3.5 py-3 text-xs text-[var(--text-secondary)] sm:px-4 dark:bg-slate-800/60 dark:text-slate-300"
        >
          <p className="font-semibold text-slate-700 dark:text-slate-200">
            {readOnlyReason === "owner_only_write"
              ? t("chat.ownerOnlyTitle")
              : t("chat.readOnlyTitle")}
          </p>
          <p className="mt-0.5 text-[12px] text-[var(--text-muted)] dark:text-[var(--text-secondary)]">
            {readOnlyReason === "owner_only_write"
              ? t("chat.ownerOnlyBody")
              : t("chat.readOnlyBody")}
          </p>
        </div>
      ) : (
      <form
        onSubmit={handleFormSubmit}
        className="relative shrink-0 px-3 pb-3 pt-1.5 sm:px-5 sm:pb-4 min-[760px]:pr-[calc(1.25rem+var(--chat-sbw,0px))]"
      >
        <div
          aria-hidden="true"
          data-testid="chat-composer-fade"
          className="pointer-events-none absolute inset-x-0 -top-10 h-10 z-0 bg-[linear-gradient(to_top,var(--bg-card)_0%,rgba(255,255,255,0)_100%)] dark:bg-[linear-gradient(to_top,var(--bg-page)_0%,rgba(18,18,18,0)_100%)]"
        />
        <div
          className="relative z-10 mx-auto w-full max-w-[760px]"
          data-testid="chat-composer-column"
        >
        {replyTarget ? (
          <div
            data-testid="chat-reply-target"
            className="relative mb-2 rounded-2xl bg-[var(--bg-raised)] px-4 py-3 pr-11 dark:bg-[#2A2A2C]"
          >
            <p className="text-[12px] font-normal text-[var(--text-muted)]">
              {t("chat.replyingTo", {
                name: formatActorDisplayName({
                  agent: replyTarget.sender_agent,
                  user: replyTarget.sender_user,
                  fallback: t("chat.userFallback"),
                }),
              })}
            </p>
            <p className="mt-0.5 line-clamp-2 whitespace-pre-wrap text-[14px] leading-snug text-slate-800 dark:text-[#E8E8E8]">
              {replyTarget.content.trim() || t("chat.attachmentOnly")}
            </p>
            <button
              type="button"
              aria-label={t("chat.cancelReply")}
              data-testid="chat-reply-target-dismiss"
              onClick={() => setReplyTarget(null)}
              className="absolute right-2.5 top-2.5 flex h-6 w-6 items-center justify-center rounded-full bg-slate-200 text-[var(--text-secondary)] hover:bg-slate-300 dark:bg-[#3A3A3C] dark:text-[#CCCCCC] dark:hover:bg-[#48484A]"
            >
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                <path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
            </button>
          </div>
        ) : null}

        {activeReplyContext ? (
          <div
            data-testid="chat-reply-context"
            className="relative mb-2 rounded-2xl bg-[var(--bg-raised)] px-4 py-3 pr-11 dark:bg-[#2A2A2C]"
          >
            <p className="text-[12px] font-normal text-[var(--text-muted)]">
              {t("chat.respondingToReport")}
            </p>
            <p className="mt-0.5 line-clamp-2 whitespace-pre-wrap text-[14px] leading-snug text-slate-800 dark:text-[#E8E8E8]">
              {activeReplyContext.trim()}
            </p>
            <button
              type="button"
              aria-label={t("chat.removeReplyContext")}
              data-testid="chat-reply-context-dismiss"
              onClick={() => setActiveReplyContext("")}
              className="absolute right-2.5 top-2.5 flex h-6 w-6 items-center justify-center rounded-full bg-slate-200 text-[var(--text-secondary)] hover:bg-slate-300 dark:bg-[#3A3A3C] dark:text-[#CCCCCC] dark:hover:bg-[#48484A]"
            >
              <svg
                width="12"
                height="12"
                viewBox="0 0 12 12"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M2 2l8 8M10 2l-8 8"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          </div>
        ) : null}

        {sendError ? (
          <p
            role="alert"
            data-testid="chat-send-error"
            className="mb-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200"
          >
            {sendError}
          </p>
        ) : null}

        {dictationError ? (
          <p
            role="alert"
            data-testid="chat-dictation-error"
            className="mb-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200"
          >
            {dictationError}
          </p>
        ) : null}

        {isListening ? (
          <div
            role="status"
            aria-live="polite"
            data-testid="chat-dictation-status"
            className="mb-2 flex items-center gap-2 text-xs font-medium text-rose-700 dark:text-rose-300"
          >
            <span
              className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-rose-600"
              aria-hidden="true"
            />
            <span>
              {t("chat.listening")}
            </span>
          </div>
        ) : null}

        <div className="rounded-[24px] border border-slate-300 bg-[var(--bg-card)] shadow-xs transition-colors focus-within:border-slate-400 dark:border-slate-700 dark:bg-[var(--bg-rail)] dark:focus-within:border-slate-600">
        {/* Chip berkas lampiran yang dipilih sebelum pesan dikirim */}
        {pendingAttachments.length > 0 ? (
          <div
            data-testid="chat-pending-attachments"
            className="flex flex-wrap gap-2 px-3 pt-2.5"
          >
            {pendingAttachments.map((item) => {
              const isError = item.status === "error";
              const isUploading = item.status === "uploading";
              return (
                <div
                  key={item.localId}
                  data-testid="chat-pending-attachment-chip"
                  data-upload-status={item.status}
                  className={`flex max-w-full items-center gap-2 rounded-xl border px-2.5 py-1.5 text-xs ${
                    isError
                      ? "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200"
                      : "border-[var(--border-subtle)] bg-[var(--bg-card)] text-slate-800 shadow-2xs dark:bg-[var(--bg-rail)] dark:text-slate-200"
                  }`}
                >
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      isError
                        ? "bg-rose-500"
                        : isUploading
                          ? "animate-pulse bg-amber-500"
                          : "bg-emerald-500"
                    }`}
                    aria-hidden="true"
                  />
                  <span
                    className="max-w-[150px] truncate font-medium sm:max-w-[220px]"
                    title={item.fileName}
                  >
                    {item.fileName}
                  </span>
                  <span className="shrink-0 text-[12px] text-[var(--text-muted)] dark:text-[var(--text-secondary)]">
                    {isUploading
                      ? t("chat.uploading")
                      : isError
                        ? t("chat.failed")
                        : formatFileSize(item.sizeBytes)}
                  </span>
                  <button
                    type="button"
                    onClick={() => removePendingAttachment(item.localId)}
                    data-testid="chat-pending-attachment-remove"
                    aria-label={t("chat.cancelAttachment", { name: item.fileName })}
                    className="ml-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-raised)] hover:text-[var(--text-primary)] dark:text-[var(--text-secondary)] dark:hover:bg-slate-800"
                  >
                    <svg
                      viewBox="0 0 20 20"
                      fill="currentColor"
                      className="h-3.5 w-3.5"
                      aria-hidden="true"
                    >
                      <path d="M6.28 5.22a.75.75 0 00-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 101.06 1.06L10 11.06l3.72 3.72a.75.75 0 101.06-1.06L11.06 10l3.72-3.72a.75.75 0 00-1.06-1.06L10 8.94 6.28 5.22z" />
                    </svg>
                  </button>
                </div>
              );
            })}
          </div>
        ) : null}

        <input
          ref={fileInputRef}
          type="file"
          multiple
          onChange={handleFileInputChange}
          data-testid="chat-file-input"
          aria-label={t("chat.chooseAttachment")}
          className="hidden"
        />

        <div className="flex items-end gap-1 px-1.5 py-1.5">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={
              sending || activeAttachmentCount >= MAX_ATTACHMENTS_PER_MESSAGE
            }
            data-testid="chat-attach-btn"
            aria-label={t("chat.attachFile")}
            title={t("chat.attachFileTitle")}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-raised)] hover:text-slate-950 disabled:cursor-not-allowed disabled:opacity-45 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              className="h-5 w-5"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M12 4.5v15m7.5-7.5h-15"
              />
            </svg>
          </button>

          <label htmlFor="chat-composer" className="sr-only">
            {composerPlaceholder}
          </label>
          <textarea
            ref={composerTextareaRef}
            id="chat-composer"
            data-testid="chat-input"
            rows={1}
            value={draft}
            onChange={(e) => {
              const nextValue = e.target.value;
              draftRef.current = nextValue;
              if (isListening || shouldKeepListeningRef.current) {
                dictationBaseRef.current = nextValue;
                dictationInterimRef.current = "";
              }
              setDraft(nextValue);
              if (sendError) setSendError(null);
              if (dictationError) setDictationError(null);
            }}
            onKeyDown={handleKeyDown}
            placeholder={composerPlaceholder}
            disabled={sending}
            className="max-h-48 min-h-9 min-w-0 flex-1 resize-none bg-transparent px-1.5 py-1.5 text-[16px] leading-[1.45] text-[var(--text-primary)] placeholder:text-slate-400 outline-none disabled:opacity-60 dark:placeholder:text-slate-500"
          />

          <button
              type="button"
              onClick={toggleDictation}
              disabled={sending}
              data-testid="chat-dictation-button"
              data-listening={isListening ? "true" : "false"}
              data-speech-supported={speechSupported ? "true" : "false"}
              aria-label={t("chat.dictation")}
              aria-pressed={isListening}
              title={
                isListening
                  ? t("chat.dictationStop")
                  : speechSupported
                    ? t(locale === "en" ? "chat.dictationTitleEn" : "chat.dictationTitleId")
                    : t("chat.dictationUnavailable")
              }
              className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                isListening
                  ? "animate-pulse bg-rose-600 text-white shadow-xs ring-2 ring-rose-300 hover:bg-rose-700 dark:ring-rose-700/80"
                  : "text-[var(--text-secondary)] hover:bg-[var(--bg-raised)] hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
              }`}
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.8}
                className="h-4 w-4"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M12 18.75a6 6 0 006-6v-1.5m-6 7.5a6 6 0 01-6-6v-1.5m6 7.5v3.75m-3.75 0h7.5M12 15.75a3 3 0 01-3-3V4.5a3 3 0 116 0v8.25a3 3 0 01-3 3z"
                />
              </svg>
          </button>

          <button
              type="submit"
              data-testid="chat-send-btn"
              disabled={!canSend}
              aria-label={t("chat.sendMessage")}
              title={t("chat.sendMessage")}
              className={buttonClasses("secondary", "base", "circle", "rounded-full!")}
            >
              {sending || hasUploadingAttachments ? (
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  className="h-4.5 w-4.5 animate-spin"
                  aria-hidden="true"
                >
                  <circle
                    cx="12"
                    cy="12"
                    r="9"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    className="opacity-25"
                  />
                  <path
                    d="M21 12a9 9 0 00-9-9"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                  />
                </svg>
              ) : (
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2.2}
                  className="h-4.5 w-4.5"
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M12 19.5v-15m0 0l-6.75 6.75M12 4.5l6.75 6.75"
                  />
                </svg>
              )}
              <span className="sr-only">{t("chat.send")}</span>
          </button>
        </div>
        </div>
        </div>
      </form>
      )}

      {/* Lightbox pratinjau gambar */}
      {lightboxImage ? (
        <div
          data-testid="chat-image-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={t("chat.previewOf", { name: lightboxImage.file_name })}
          onClick={() => setLightboxImage(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[90dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-[var(--bg-card)] shadow-2xl dark:bg-[var(--bg-rail)]"
          >
            <div className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-slate-950 dark:text-slate-50">
                  {lightboxImage.file_name}
                </p>
                <p className="text-xs text-[var(--text-muted)] dark:text-[var(--text-secondary)]">
                  {formatFileSize(lightboxImage.size_bytes)}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <a
                  href={`/api/attachments/${lightboxImage.id}/download`}
                  className="inline-flex min-h-9 items-center rounded-lg border border-slate-300 bg-[var(--bg-card)] px-3 text-xs font-semibold text-slate-800 hover:bg-[var(--bg-raised)] dark:border-slate-700 dark:bg-[var(--bg-rail)] dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  {t("chat.download")}
                </a>
                <button
                  type="button"
                  onClick={() => setLightboxImage(null)}
                  data-testid="chat-image-lightbox-close"
                  className={buttonClasses("secondary", "base", "base", "text-xs!")}
                >
                  {t("chat.close")}
                </button>
              </div>
            </div>
            <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-[var(--bg-raised)] p-4 dark:bg-slate-800">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={`/api/attachments/${lightboxImage.id}/download?inline=1`}
                alt={lightboxImage.file_name}
                className="max-h-[72dvh] max-w-full rounded-lg object-contain"
              />
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
