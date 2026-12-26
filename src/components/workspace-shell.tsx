"use client";

import {
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";
import Link from "next/link";
import {
  previewDisabledProps,
  useAppPathname,
  useAppRouter,
  useAppSearchParams,
  useIsPreview,
} from "@/lib/preview/navigation-context";
import { signOut } from "@/app/login/actions";
import {
  ActivitySidebar,
  ApprovalsSidebar,
  ChatDmSidebar,
  ChatMembersSection,
  SearchSidebar,
  SectionSidebar,
  SIDEBAR_SECTION_LABEL_CLASS,
  SidebarAccordionHeader,
  StatusSidebar,
} from "@/components/contextual-sidebars";
import {
  ADD_AGENT_MODAL_EVENT,
  AddAgentModal,
} from "@/components/add-agent-modal";
import { MuseOSLogo } from "@/components/museos-logo";
import {
  RailActivityIcon,
  RailAgentIcon,
  RailChatIcon,
  RailHomeIcon,
  RailSearchIcon,
} from "@/components/rail-icons";
import {
  QUICK_CREATE_PROJECT_EVENT,
  QuickCreateProjectDialog,
} from "@/components/quick-create-project-dialog";
import { DivisionDialog } from "@/components/division-dialog";
import { DivisionMembersModal } from "@/components/division-members-modal";
import { CreateGeneralChannelDialog } from "@/components/create-general-channel-dialog";
import {
  ArchiveGeneralChannelDialog,
  ManageGeneralChannelsDialog,
} from "@/components/general-channels-dialogs";
import { persistAndApplyTheme, readStoredThemePreference, type ThemePreference } from "@/lib/theme";
import { useLanguage } from "@/components/language-provider";
import type { Locale, MessageKey } from "@/lib/i18n";
import { CHANNEL_NAME_MAX_LENGTH } from "@/lib/workspace/channels";
import {
  canArchiveGeneralChannel,
  reorderIdsByTarget,
  type SidebarOrderSection,
} from "@/lib/workspace/sidebar-order";
import { AgentDisplayName } from "@/components/agent-display-name";
import { UserAvatar } from "@/components/user-avatar";
import { AvatarChangeOverlay } from "@/components/avatar-upload-button";
import {
  formatActorDisplayName,
  formatAgentDisplayName,
  getAgentDisplayParts,
} from "@/lib/workspace/agent-display-name";
import type { CurrentProfile } from "@/lib/auth/profile";
import type {
  ShellRecentReportItem,
  ShellRoutineItem,
  ShellUnreadInboxItem,
  WorkspaceAgent,
  WorkspaceAgentDmItem,
  WorkspaceChannel,
  WorkspaceDmTarget,
} from "@/lib/workspace/data";
import { APPROVAL_STATUS_LABELS } from "@/lib/workspace/approvals";
import type { AgentInboxItem } from "@/lib/workspace/inbox";
import type { AgentPresenceItem } from "@/lib/workspace/presence";
import {
  CHANNEL_ACTIVITY_UPDATED_EVENT,
  type ChannelActivityUpdatedDetail,
  type ChannelAgentActivity,
} from "@/lib/workspace/channel-activity";
import type { ProjectItem } from "@/lib/workspace/projects";

type SidebarContext =
  | "home"
  | "chat"
  | "agents"
  | "activity"
  | "status"
  | "approvals"
  | "search"
  | "context"
  | "default";

interface WorkspaceShellProps {
  profile: CurrentProfile;
  channels: WorkspaceChannel[];
  agents: WorkspaceAgent[];
  dmTargets: WorkspaceDmTarget[];
  agentDmChannels?: WorkspaceAgentDmItem[];
  initialInboxUnreadCount: number;
  initialUnreadInboxItems: ShellUnreadInboxItem[];
  channelMemberAgentIds: Record<string, string[]>;
  channelMemberRoles?: Record<string, Record<string, string>>;
  initialRecentReports: ShellRecentReportItem[];
  routines: ShellRoutineItem[];
  initialChannelUnread: Record<string, number>;
  initialPendingApprovalsCount: number;
  initialUrgentUnreadCount: number;
  initialAgentPresence: AgentPresenceItem[];
  initialChannelActivities: Record<string, ChannelAgentActivity[]>;
  children: React.ReactNode;
}

function getActiveChannelSlug(pathname: string): string | null {
  const match = pathname.match(/^\/channels\/([^/]+)/);
  if (match) {
    return decodeURIComponent(match[1]);
  }
  return null;
}

function getActiveDmSlug(pathname: string): string | null {
  const match = pathname.match(/^\/dm\/([^/]+)/);
  if (match) {
    return decodeURIComponent(match[1]);
  }
  return null;
}

function getSidebarContext(pathname: string): SidebarContext {
  if (
    pathname === "/dashboard" ||
    pathname === "/" ||
    pathname.startsWith("/channels/") ||
    pathname === "/context" ||
    pathname === "/projects" ||
    pathname.startsWith("/projects/")
  ) {
    return "home";
  }
  if (pathname === "/dm" || pathname.startsWith("/dm/")) {
    return "chat";
  }
  if (pathname === "/agents" || pathname.startsWith("/agents/")) {
    return "agents";
  }
  if (pathname === "/inbox") return "activity";
  if (pathname === "/approvals") return "activity";
  if (pathname === "/notifications") return "activity";
  if (pathname === "/status") return "status";
  if (pathname === "/search") return "search";
  if (pathname === "/rutinitas" || pathname === "/calendar") return "home";
  return "default";
}

/** Judul tampil kanal sistem per bahasa; slug dan data tidak berubah. */
function channelDisplayLabel(
  name: string,
  slug: string | undefined,
  t: (key: MessageKey) => string
): string {
  const overrides: Record<string, string> = {
    umum: t("sidebar.channelGeneral"),
    pengumuman: t("sidebar.channelAnnouncements"),
    rutinitas: t("sidebar.channelRoutines"),
  };
  if (slug && overrides[slug]) return overrides[slug];
  return `#${name
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9-]/g, "")}`;
}

function roleLabel(role: CurrentProfile["role"]): string {
  return role === "owner" ? "Owner" : "Operator";
}

function toShellUnreadItems(
  items: AgentInboxItem[],
  agentMap: Map<string, WorkspaceAgent>,
  t: (key: MessageKey) => string
): ShellUnreadInboxItem[] {
  return items
    .filter((item) => item.status === "unread")
    .slice(0, 10)
    .map((item) => {
      const ag = agentMap.get(item.agent_id) ?? null;
      const isApproval = item.source_type === "approval_decision";
      return {
        id: item.id,
        agent_id: item.agent_id,
        agent_slug: ag?.slug ?? null,
        agent_name: ag?.name ?? null,
        source_type: item.source_type,
        task_title: isApproval
          ? (item.approval?.title ?? t("inbox.approvalDecision"))
          : (item.task?.title ?? t("inbox.projectTask")),
        project_name: isApproval
          ? item.approval
            ? APPROVAL_STATUS_LABELS[item.approval.decision]
            : t("inbox.approval")
          : (item.project?.name ?? t("inbox.project")),
        created_at: item.created_at,
      };
    });
}

export function WorkspaceShell({
  profile,
  channels,
  agents,
  dmTargets,
  agentDmChannels = [],
  initialInboxUnreadCount,
  initialUnreadInboxItems,
  channelMemberAgentIds,
  channelMemberRoles = {},
  initialRecentReports,
  routines,
  initialChannelUnread,
  initialPendingApprovalsCount,
  initialUrgentUnreadCount,
  initialAgentPresence,
  initialChannelActivities,
  children,
}: WorkspaceShellProps) {
  const pathname = useAppPathname();
  const searchParams = useAppSearchParams();
  const router = useAppRouter();
  const isPreview = useIsPreview();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [quickCreateProjectOpen, setQuickCreateProjectOpen] = useState(false);
  const [createGeneralChannelOpen, setCreateGeneralChannelOpen] = useState(false);
  const [manageGeneralChannelsOpen, setManageGeneralChannelsOpen] = useState(false);
  const [archiveChannelTarget, setArchiveChannelTarget] =
    useState<WorkspaceChannel | null>(null);
  const [openGeneralMenuSlug, setOpenGeneralMenuSlug] = useState<string | null>(
    null
  );
  const generalMenuRef = useRef<HTMLDivElement | null>(null);
  const [locallyArchivedChannelIds, setLocallyArchivedChannelIds] = useState<
    string[]
  >([]);
  const [localSectionOrder, setLocalSectionOrder] = useState<
    Partial<Record<SidebarOrderSection, string[]>>
  >({});
  const [dragState, setDragState] = useState<{
    section: SidebarOrderSection;
    sourceId: string;
  } | null>(null);
  const [dropTarget, setDropTarget] = useState<{
    section: SidebarOrderSection;
    targetId: string;
    position: "before" | "after";
  } | null>(null);
  const [addAgentModalOpen, setAddAgentModalOpen] = useState(false);
  const [divisionDialogState, setDivisionDialogState] = useState<{
    open: boolean;
    mode: "create" | "edit";
    channel: WorkspaceChannel | null;
  }>({ open: false, mode: "create", channel: null });
  const [divisionMembersModalChannel, setDivisionMembersModalChannel] =
    useState<WorkspaceChannel | null>(null);
  const [renamingTarget, setRenamingTarget] = useState<{
    channel: WorkspaceChannel;
    source: "sidebar" | "header";
  } | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [renameSaving, setRenameSaving] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);
  const renameCancelledRef = useRef(false);
  const renameSavingRef = useRef(false);
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const pendingChannelNavTimerRef = useRef<number | null>(null);
  const [localChannelMutations, setLocalChannelMutations] = useState<{
    forChannelsProp: WorkspaceChannel[];
    added: WorkspaceChannel[];
    updatedById: Record<string, Partial<WorkspaceChannel>>;
  } | null>(null);
  const [localMemberAgentIds, setLocalMemberAgentIds] = useState<
    Record<string, string[]>
  >({});
  const [localMemberRoles, setLocalMemberRoles] = useState<
    Record<string, Record<string, string>>
  >({});
  const [sidebarQuery, setSidebarQuery] = useState("");
  const [collapsedSections, setCollapsedSections] = useState<{
    division: boolean;
    routines: boolean;
    project: boolean;
    dm: boolean;
    agentDm: boolean;
  }>({
    division: false,
    routines: false,
    project: false,
    dm: false,
    agentDm: false,
  });
  const toggleSection = (key: keyof typeof collapsedSections) => {
    setCollapsedSections((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  };
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [channelUnread, setChannelUnread] =
    useState<Record<string, number>>(initialChannelUnread);
  const [bellRows, setBellRows] = useState<
    Array<{ labelKey: MessageKey; count: number; href: string }> | null
  >(null);
  const bellRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!bellOpen) return;
    function handlePointerDown(event: MouseEvent) {
      if (bellRef.current && !bellRef.current.contains(event.target as Node)) {
        setBellOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setBellOpen(false);
    }
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    fetch("/api/notifications?summary=1", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((raw: unknown) => {
        const data = raw as { attention?: Record<string, number> } | null;
        const a = data?.attention;
        if (!a) return;
        setBellRows(
          (
            [
              { labelKey: "header.approvalsWaiting", count: a.pending_approvals, href: "/approvals?status=pending" },
              { labelKey: "header.reportBlockers", count: a.report_blockers, href: "/rutinitas?view=laporan" },
              { labelKey: "header.unreadNotifications", count: a.unread_notifications, href: "/notifications?filter=unread" },
            ] as Array<{ labelKey: MessageKey; count: number; href: string }>
          ).filter((row) => row.count > 0)
        );
      })
      .catch(() => undefined);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [bellOpen]);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [languageOpen, setLanguageOpen] = useState(false);
  const { locale, setLocale, t } = useLanguage();
  const [askAiOpen, setAskAiOpen] = useState(false);
  const [themePreference, setThemePreference] = useState<ThemePreference>("system");
  const profileMenuRef = useRef<HTMLDivElement | null>(null);
  const profileButtonRef = useRef<HTMLButtonElement | null>(null);
  const [channelInfoOpen, setChannelInfoOpen] = useState(false);
  const channelInfoRef = useRef<HTMLDivElement | null>(null);
  const channelInfoButtonRef = useRef<HTMLButtonElement | null>(null);
  const channelInfoHoverTimerRef = useRef<number | null>(null);
  const channelInfoOpenedByHoverAtRef = useRef<number>(0);
  const [liveUnreadCount, setLiveUnreadCount] = useState<number | null>(null);
  const inboxUnreadCount = liveUnreadCount ?? initialInboxUnreadCount;
  const [liveUnreadInboxItems, setLiveUnreadInboxItems] = useState<
    ShellUnreadInboxItem[] | null
  >(null);
  void liveUnreadInboxItems;
  const [livePendingApprovalsCount, setLivePendingApprovalsCount] = useState<
    number | null
  >(null);
  const pendingApprovalsCount =
    livePendingApprovalsCount ?? initialPendingApprovalsCount;
  const [liveUrgentUnreadCount, setLiveUrgentUnreadCount] = useState<
    number | null
  >(null);
  const urgentUnreadCount = liveUrgentUnreadCount ?? initialUrgentUnreadCount;
  const [liveAgentPresence, setLiveAgentPresence] = useState<
    AgentPresenceItem[] | null
  >(null);
  const agentPresence = liveAgentPresence ?? initialAgentPresence;
  // Aktivitas agent kanal yang sedang dibuka, disiarkan oleh ChannelChat
  // (Task 49). Dipakai daftar anggota untuk kalimat kegiatan yang hidup.
  // Nilai awal dari layout (per slug kanal); siaran langsung menimpanya
  // begitu ChannelChat kanal/DM yang dibuka terpasang. Siaran dicatat
  // bersama pathname saat diterima, supaya kalimat kanal lama tidak
  // terbawa sesudah pindah halaman.
  const [liveChannelActivities, setLiveChannelActivities] = useState<{
    pathname: string;
    activities: ChannelAgentActivity[];
  } | null>(null);
  const [fallbackProjectMemberIds, setFallbackProjectMemberIds] = useState<
    Record<string, string[]>
  >({});
  const [locallyArchivedProjectIds, setLocallyArchivedProjectIds] = useState<
    string[]
  >([]);

  const agentById = useMemo(
    () => new Map(agents.map((a) => [a.id, a])),
    [agents]
  );

  const sidebarContext = getSidebarContext(pathname);

  const [prevSidebarContext, setPrevSidebarContext] =
    useState(sidebarContext);
  if (prevSidebarContext !== sidebarContext) {
    setPrevSidebarContext(sidebarContext);
    setSidebarQuery("");
  }

  const [prevPathname, setPrevPathname] = useState(pathname);
  if (prevPathname !== pathname) {
    setPrevPathname(pathname);
    setChannelInfoOpen(false);
    if (
      renamingTarget &&
      !(
        renamingTarget.source === "sidebar" &&
        pathname === `/channels/${renamingTarget.channel.slug}`
      )
    ) {
      setRenamingTarget(null);
    }
  }

  useEffect(() => {
    return () => {
      if (pendingChannelNavTimerRef.current !== null) {
        window.clearTimeout(pendingChannelNavTimerRef.current);
        pendingChannelNavTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!renamingTarget) return;
    renameInputRef.current?.focus();
    renameInputRef.current?.select();
  }, [renamingTarget]);

  // Dengarkan pemicu pembukaan dialog buat proyek cepat (dari Dashboard Owner)
  // dan pop-up tambah agent 3 langkah (dari menu Agent)
  useEffect(() => {
    if (profile.role !== "owner" || isPreview) return;

    function handleOpenQuickCreateProject() {
      setDrawerOpen(false);
      setQuickCreateProjectOpen(true);
    }

    function handleOpenAddAgentModal() {
      setDrawerOpen(false);
      setAddAgentModalOpen(true);
    }

    function handleProjectArchived(event: Event) {
      const custom = event as CustomEvent<{ projectId?: string }>;
      const archivedProjectId = custom.detail?.projectId;
      if (typeof archivedProjectId !== "string" || !archivedProjectId) return;
      setLocallyArchivedProjectIds((prev) =>
        prev.includes(archivedProjectId) ? prev : [...prev, archivedProjectId]
      );
    }

    window.addEventListener(
      QUICK_CREATE_PROJECT_EVENT,
      handleOpenQuickCreateProject
    );
    window.addEventListener(ADD_AGENT_MODAL_EVENT, handleOpenAddAgentModal);
    window.addEventListener("museos:project-archived", handleProjectArchived);
    return () => {
      window.removeEventListener(
        QUICK_CREATE_PROJECT_EVENT,
        handleOpenQuickCreateProject
      );
      window.removeEventListener(
        ADD_AGENT_MODAL_EVENT,
        handleOpenAddAgentModal
      );
      window.removeEventListener(
        "museos:project-archived",
        handleProjectArchived
      );
    };
  }, [profile.role, isPreview]);

  const lastHeartbeatAtRef = useRef<number>(0);

  // Detak jantung kehadiran (setiap 30 detik & saat berpindah halaman dengan jeda minimal 15 detik).
  // Respons POST /api/presence sudah mengembalikan daftar kehadiran tim terbaru sehingga tidak perlu
  // polling GET /api/presence terpisah setiap 15 detik.
  useEffect(() => {
    if (isPreview) return;
    let active = true;

    async function sendHeartbeat(force = false) {
      if (typeof document !== "undefined" && document.hidden) return;
      const nowMs = Date.now();
      if (!force && nowMs - lastHeartbeatAtRef.current < 15000) return;
      lastHeartbeatAtRef.current = nowMs;
      try {
        const res = await fetch("/api/presence", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
          cache: "no-store",
        });
        if (!res.ok || !active) return;
        const data = (await res.json()) as { agents?: AgentPresenceItem[] };
        if (active && Array.isArray(data.agents)) {
          setLiveAgentPresence(data.agents);
        }
      } catch {
        // Abaikan gangguan sementara pada detak jantung kehadiran
      }
    }

    void sendHeartbeat(false);

    const heartbeatTimer = setInterval(() => {
      void sendHeartbeat(true);
    }, 30000);

    return () => {
      active = false;
      clearInterval(heartbeatTimer);
    };
  }, [pathname, isPreview]);

  // Dengarkan siaran aktivitas agent kanal yang sedang dibuka (Task 49).
  useEffect(() => {
    function handleChannelActivity(event: Event) {
      const custom = event as CustomEvent<ChannelActivityUpdatedDetail>;
      if (!custom.detail || !Array.isArray(custom.detail.activities)) return;
      setLiveChannelActivities({
        pathname,
        activities: custom.detail.activities,
      });
    }

    window.addEventListener(
      CHANNEL_ACTIVITY_UPDATED_EVENT,
      handleChannelActivity
    );
    return () => {
      window.removeEventListener(
        CHANNEL_ACTIVITY_UPDATED_EVENT,
        handleChannelActivity
      );
    };
  }, [pathname]);

  useEffect(() => {
    function handleNotificationsEvent(event: Event) {
      const custom = event as CustomEvent<{
        badgeCount?: number;
        unreadCount?: number;
      }>;
      if (typeof custom.detail?.badgeCount === "number") {
        setLiveUrgentUnreadCount(custom.detail.badgeCount);
      } else if (typeof custom.detail?.unreadCount === "number") {
        setLiveUrgentUnreadCount(custom.detail.unreadCount);
      }
    }

    window.addEventListener(
      "museos:notifications-unread-updated",
      handleNotificationsEvent
    );

    if (isPreview) {
      return () => {
        window.removeEventListener(
          "museos:notifications-unread-updated",
          handleNotificationsEvent
        );
      };
    }

    let active = true;
    async function pollNotificationsCount() {
      if (typeof document !== "undefined" && document.hidden) return;
      try {
        const res = await fetch("/api/notifications?summary=1", {
          cache: "no-store",
        });
        if (!res.ok || !active) return;
        const data = (await res.json()) as {
          badgeCount?: number;
          unreadCount?: number;
          unreadCompletionsCount?: number;
          pendingApprovalsCount?: number;
          attention?: { overdue_tasks?: number };
          channelUnread?: Record<string, number>;
        };
        if (!active) return;
        if (typeof data.badgeCount === "number") {
          setLiveUrgentUnreadCount(data.badgeCount);
        } else if (typeof data.unreadCount === "number") {
          setLiveUrgentUnreadCount(data.unreadCount);
        }
        if (
          profile.role === "owner" &&
          typeof data.pendingApprovalsCount === "number"
        ) {
          setLivePendingApprovalsCount(data.pendingApprovalsCount);
        }
        if (data.channelUnread) setChannelUnread(data.channelUnread);
      } catch {
        // Abaikan kegagalan sementara pada polling badge Notifikasi
      }
    }

    function handleApprovalsUpdated() {
      void pollNotificationsCount();
    }

    window.addEventListener(
      "museos:approvals-pending-updated",
      handleApprovalsUpdated
    );

    void pollNotificationsCount();
    const interval = setInterval(pollNotificationsCount, 45000);
    return () => {
      active = false;
      clearInterval(interval);
      window.removeEventListener(
        "museos:notifications-unread-updated",
        handleNotificationsEvent
      );
      window.removeEventListener(
        "museos:approvals-pending-updated",
        handleApprovalsUpdated
      );
    };
  }, [profile.role, isPreview]);

  // Polling badge dan daftar item Inbox belum dibaca (memakai ulang /api/inbox yang sudah ada)
  useEffect(() => {
    if (profile.role !== "operator" || !profile.agent_id) return;

    function handleUnreadEvent(event: Event) {
      const custom = event as CustomEvent<{
        unreadCount?: number;
        readItemId?: string;
        items?: AgentInboxItem[];
      }>;
      if (typeof custom.detail?.unreadCount === "number") {
        setLiveUnreadCount(custom.detail.unreadCount);
      }
      if (Array.isArray(custom.detail?.items)) {
        setLiveUnreadInboxItems(
          toShellUnreadItems(custom.detail.items, agentById, t)
        );
      } else if (typeof custom.detail?.readItemId === "string") {
        const readId = custom.detail.readItemId;
        setLiveUnreadInboxItems((prev) => {
          const base = prev ?? initialUnreadInboxItems;
          return base.filter((it) => it.id !== readId);
        });
      }
    }

    window.addEventListener("museos:inbox-unread-updated", handleUnreadEvent);

    let active = true;
    async function pollUnreadCount() {
      if (typeof document !== "undefined" && document.hidden) return;
      try {
        const res = await fetch("/api/inbox", { cache: "no-store" });
        if (!res.ok || !active) return;
        const data = (await res.json()) as {
          unreadCount?: number;
          items?: AgentInboxItem[];
        };
        if (!active) return;
        if (typeof data.unreadCount === "number") {
          setLiveUnreadCount(data.unreadCount);
        }
        if (Array.isArray(data.items)) {
          setLiveUnreadInboxItems(toShellUnreadItems(data.items, agentById, t));
        }
      } catch {
        // Abaikan kegagalan sementara pada polling badge Inbox
      }
    }

    if (sidebarContext === "activity") {
      void pollUnreadCount();
    }

    const interval = setInterval(pollUnreadCount, 45000);
    return () => {
      active = false;
      clearInterval(interval);
      window.removeEventListener(
        "museos:inbox-unread-updated",
        handleUnreadEvent
      );
    };
  }, [
    profile.role,
    profile.agent_id,
    sidebarContext,
    agentById,
    initialUnreadInboxItems,
    t,
  ]);

  // Dengarkan pembaruan instan jumlah persetujuan menunggu (polling periodik sudah
  // digabung ke /api/notifications?summary=1 agar tidak menembak /api/approvals penuh).
  useEffect(() => {
    if (profile.role !== "owner") return;

    function handlePendingEvent(event: Event) {
      const custom = event as CustomEvent<{ pendingCount?: number }>;
      if (typeof custom.detail?.pendingCount === "number") {
        setLivePendingApprovalsCount(custom.detail.pendingCount);
      }
    }

    window.addEventListener(
      "museos:approvals-pending-updated",
      handlePendingEvent
    );

    return () => {
      window.removeEventListener(
        "museos:approvals-pending-updated",
        handlePendingEvent
      );
    };
  }, [profile.role]);

  const mergedChannels = useMemo(() => {
    const applyArchivedFlag = (list: WorkspaceChannel[]) => {
      const archivedChannelSet =
        locallyArchivedChannelIds.length > 0
          ? new Set(locallyArchivedChannelIds)
          : null;
      const archivedProjectSet =
        locallyArchivedProjectIds.length > 0
          ? new Set(locallyArchivedProjectIds)
          : null;
      if (!archivedChannelSet && !archivedProjectSet) return list;
      return list
        .filter((ch) => !archivedChannelSet || !archivedChannelSet.has(ch.id))
        .map((ch) =>
          archivedProjectSet &&
          ch.kind === "project" &&
          ch.project_id &&
          archivedProjectSet.has(ch.project_id)
            ? { ...ch, project_archived: true }
            : ch
        );
    };

    if (
      !localChannelMutations ||
      channels !== localChannelMutations.forChannelsProp
    ) {
      return applyArchivedFlag(channels);
    }
    const base = channels.map((ch) => {
      const patch = localChannelMutations.updatedById[ch.id];
      return patch ? { ...ch, ...patch } : ch;
    });
    const existingIds = new Set(base.map((ch) => ch.id));
    const additions = localChannelMutations.added
      .filter((ch) => !existingIds.has(ch.id))
      .map((ch) => {
        const patch = localChannelMutations.updatedById[ch.id];
        return patch ? { ...ch, ...patch } : ch;
      });
    return applyArchivedFlag([...base, ...additions]);
  }, [
    channels,
    localChannelMutations,
    locallyArchivedProjectIds,
    locallyArchivedChannelIds,
  ]);

  const effectiveChannelMemberAgentIds = useMemo(() => {
    if (Object.keys(localMemberAgentIds).length === 0) {
      return channelMemberAgentIds;
    }
    return { ...channelMemberAgentIds, ...localMemberAgentIds };
  }, [channelMemberAgentIds, localMemberAgentIds]);

  const effectiveChannelMemberRoles = useMemo(() => {
    if (Object.keys(localMemberRoles).length === 0) {
      return channelMemberRoles;
    }
    return { ...channelMemberRoles, ...localMemberRoles };
  }, [channelMemberRoles, localMemberRoles]);

  const activeSlug = getActiveChannelSlug(pathname);
  const activeChannel =
    mergedChannels.find((channel) => channel.slug === activeSlug) ?? null;

  const activeDmSlug = getActiveDmSlug(pathname);
  const activeDmTarget =
    dmTargets.find((target) => target.dm_slug === activeDmSlug) ?? null;
  const activeAgentDm =
    profile.role === "owner"
      ? (agentDmChannels.find((item) => item.slug === activeDmSlug) ?? null)
      : null;

  // Fallback jika channel proyek baru dibuat saat layout sudah terpasang
  useEffect(() => {
    if (
      !activeChannel ||
      activeChannel.kind !== "project" ||
      !activeChannel.project_id
    ) {
      return;
    }
    if (channelMemberAgentIds[activeChannel.id] !== undefined) return;
    if (fallbackProjectMemberIds[activeChannel.id] !== undefined) return;

    let active = true;
    async function loadProjectMembers() {
      try {
        const res = await fetch("/api/projects", { cache: "no-store" });
        if (!res.ok || !active) return;
        const data = (await res.json()) as { projects?: ProjectItem[] };
        if (!active || !Array.isArray(data.projects)) return;
        const matched = data.projects.find(
          (p) => p.id === activeChannel!.project_id
        );
        if (matched) {
          setFallbackProjectMemberIds((prev) => ({
            ...prev,
            [activeChannel!.id]: matched.member_agent_ids,
          }));
        }
      } catch {
        // Abaikan
      }
    }
    void loadProjectMembers();
    return () => {
      active = false;
    };
  }, [activeChannel, channelMemberAgentIds, fallbackProjectMemberIds]);

  const applySectionOrder = <T extends { id: string }>(
    section: SidebarOrderSection,
    items: T[]
  ): T[] => {
    const orderedIds = localSectionOrder[section];
    if (!orderedIds || orderedIds.length === 0) return items;
    const byId = new Map(items.map((item) => [item.id, item]));
    const result: T[] = [];
    for (const id of orderedIds) {
      const found = byId.get(id);
      if (found) {
        result.push(found);
        byId.delete(id);
      }
    }
    for (const leftover of byId.values()) {
      result.push(leftover);
    }
    return result;
  };

  const generalChannels = applySectionOrder(
    "general",
    mergedChannels.filter((channel) => channel.kind === "general")
  );
  const divisionChannels = applySectionOrder(
    "division",
    mergedChannels.filter((channel) => channel.kind === "division")
  );
  const projectChannels = applySectionOrder(
    "project",
    mergedChannels.filter(
      (channel) => channel.kind === "project" && !channel.project_archived
    )
  );
  const orderedRoutines = applySectionOrder("routines", routines);

  const sidebarQueryNormalized = sidebarQuery.trim().toLowerCase();
  const isSearchingSidebar = sidebarQueryNormalized.length > 0;
  const matchesSidebarQuery = (name: string) =>
    !isSearchingSidebar ||
    name.toLowerCase().includes(sidebarQueryNormalized);
  const visibleGeneralChannels = generalChannels.filter((channel) =>
    matchesSidebarQuery(channel.name)
  );
  const showKonteksBersama =
    matchesSidebarQuery("Konteks Bersama") ||
    matchesSidebarQuery("Shared Context") ||
    matchesSidebarQuery("#otak-bersama") ||
    matchesSidebarQuery("#shared-context");
  const visibleDivisionChannels = divisionChannels.filter((channel) =>
    matchesSidebarQuery(channel.name)
  );
  const visibleProjectChannels = projectChannels.filter((channel) =>
    matchesSidebarQuery(channel.name)
  );
  const visibleDmTargets = dmTargets.filter(
    (target) =>
      matchesSidebarQuery(target.display_name) ||
      matchesSidebarQuery(target.target_key)
  );
  const visibleAgentDmChannels = agentDmChannels.filter(
    (item) =>
      matchesSidebarQuery(item.label) ||
      item.participants.some(
        (p) => matchesSidebarQuery(p.name) || matchesSidebarQuery(p.slug)
      )
  );
  const sidebarSearchHasNoResult =
    isSearchingSidebar &&
    visibleGeneralChannels.length === 0 &&
    !showKonteksBersama &&
    visibleDivisionChannels.length === 0 &&
    visibleProjectChannels.length === 0 &&
    visibleDmTargets.length === 0 &&
    visibleAgentDmChannels.length === 0;
  const showSidebarSearch =
    sidebarContext === "chat" ||
    sidebarContext === "home" ||
    sidebarContext === "default";

  const isDashboardPage = pathname === "/dashboard";
  const isDmHubPage = pathname === "/dm";
  const isStatusPage = pathname === "/status";
  const isStandupPage = pathname === "/standup";
  const isSearchPage = pathname === "/search";
  const isRoutinesPage = pathname === "/rutinitas";
  const routineView = isRoutinesPage ? searchParams.get("view") : null;
  const routineId = isRoutinesPage ? searchParams.get("id") : null;
  const isRoutineList = isRoutinesPage && routineView !== "laporan" && routineView !== "template";
  const isCalendarPage = pathname === "/calendar";
  const isNotificationsPage = pathname === "/notifications";
  const isInboxPage = pathname === "/inbox";
  const isApprovalsPage = pathname === "/approvals";
  const isAgentsPage = sidebarContext === "agents";
  const isContextPage = pathname === "/context";
  const isProjectsPage = pathname === "/projects";
  const isProjectBoardPage = /^\/projects\/[^/]+\/board$/.test(pathname);
  const isProjectTimelinePage = /^\/projects\/[^/]+\/timeline$/.test(pathname);
  const isProjectFilesPage = /^\/projects\/[^/]+\/files$/.test(pathname);
  const isTaskDetailPage = /^\/projects\/[^/]+\/tasks\/[^/]+$/.test(pathname);
  const isActivitySection = sidebarContext === "activity";
  const isHomeSection = sidebarContext === "home";
  const isChatSection = sidebarContext === "chat";

  const firstChannelHref =
    mergedChannels.length > 0 ? `/channels/${mergedChannels[0].slug}` : "/";
  const homeHref = profile.role === "owner" ? "/dashboard" : firstChannelHref;
  const chatHref = "/dm";

  // Daftar anggota agent di sidebar hanya untuk DM; anggota kanal ditampilkan
  // di dropdown judul kanal pada top bar.
  const showChatMembers =
    sidebarContext === "chat" &&
    (Boolean(activeDmTarget) || Boolean(activeAgentDm));

  const currentChatMembers: WorkspaceAgent[] = useMemo(() => {
    if (activeDmTarget) {
      if (activeDmTarget.is_owner) return [];
      const matched = agents.find((a) => a.slug === activeDmTarget.target_key);
      if (matched) return [matched];
      return [
        {
          id: activeDmTarget.target_key,
          slug: activeDmTarget.target_key,
          name: activeDmTarget.display_name,
          division: activeDmTarget.subtitle,
          description: "",
          brand_color: activeDmTarget.brand_color,
          is_orchestrator: activeDmTarget.is_orchestrator,
          avatar_url: activeDmTarget.avatar_url ?? null,
        },
      ];
    }

    if (activeAgentDm) {
      return activeAgentDm.participants;
    }

    if (activeChannel) {
      const memberIds =
        effectiveChannelMemberAgentIds[activeChannel.id] ??
        fallbackProjectMemberIds[activeChannel.id] ??
        (activeChannel.kind === "division" && activeChannel.agent_id
          ? [activeChannel.agent_id]
          : []);
      const idSet = new Set(memberIds);
      return agents.filter((a) => idSet.has(a.id));
    }

    return [];
  }, [
    activeAgentDm,
    activeChannel,
    activeDmTarget,
    agents,
    effectiveChannelMemberAgentIds,
    fallbackProjectMemberIds,
  ]);

  // Kalimat kegiatan untuk daftar anggota kanal yang sedang dibuka:
  // siaran langsung ChannelChat bila masih dari halaman ini, kalau tidak
  // data awal layout (termasuk kanal DM).
  const activeActivitySlug = activeDmTarget
    ? activeDmTarget.dm_slug
    : activeChannel
      ? activeChannel.slug
      : null;
  const channelActivities =
    liveChannelActivities && liveChannelActivities.pathname === pathname
      ? liveChannelActivities.activities
      : activeActivitySlug
        ? (initialChannelActivities[activeActivitySlug] ?? [])
        : [];

  useEffect(() => {
    if (!profileMenuOpen) return;

    function handlePointerDown(event: MouseEvent) {
      if (
        profileMenuRef.current &&
        !profileMenuRef.current.contains(event.target as Node)
      ) {
        setProfileMenuOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setProfileMenuOpen(false);
        profileButtonRef.current?.focus();
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [profileMenuOpen]);

  useEffect(() => {
    if (!openGeneralMenuSlug) return;

    function handlePointerDown(event: MouseEvent) {
      if (
        generalMenuRef.current &&
        !generalMenuRef.current.contains(event.target as Node)
      ) {
        setOpenGeneralMenuSlug(null);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpenGeneralMenuSlug(null);
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [openGeneralMenuSlug]);

  useEffect(() => {
    if (!channelInfoOpen) return;

    function handlePointerDown(event: MouseEvent) {
      if (
        channelInfoRef.current &&
        !channelInfoRef.current.contains(event.target as Node)
      ) {
        setChannelInfoOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setChannelInfoOpen(false);
        channelInfoButtonRef.current?.focus();
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [channelInfoOpen]);

  const headerTitle = isAgentsPage
    ? t("header.agents")
    : isStatusPage
      ? t("header.systemStatus")
      : isDmHubPage
        ? t("sidebar.directMessages")
        : isNotificationsPage
          ? t("header.activity")
          : isStandupPage
            ? t("header.standupRoom")
            : isCalendarPage
              ? t("header.sharedCalendar")
              : isRoutinesPage
                ? t("sidebar.routines")
              : isSearchPage
                  ? t("header.search")
                  : isDashboardPage
                    ? t("header.dashboard")
                    : isContextPage
                        ? t("sidebar.sharedContext")
                        : isApprovalsPage
                          ? t("header.approvals")
                          : isInboxPage
                            ? "Inbox"
                            : isTaskDetailPage
                              ? t("header.taskDetail")
                              : isProjectFilesPage
                                ? t("header.projectFiles")
                                : isProjectTimelinePage
                                  ? t("header.timeline")
                                  : isProjectBoardPage
                                    ? t("header.taskBoard")
                                    : isProjectsPage
                                      ? t("header.projects")
                                      : activeDmTarget
                                        ? `DM: ${activeDmTarget.display_name}`
                                        : activeAgentDm
                                          ? `DM: ${activeAgentDm.label}`
                                          : activeChannel
                                            ? channelDisplayLabel(activeChannel.name, activeChannel.slug, t)
                                            : "Workspace";

  // Breadcrumb top bar: pengguna selalu tahu sedang di mana dan punya
  // jalan pulang ke akar konteksnya.
  const breadcrumb: Array<{ label: string; href?: string }> = (() => {
    // Halaman akar: judul main content sudah mewakili, top bar kosong.
    if (["/dashboard", "/agents", "/approvals", "/notifications", "/rutinitas", "/calendar", "/divisi"].includes(pathname))
      return [];
    if (pathname === "/inbox")
      return [{ label: t("header.activity"), href: "/notifications" }, { label: "Inbox" }];
    if (pathname === "/projects")
      return [{ label: t("header.dashboard"), href: "/dashboard" }, { label: t("header.projects") }];
    if (pathname.startsWith("/projects/")) {
      if (searchParams.get("from") === "rutinitas") {
        const routine = searchParams.get("routine");
        return [
          {
            label: t("sidebar.routines"),
            href: routine
              ? `/rutinitas?view=template&id=${encodeURIComponent(routine)}`
              : "/rutinitas",
          },
          { label: headerTitle },
        ];
      }
      return [{ label: t("header.projects"), href: "/projects" }, { label: headerTitle }];
    }
    if (pathname === "/agents/tokens")
      return [{ label: t("header.agents"), href: "/agents" }, { label: t("header.apiTokens") }];
    if (pathname === "/agents/new")
      return [{ label: t("header.agents"), href: "/agents" }, { label: t("header.registerAgent") }];
    if (pathname.startsWith("/agents/")) {
      const slug = decodeURIComponent(pathname.split("/")[2] ?? "");
      const matchedAgent = agents.find((a) => a.slug === slug) ?? null;
      const label = matchedAgent
        ? getAgentDisplayParts(matchedAgent).baseName
        : slug
          ? slug.charAt(0).toUpperCase() + slug.slice(1)
          : t("header.agentDetail");
      return [{ label: t("header.agents"), href: "/agents" }, { label }];
    }
    return [{ label: headerTitle }];
  })();

  const headerAccentColor = activeDmTarget
    ? activeDmTarget.brand_color
    : activeAgentDm?.participants[0]?.brand_color ??
      activeChannel?.agent?.brand_color ??
      null;

  const isChatPage =
    pathname.startsWith("/channels/") || pathname.startsWith("/dm/");
  const hasChannelInfo = Boolean(
    activeChannel || activeDmTarget || activeAgentDm
  );
  const channelKindLabel = activeAgentDm
    ? t("sidebar.agentDms")
    : activeDmTarget
      ? t("sidebar.directMessages")
      : activeChannel?.kind === "general"
        ? t("header.channelGeneralKind")
        : activeChannel?.kind === "division"
          ? t("header.channelDivisionKind")
          : activeChannel?.kind === "project"
            ? t("header.channelProjectKind")
            : t("sidebar.directMessages");
  const channelInfoDescription = activeAgentDm
    ? t("header.agentDmDescription", {
        names: activeAgentDm.participants
          .map((participant) => formatAgentDisplayName(participant))
          .join(` ${t("header.and")} `),
      })
    : activeDmTarget
      ? t("header.dmDescription", { name: activeDmTarget.display_name })
      : (activeChannel?.description ?? null);

  const railItemClass = (active: boolean) =>
    `group relative flex h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[10px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 dark:focus-visible:ring-slate-400 lg:h-11 lg:w-11 lg:flex-none lg:gap-0 lg:rounded-full lg:px-0 lg:py-0 ${
      active
        ? "bg-slate-200 font-semibold text-slate-950 dark:bg-slate-800 dark:text-white"
        : "text-slate-600 hover:bg-slate-200/70 hover:text-slate-950 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-100"
    }`;

  const railTooltipClass =
    "pointer-events-none absolute left-full top-1/2 z-50 ml-3 hidden -translate-y-1/2 whitespace-nowrap rounded-md bg-slate-800 px-2.5 py-1 text-[13px] font-medium text-white opacity-0 shadow-lg transition-opacity duration-150 group-hover:opacity-100 dark:bg-slate-700 lg:block";

  const closeDrawer = () => setDrawerOpen(false);

  const clearPendingChannelNav = () => {
    if (pendingChannelNavTimerRef.current !== null) {
      window.clearTimeout(pendingChannelNavTimerRef.current);
      pendingChannelNavTimerRef.current = null;
    }
  };

  const handleSidebarChannelLinkClick = (
    event: ReactMouseEvent<HTMLAnchorElement>,
    channel: WorkspaceChannel,
    isActive: boolean
  ) => {
    if (isPreview) {
      clearPendingChannelNav();
      closeDrawer();
      return;
    }
    if (
      profile.role !== "owner" ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      event.button !== 0 ||
      event.detail === 0
    ) {
      clearPendingChannelNav();
      closeDrawer();
      return;
    }

    // Khusus Owner: tahan navigasi single-click sebentar agar double-click
    // pada kanal non-aktif membuka input ubah judul tanpa pindah halaman.
    event.preventDefault();
    clearPendingChannelNav();

    if (event.detail >= 2) {
      return;
    }

    if (isActive) {
      closeDrawer();
      return;
    }

    pendingChannelNavTimerRef.current = window.setTimeout(() => {
      pendingChannelNavTimerRef.current = null;
      closeDrawer();
      router.push(`/channels/${channel.slug}`);
    }, 220);
  };

  const startInlineRename = (
    channel: WorkspaceChannel,
    source: "sidebar" | "header"
  ) => {
    if (isPreview || profile.role !== "owner" || channel.kind === "dm") return;
    clearPendingChannelNav();
    setChannelInfoOpen(false);
    renameCancelledRef.current = false;
    setRenameError(null);
    setRenameValue(channel.name);
    setRenamingTarget({ channel, source });
  };

  const cancelInlineRename = () => {
    renameCancelledRef.current = true;
    setRenamingTarget(null);
    setRenameError(null);
  };

  const commitInlineRename = async () => {
    if (
      renameCancelledRef.current ||
      !renamingTarget ||
      renameSavingRef.current
    ) {
      return;
    }
    const { channel } = renamingTarget;
    const trimmed = renameValue.trim();
    if (!trimmed || trimmed === channel.name) {
      setRenamingTarget(null);
      setRenameError(null);
      return;
    }

    renameSavingRef.current = true;
    setRenameSaving(true);
    setRenameError(null);
    try {
      const res = await fetch(
        `/api/channels/${encodeURIComponent(channel.slug)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: trimmed }),
        }
      );
      const payload = (await res.json().catch(() => ({}))) as {
        channel?: WorkspaceChannel;
        error?: string;
      };
      if (!res.ok || !payload.channel) {
        setRenameError(payload.error ?? t("sidebar.renameFailed"));
        return;
      }

      const nextName = payload.channel.name;
      setLocalChannelMutations((prev) => {
        const base =
          prev && prev.forChannelsProp === channels
            ? prev
            : { forChannelsProp: channels, added: [], updatedById: {} };
        return {
          ...base,
          updatedById: {
            ...base.updatedById,
            [channel.id]: {
              ...(base.updatedById[channel.id] ?? {}),
              name: nextName,
            },
          },
        };
      });
      setRenamingTarget(null);
      router.refresh();
    } catch {
      setRenameError(t("sidebar.serverUnreachable"));
    } finally {
      renameSavingRef.current = false;
      setRenameSaving(false);
    }
  };

  const renderInlineRenameInput = (
    channel: WorkspaceChannel,
    source: "sidebar" | "header"
  ) => (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void commitInlineRename();
      }}
      className={
        source === "header"
          ? "flex min-w-0 items-center gap-1"
          : "flex min-h-9 min-w-0 flex-1 items-center gap-1 rounded-lg bg-[var(--bg-raised)] px-2 py-1 dark:bg-slate-800"
      }
    >
      <span
        className="shrink-0 text-sm text-slate-400 dark:text-slate-500"
        aria-hidden="true"
      >
        #
      </span>
      <input
        ref={renameInputRef}
        type="text"
        value={renameValue}
        onChange={(event) => {
          setRenameValue(event.target.value);
          if (renameError) setRenameError(null);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            cancelInlineRename();
          }
        }}
        onBlur={() => {
          void commitInlineRename();
        }}
        disabled={renameSaving}
        maxLength={CHANNEL_NAME_MAX_LENGTH}
        aria-label={t("sidebar.renameChannel", { name: channel.name })}
        data-testid={
          source === "header"
            ? "header-channel-rename-input"
            : `channel-rename-input-${channel.slug}`
        }
        className="min-w-0 flex-1 rounded border border-slate-400 bg-[var(--bg-card)] px-1.5 py-0.5 text-[14px] font-semibold text-slate-900 outline-none focus:border-slate-700 disabled:opacity-60 dark:border-slate-600 dark:bg-slate-950 dark:text-[var(--text-primary)] dark:focus:border-slate-300"
      />
      {renameError ? (
        <span
          role="alert"
          data-testid="channel-rename-error"
          className="sr-only"
        >
          {renameError}
        </span>
      ) : null}
    </form>
  );

  const unreadBadge = (slug: string, isActive: boolean) => {
    const count = isActive ? 0 : (channelUnread[slug] ?? 0);
    if (count <= 0) return null;
    return (
      <span
        data-testid={`channel-unread-${slug}`}
        className="ml-auto inline-flex min-w-5 shrink-0 items-center justify-center rounded-full bg-rose-600 px-1.5 py-0.5 text-[11px] font-bold leading-none text-white"
      >
        {count > 10 ? "10+" : count}
      </span>
    );
  };

  const channelLabel = (name: string, slug?: string) => channelDisplayLabel(name, slug, t);

  const canDragSidebar =
    !isPreview && profile.role === "owner" && !isSearchingSidebar && !renamingTarget;

  const handleSidebarDragStart = (
    event: ReactDragEvent<HTMLElement>,
    section: SidebarOrderSection,
    itemId: string
  ) => {
    if (!canDragSidebar) {
      event.preventDefault();
      return;
    }
    clearPendingChannelNav();
    setOpenGeneralMenuSlug(null);
    setDragState({ section, sourceId: itemId });
    setDropTarget(null);
    event.dataTransfer.effectAllowed = "move";
    try {
      event.dataTransfer.setData("text/plain", `${section}:${itemId}`);
    } catch {
      // Abaikan bila browser membatasi setData
    }
  };

  const handleSidebarDragOver = (
    event: ReactDragEvent<HTMLElement>,
    section: SidebarOrderSection,
    targetId: string
  ) => {
    if (!dragState || dragState.section !== section) {
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    if (dragState.sourceId === targetId) {
      if (dropTarget) setDropTarget(null);
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const position: "before" | "after" =
      event.clientY < rect.top + rect.height / 2 ? "before" : "after";
    if (
      !dropTarget ||
      dropTarget.section !== section ||
      dropTarget.targetId !== targetId ||
      dropTarget.position !== position
    ) {
      setDropTarget({ section, targetId, position });
    }
  };

  const handleSidebarDrop = (
    event: ReactDragEvent<HTMLElement>,
    section: SidebarOrderSection,
    targetId: string,
    currentIds: string[]
  ) => {
    if (!dragState || dragState.section !== section) {
      setDragState(null);
      setDropTarget(null);
      return;
    }
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    const position: "before" | "after" =
      dropTarget &&
      dropTarget.section === section &&
      dropTarget.targetId === targetId
        ? dropTarget.position
        : event.clientY < rect.top + rect.height / 2
          ? "before"
          : "after";

    const nextIds = reorderIdsByTarget(
      currentIds,
      dragState.sourceId,
      targetId,
      position
    );

    setDragState(null);
    setDropTarget(null);

    const unchanged =
      nextIds.length === currentIds.length &&
      nextIds.every((id, idx) => id === currentIds[idx]);
    if (unchanged) return;

    const previousIds = [...currentIds];
    setLocalSectionOrder((prev) => ({ ...prev, [section]: nextIds }));

    void fetch("/api/sidebar/order", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ section, ordered_ids: nextIds }),
    })
      .then(async (res) => {
        if (!res.ok) {
          setLocalSectionOrder((prev) => ({ ...prev, [section]: previousIds }));
          return;
        }
        const payload = (await res.json().catch(() => ({}))) as {
          persisted?: boolean;
        };
        if (payload.persisted !== false) {
          router.refresh();
        }
      })
      .catch(() => {
        setLocalSectionOrder((prev) => ({ ...prev, [section]: previousIds }));
      });
  };

  const handleSidebarDragEnd = () => {
    setDragState(null);
    setDropTarget(null);
  };

  const getDragRowIndicatorClass = (
    section: SidebarOrderSection,
    itemId: string
  ) => {
    const isDragging =
      dragState?.section === section && dragState.sourceId === itemId;
    const isDropBefore =
      dropTarget?.section === section &&
      dropTarget.targetId === itemId &&
      dropTarget.position === "before";
    const isDropAfter =
      dropTarget?.section === section &&
      dropTarget.targetId === itemId &&
      dropTarget.position === "after";
    return [
      isDragging ? "opacity-50" : "",
      isDropBefore
        ? "before:pointer-events-none before:absolute before:inset-x-2 before:top-0 before:z-10 before:h-0.5 before:rounded-full before:bg-slate-500 before:content-[''] dark:before:bg-slate-300"
        : "",
      isDropAfter
        ? "after:pointer-events-none after:absolute after:inset-x-2 after:bottom-0 after:z-10 after:h-0.5 after:rounded-full after:bg-slate-500 after:content-[''] dark:after:bg-slate-300"
        : "",
    ]
      .filter(Boolean)
      .join(" ");
  };

  const headerManageHoverClass =
    "rounded px-1.5 py-0.5 text-[11px] font-semibold transition-[opacity,background-color,color] duration-150 lg:[@media(hover:hover)]:pointer-events-none lg:[@media(hover:hover)]:opacity-0 lg:[@media(hover:hover)]:group-hover/header:pointer-events-auto lg:[@media(hover:hover)]:group-hover/header:opacity-100 lg:[@media(hover:hover)]:group-focus-within/header:pointer-events-auto lg:[@media(hover:hover)]:group-focus-within/header:opacity-100 lg:[@media(hover:hover)]:focus-visible:pointer-events-auto lg:[@media(hover:hover)]:focus-visible:opacity-100";

  const isDivisionExpanded = !collapsedSections.division || isSearchingSidebar;
  const isRoutinesExpanded = !collapsedSections.routines || isSearchingSidebar;
  const isProjectExpanded = !collapsedSections.project || isSearchingSidebar;
  const isDmExpanded = !collapsedSections.dm || isSearchingSidebar;
  const isAgentDmExpanded = !collapsedSections.agentDm || isSearchingSidebar;

  const generalSectionIds = visibleGeneralChannels.map((c) => c.id);
  const divisionSectionIds = visibleDivisionChannels.map((c) => c.id);
  const routineSectionIds = orderedRoutines.map((r) => r.id);
  const projectSectionIds = visibleProjectChannels.map((c) => c.id);

  const channelAndDmSections = (
    <>
      <section
        aria-labelledby="sidebar-general-heading"
        className={
          isSearchingSidebar &&
          visibleGeneralChannels.length === 0 &&
          !showKonteksBersama
            ? "hidden"
            : undefined
        }
      >
        <div
          data-testid="sidebar-general-header"
          className="group/header flex items-center justify-between gap-1 rounded-lg px-2 py-0.5 transition-colors hover:bg-slate-100/80 dark:hover:bg-slate-800/60"
        >
          <h2
            id="sidebar-general-heading"
            className={`${SIDEBAR_SECTION_LABEL_CLASS} py-0.5 transition-colors group-hover/header:text-slate-700 dark:group-hover/header:text-slate-200`}
          >
            {t("sidebar.general")}
          </h2>
          {profile.role === "owner" ? (
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                {...previewDisabledProps(isPreview)}
                onClick={() => {
                  if (isPreview) return;
                  closeDrawer();
                  setManageGeneralChannelsOpen(true);
                }}
                aria-label={t("sidebar.manageGeneralChannels")}
                data-testid="sidebar-general-manage-btn"
                className={`${headerManageHoverClass} text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-700/70 dark:hover:text-slate-100`}
              >
                {t("sidebar.manage")}
              </button>
              <button
                type="button"
                {...previewDisabledProps(isPreview)}
                onClick={() => {
                  if (isPreview) return;
                  closeDrawer();
                  setCreateGeneralChannelOpen(true);
                }}
                aria-label={t("sidebar.createGeneralChannel")}
                title={isPreview ? undefined : t("sidebar.createGeneralChannel")}
                data-testid="sidebar-general-create-btn"
                className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-500 transition-colors hover:bg-[var(--bg-raised)] hover:text-slate-900 dark:text-[var(--text-secondary)] dark:hover:bg-slate-800 dark:hover:text-[var(--text-primary)] lg:h-5 lg:w-5"
              >
                <svg
                  viewBox="0 0 20 20"
                  fill="currentColor"
                  className="h-3.5 w-3.5"
                  aria-hidden="true"
                >
                  <path d="M10.75 4.75a.75.75 0 00-1.5 0v4.5h-4.5a.75.75 0 000 1.5h4.5v4.5a.75.75 0 001.5 0v-4.5h4.5a.75.75 0 000-1.5h-4.5v-4.5z" />
                </svg>
              </button>
            </div>
          ) : null}
        </div>
        {visibleGeneralChannels.length > 0 || showKonteksBersama ? (
          <ul className="mt-1 space-y-0.5" data-testid="sidebar-channels-general">
            {visibleGeneralChannels.map((channel) => {
              const isActive = channel.slug === activeSlug;
              const isRenaming =
                renamingTarget?.channel.id === channel.id &&
                renamingTarget.source === "sidebar";
              const canDeleteGeneral =
                !isPreview &&
                profile.role === "owner" &&
                canArchiveGeneralChannel(channel);
              const isMenuOpen = openGeneralMenuSlug === channel.slug;
              return (
                <li
                  key={channel.id}
                  draggable={canDragSidebar && !isRenaming}
                  onDragStart={(event) =>
                    handleSidebarDragStart(event, "general", channel.id)
                  }
                  onDragOver={(event) =>
                    handleSidebarDragOver(event, "general", channel.id)
                  }
                  onDrop={(event) =>
                    handleSidebarDrop(
                      event,
                      "general",
                      channel.id,
                      generalSectionIds
                    )
                  }
                  onDragEnd={handleSidebarDragEnd}
                  data-testid={`general-row-${channel.slug}`}
                  data-drag-section="general"
                  data-drag-id={channel.id}
                  className={`group/row relative flex items-center ${getDragRowIndicatorClass("general", channel.id)}`}
                >
                  {isRenaming ? (
                    renderInlineRenameInput(channel, "sidebar")
                  ) : (
                    <>
                      <Link
                        href={`/channels/${channel.slug}`}
                        onClick={(event) =>
                          handleSidebarChannelLinkClick(event, channel, isActive)
                        }
                        onDoubleClick={(event) => {
                          if (profile.role !== "owner") return;
                          event.preventDefault();
                          event.stopPropagation();
                          startInlineRename(channel, "sidebar");
                        }}
                        onContextMenu={(event) => {
                          if (profile.role !== "owner") return;
                          event.preventDefault();
                          event.stopPropagation();
                          startInlineRename(channel, "sidebar");
                        }}
                        title={
                          profile.role === "owner"
                            ? t("sidebar.renameHint")
                            : undefined
                        }
                        aria-current={isActive ? "page" : undefined}
                        data-testid={`channel-link-${channel.slug}`}
                        data-active={isActive ? "true" : "false"}
                        className={`flex min-h-9 min-w-0 flex-1 items-center gap-1.5 rounded-lg py-1 pl-2.5 text-[15px] leading-tight transition-colors ${
                          canDeleteGeneral
                            ? isMenuOpen
                              ? "pr-9"
                              : "pr-9 lg:[@media(hover:hover)]:pr-2.5 lg:[@media(hover:hover)]:group-hover/row:pr-9 lg:[@media(hover:hover)]:group-has-[button:focus-visible]/row:pr-9"
                            : "pr-2.5"
                        } ${
                          isActive
                            ? "bg-slate-200/80 font-semibold text-slate-950 dark:bg-slate-800 dark:text-white"
                            : "font-medium text-slate-700 group-hover/row:bg-slate-100 group-hover/row:text-slate-950 dark:text-slate-300 dark:group-hover/row:bg-slate-800/60 dark:group-hover/row:text-white"
                        }`}
                      >
                        <span className="truncate">{channelLabel(channel.name, channel.slug)}</span>
                        {unreadBadge(channel.slug, isActive)}
                      </Link>
                      {canDeleteGeneral ? (
                        <div
                          ref={isMenuOpen ? generalMenuRef : null}
                          className="absolute right-1 top-1/2 -translate-y-1/2"
                        >
                          <button
                            type="button"
                            onClick={(event) => {
                              event.preventDefault();
                              event.stopPropagation();
                              setOpenGeneralMenuSlug((prev) =>
                                prev === channel.slug ? null : channel.slug
                              );
                            }}
                            aria-label={t("sidebar.channelMenu", { name: channel.name })}
                            aria-expanded={isMenuOpen}
                            aria-haspopup="menu"
                            data-testid={`general-channel-menu-btn-${channel.slug}`}
                            className={`inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition-[opacity,background-color,color] duration-150 hover:bg-slate-200/80 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 dark:text-slate-500 dark:hover:bg-slate-700/80 dark:hover:text-[var(--text-primary)] ${
                              isMenuOpen
                                ? "bg-slate-200/80 text-slate-900 opacity-100 dark:bg-slate-700/80 dark:text-white"
                                : `${isActive ? "opacity-80" : "opacity-60"} lg:[@media(hover:hover)]:pointer-events-none lg:[@media(hover:hover)]:opacity-0 lg:[@media(hover:hover)]:group-hover/row:pointer-events-auto lg:[@media(hover:hover)]:group-hover/row:opacity-100 lg:[@media(hover:hover)]:focus-visible:pointer-events-auto lg:[@media(hover:hover)]:focus-visible:opacity-100`
                            }`}
                          >
                            <svg
                              viewBox="0 0 20 20"
                              fill="currentColor"
                              className="h-4 w-4"
                              aria-hidden="true"
                            >
                              <path d="M10 3a1.5 1.5 0 110 3 1.5 1.5 0 010-3zM10 8.5a1.5 1.5 0 110 3 1.5 1.5 0 010-3zM11.5 15.5a1.5 1.5 0 10-3 0 1.5 1.5 0 003 0z" />
                            </svg>
                          </button>
                          {isMenuOpen ? (
                            <div
                              role="menu"
                              data-testid={`general-channel-menu-${channel.slug}`}
                              className="absolute right-0 top-full z-40 mt-1 w-40 rounded-xl border border-slate-200 bg-white p-1 shadow-lg dark:border-slate-700 dark:bg-slate-900"
                            >
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpenGeneralMenuSlug(null);
                                  startInlineRename(channel, "sidebar");
                                }}
                                className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                              >
                                {t("sidebar.renameAction")}
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpenGeneralMenuSlug(null);
                                  closeDrawer();
                                  setArchiveChannelTarget(channel);
                                }}
                                data-testid={`general-channel-delete-btn-${channel.slug}`}
                                className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-rose-600 transition-colors hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/50"
                              >
                                {t("sidebar.deleteChannel")}
                              </button>
                            </div>
                          ) : null}
                        </div>
                      ) : null}
                    </>
                  )}
                </li>
              );
            })}
            {showKonteksBersama ? (
              <li>
                <Link
                  href="/context"
                  onClick={closeDrawer}
                  aria-current={isContextPage ? "page" : undefined}
                  data-testid="sidebar-context-link"
                  data-active={isContextPage ? "true" : "false"}
                  className={`flex min-h-9 items-center gap-1.5 rounded-lg px-2.5 py-1 text-[15px] leading-tight transition-colors ${
                    isContextPage
                      ? "bg-slate-200/80 font-semibold text-slate-950 dark:bg-slate-800 dark:text-white"
                      : "font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-800/60 dark:hover:text-white"
                  }`}
                >
                  <span className="truncate">{t("sidebar.sharedContextChannel")}</span>
                </Link>
              </li>
            ) : null}
          </ul>
        ) : (
          <p className="mt-1 px-2 text-[12px] text-slate-400">{t("sidebar.noChannels")}</p>
        )}
      </section>

      <section
        aria-labelledby="sidebar-division-heading"
        className={
          isSearchingSidebar && visibleDivisionChannels.length === 0 ? "hidden" : undefined
        }
      >
        <SidebarAccordionHeader
          headingId="sidebar-division-heading"
          title={t("sidebar.divisions")}
          expanded={isDivisionExpanded}
          controlsId="sidebar-division-list"
          toggleTestId="sidebar-division-toggle"
          chevronTestId="sidebar-division-chevron"
          onToggle={() => toggleSection("division")}
          rightSlot={
            <>
              <Link
                href="/divisi"
                onClick={closeDrawer}
                data-testid="sidebar-division-manage-link"
                className={`${headerManageHoverClass} ${pathname === "/divisi" ? "bg-slate-200/80 text-slate-950 dark:bg-slate-800 dark:text-white" : "text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-700/70 dark:hover:text-slate-100"}`}
              >
                {t("sidebar.manage")}
              </Link>
              {profile.role === "owner" ? (
                <button
                  type="button"
                  {...previewDisabledProps(isPreview)}
                  onClick={() => {
                    if (isPreview) return;
                    closeDrawer();
                    setDivisionDialogState({
                      open: true,
                      mode: "create",
                      channel: null,
                    });
                  }}
                  aria-label={t("sidebar.createDivision")}
                  title={isPreview ? undefined : t("sidebar.createDivision")}
                  data-testid="sidebar-division-create-btn"
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-slate-500 transition-colors hover:bg-[var(--bg-raised)] hover:text-slate-900 dark:text-[var(--text-secondary)] dark:hover:bg-slate-800 dark:hover:text-[var(--text-primary)] lg:h-5 lg:w-5"
                >
                  <svg
                    viewBox="0 0 20 20"
                    fill="currentColor"
                    className="h-3.5 w-3.5"
                    aria-hidden="true"
                  >
                    <path d="M10.75 4.75a.75.75 0 00-1.5 0v4.5h-4.5a.75.75 0 000 1.5h4.5v4.5a.75.75 0 001.5 0v-4.5h4.5a.75.75 0 000-1.5h-4.5v-4.5z" />
                  </svg>
                </button>
              ) : null}
            </>
          }
        />
        {isDivisionExpanded ? (
          visibleDivisionChannels.length > 0 ? (
            <ul
              id="sidebar-division-list"
              className="mt-1 space-y-0.5"
              data-testid="sidebar-channels-division"
            >
              {visibleDivisionChannels.map((channel) => {
                const isActive = channel.slug === activeSlug;
                const isRenaming =
                  renamingTarget?.channel.id === channel.id &&
                  renamingTarget.source === "sidebar";
                return (
                  <li
                    key={channel.id}
                    draggable={canDragSidebar && !isRenaming}
                    onDragStart={(event) =>
                      handleSidebarDragStart(event, "division", channel.id)
                    }
                    onDragOver={(event) =>
                      handleSidebarDragOver(event, "division", channel.id)
                    }
                    onDrop={(event) =>
                      handleSidebarDrop(
                        event,
                        "division",
                        channel.id,
                        divisionSectionIds
                      )
                    }
                    onDragEnd={handleSidebarDragEnd}
                    data-testid={`division-row-${channel.slug}`}
                    data-drag-section="division"
                    data-drag-id={channel.id}
                    className={`group/row relative flex items-center ${getDragRowIndicatorClass("division", channel.id)}`}
                  >
                    {isRenaming ? (
                      renderInlineRenameInput(channel, "sidebar")
                    ) : (
                      <>
                        <Link
                          href={`/channels/${channel.slug}`}
                          onClick={(event) =>
                            handleSidebarChannelLinkClick(
                              event,
                              channel,
                              isActive
                            )
                          }
                          onDoubleClick={(event) => {
                            if (profile.role !== "owner") return;
                            event.preventDefault();
                            event.stopPropagation();
                            startInlineRename(channel, "sidebar");
                          }}
                          onContextMenu={(event) => {
                            if (profile.role !== "owner") return;
                            event.preventDefault();
                            event.stopPropagation();
                            startInlineRename(channel, "sidebar");
                          }}
                          title={
                            profile.role === "owner"
                              ? t("sidebar.renameHint")
                              : undefined
                          }
                          aria-current={isActive ? "page" : undefined}
                          data-testid={`channel-link-${channel.slug}`}
                          data-active={isActive ? "true" : "false"}
                          className={`flex min-h-9 min-w-0 flex-1 items-center gap-1.5 rounded-lg py-1 pl-2.5 text-[15px] leading-tight transition-colors ${
                            profile.role === "owner"
                              ? "pr-9 lg:[@media(hover:hover)]:pr-2.5 lg:[@media(hover:hover)]:group-hover/row:pr-9 lg:[@media(hover:hover)]:group-has-[button:focus-visible]/row:pr-9"
                              : "pr-2.5"
                          } ${
                            isActive
                              ? "bg-slate-100 font-semibold text-slate-950 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-50 dark:ring-slate-700"
                              : "font-medium text-slate-700 group-hover/row:bg-slate-100 group-hover/row:text-slate-950 dark:text-slate-300 dark:group-hover/row:bg-slate-800/60 dark:group-hover/row:text-white"
                          }`}
                        >
                          <span className="truncate">{channelLabel(channel.name, channel.slug)}</span>
                      {unreadBadge(channel.slug, isActive)}
                        </Link>
                        {profile.role === "owner" && !isPreview ? (
                          <button
                            type="button"
                            onClick={() => {
                              closeDrawer();
                              setDivisionMembersModalChannel(channel);
                            }}
                            aria-label={t("sidebar.addMemberTo", { name: channel.name })}
                            title={t("sidebar.addMember")}
                            data-testid={`division-add-member-btn-${channel.slug}`}
                            className={`absolute right-1 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 transition-[opacity,background-color,color] duration-150 hover:bg-slate-200/80 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 dark:text-slate-500 dark:hover:bg-slate-700/80 dark:hover:text-[var(--text-primary)] ${
                              isActive ? "opacity-80" : "opacity-60"
                            } lg:[@media(hover:hover)]:pointer-events-none lg:[@media(hover:hover)]:opacity-0 lg:[@media(hover:hover)]:group-hover/row:pointer-events-auto lg:[@media(hover:hover)]:group-hover/row:opacity-100 lg:[@media(hover:hover)]:focus-visible:pointer-events-auto lg:[@media(hover:hover)]:focus-visible:opacity-100`}
                          >
                            <svg
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth={1.9}
                              className="h-4 w-4"
                              aria-hidden="true"
                            >
                              <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                d="M18 7.5v3m0 0v3m0-3h3m-3 0h-3m-2.25-4.125a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zM3 19.235v-.11a6.375 6.375 0 0112.75 0v.109A12.318 12.318 0 019.374 21c-2.331 0-4.512-.645-6.374-1.766z"
                              />
                            </svg>
                          </button>
                        ) : null}
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p
              id="sidebar-division-list"
              className="mt-1 px-2 text-[12px] text-slate-400"
            >
              {t("sidebar.noDivisionChannels")}
            </p>
          )
        ) : null}
      </section>

      <section aria-labelledby="sidebar-routines-heading">
        <SidebarAccordionHeader
          headingId="sidebar-routines-heading"
          title={t("sidebar.routines")}
          expanded={isRoutinesExpanded}
          controlsId="sidebar-routines-list"
          toggleTestId="sidebar-routines-toggle"
          chevronTestId="sidebar-routines-chevron"
          onToggle={() => toggleSection("routines")}
          rightSlot={<>
            <Link
              href="/rutinitas"
              onClick={closeDrawer}
              data-testid="sidebar-routines-manage-link"
              className={`${headerManageHoverClass} ${isRoutineList ? "bg-slate-200/80 text-slate-950 dark:bg-slate-800 dark:text-white" : "text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-700/70 dark:hover:text-slate-100"}`}
            >
              {t("sidebar.manage")}
            </Link>
            {isPreview ? (
              <button
                type="button"
                {...previewDisabledProps(true)}
                aria-label={t("sidebar.addRoutine")}
                data-testid="sidebar-routines-add-btn"
                className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-500 transition-colors hover:bg-[var(--bg-raised)] hover:text-slate-900 dark:text-[var(--text-secondary)] dark:hover:bg-slate-800 dark:hover:text-[var(--text-primary)] lg:h-5 lg:w-5"
              >
                <svg viewBox="0 0 20 20" fill="currentColor" className="h-3.5 w-3.5" aria-hidden="true">
                  <path d="M10.75 4.75a.75.75 0 00-1.5 0v4.5h-4.5a.75.75 0 000 1.5h4.5v4.5a.75.75 0 001.5 0v-4.5h4.5a.75.75 0 000-1.5h-4.5v-4.5z" />
                </svg>
              </button>
            ) : (
            <Link
              href="/rutinitas?view=tambah"
              onClick={closeDrawer}
              aria-label={t("sidebar.addRoutine")}
              title={t("sidebar.addRoutine")}
              data-testid="sidebar-routines-add-btn"
              className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-500 transition-colors hover:bg-[var(--bg-raised)] hover:text-slate-900 dark:text-[var(--text-secondary)] dark:hover:bg-slate-800 dark:hover:text-[var(--text-primary)] lg:h-5 lg:w-5"
            >
              <svg viewBox="0 0 20 20" fill="currentColor" className="h-3.5 w-3.5" aria-hidden="true">
                <path d="M10.75 4.75a.75.75 0 00-1.5 0v4.5h-4.5a.75.75 0 000 1.5h4.5v4.5a.75.75 0 001.5 0v-4.5h4.5a.75.75 0 000-1.5h-4.5v-4.5z" />
              </svg>
            </Link>
            )}
</>}
        />
        {isRoutinesExpanded ? (
        <ul id="sidebar-routines-list" className="mt-1 space-y-0.5" data-testid="sidebar-routines-list">
          <li>
            <Link
              href="/rutinitas?view=laporan"
              onClick={closeDrawer}
              data-testid="sidebar-rutinitas-laporan-link"
              className={`flex min-h-9 items-center gap-1.5 rounded-lg px-2.5 py-1 text-[15px] leading-tight transition-colors ${
                routineView === "laporan"
                  ? "bg-slate-200/80 font-semibold text-slate-950 dark:bg-slate-800 dark:text-white"
                  : "font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-800/60 dark:hover:text-white"
              }`}
            >
              <span className="truncate">{t("sidebar.dailyReportsChannel")}</span>
            </Link>
          </li>
          {orderedRoutines.map((routine) => (
            <li
              key={routine.id}
              draggable={canDragSidebar}
              onDragStart={(event) =>
                handleSidebarDragStart(event, "routines", routine.id)
              }
              onDragOver={(event) =>
                handleSidebarDragOver(event, "routines", routine.id)
              }
              onDrop={(event) =>
                handleSidebarDrop(
                  event,
                  "routines",
                  routine.id,
                  routineSectionIds
                )
              }
              onDragEnd={handleSidebarDragEnd}
              data-drag-section="routines"
              data-drag-id={routine.id}
              className={`relative ${getDragRowIndicatorClass("routines", routine.id)}`}
            >
              <Link
                href={`/rutinitas?view=template&id=${encodeURIComponent(routine.id)}`}
                onClick={closeDrawer}
                data-testid={`sidebar-routine-${routine.id}`}
                aria-current={routineView === "template" && routineId === routine.id ? "page" : undefined}
                className={`flex min-h-9 items-center gap-1.5 rounded-lg px-2.5 py-1 text-[15px] leading-tight transition-colors ${routineView === "template" && routineId === routine.id ? "bg-slate-200/80 font-semibold text-slate-950 dark:bg-slate-800 dark:text-white" : "font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-800/60 dark:hover:text-white"}`}
              >
                <span className="truncate">
                  #{routine.title.trim().toLowerCase().replace(/\s+/g, "-")}
                </span>
                {!routine.is_active ? (
                  <span className="shrink-0 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                    {t("sidebar.inactive")}
                  </span>
                ) : null}
              </Link>
            </li>
          ))}
        </ul>
        ) : null}
      </section>

      <section
        aria-labelledby="sidebar-project-heading"
        className={
          isSearchingSidebar && visibleProjectChannels.length === 0 ? "hidden" : undefined
        }
      >
        <SidebarAccordionHeader
          headingId="sidebar-project-heading"
          title={t("sidebar.projects")}
          expanded={isProjectExpanded}
          controlsId="sidebar-project-list"
          toggleTestId="sidebar-project-toggle"
          chevronTestId="sidebar-project-chevron"
          onToggle={() => toggleSection("project")}
          rightSlot={
            <>
              <Link
                href="/projects"
                onClick={closeDrawer}
                data-testid="sidebar-projects-manage-link"
                className={`${headerManageHoverClass} ${
                  isProjectsPage
                    ? "bg-slate-200/80 text-slate-950 dark:bg-slate-800 dark:text-white"
                    : "text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-700/70 dark:hover:text-slate-100"
                }`}
              >
                {profile.role === "owner" ? t("sidebar.manage") : t("sidebar.list")}
              </Link>
              {profile.role === "owner" ? (
                <button
                  type="button"
                  {...previewDisabledProps(isPreview)}
                  onClick={() => {
                    if (isPreview) return;
                    closeDrawer();
                    setQuickCreateProjectOpen(true);
                  }}
                  aria-label={t("sidebar.createProject")}
                  title={isPreview ? undefined : t("sidebar.createProject")}
                  data-testid="sidebar-project-quick-create-btn"
                  className="inline-flex h-6 w-6 items-center justify-center rounded text-slate-500 transition-colors hover:bg-[var(--bg-raised)] hover:text-slate-900 dark:text-[var(--text-secondary)] dark:hover:bg-slate-800 dark:hover:text-[var(--text-primary)] lg:h-5 lg:w-5"
                >
                  <svg
                    viewBox="0 0 20 20"
                    fill="currentColor"
                    className="h-3.5 w-3.5"
                    aria-hidden="true"
                  >
                    <path d="M10.75 4.75a.75.75 0 00-1.5 0v4.5h-4.5a.75.75 0 000 1.5h4.5v4.5a.75.75 0 001.5 0v-4.5h4.5a.75.75 0 000-1.5h-4.5v-4.5z" />
                  </svg>
                </button>
              ) : null}
            </>
          }
        />
        {isProjectExpanded ? (
          visibleProjectChannels.length > 0 ? (
            <ul
              id="sidebar-project-list"
              className="mt-1 space-y-0.5"
              data-testid="sidebar-channels-project"
            >
              {visibleProjectChannels.map((channel) => {
                const isActive = channel.slug === activeSlug;
                const isRenaming =
                  renamingTarget?.channel.id === channel.id &&
                  renamingTarget.source === "sidebar";
                return (
                  <li
                    key={channel.id}
                    draggable={canDragSidebar && !isRenaming}
                    onDragStart={(event) =>
                      handleSidebarDragStart(event, "project", channel.id)
                    }
                    onDragOver={(event) =>
                      handleSidebarDragOver(event, "project", channel.id)
                    }
                    onDrop={(event) =>
                      handleSidebarDrop(
                        event,
                        "project",
                        channel.id,
                        projectSectionIds
                      )
                    }
                    onDragEnd={handleSidebarDragEnd}
                    data-drag-section="project"
                    data-drag-id={channel.id}
                    className={`relative ${getDragRowIndicatorClass("project", channel.id)}`}
                  >
                    {isRenaming ? (
                      renderInlineRenameInput(channel, "sidebar")
                    ) : (
                      <Link
                        href={`/channels/${channel.slug}`}
                        onClick={(event) =>
                          handleSidebarChannelLinkClick(event, channel, isActive)
                        }
                        onDoubleClick={(event) => {
                          if (profile.role !== "owner") return;
                          event.preventDefault();
                          event.stopPropagation();
                          startInlineRename(channel, "sidebar");
                        }}
                        onContextMenu={(event) => {
                          if (profile.role !== "owner") return;
                          event.preventDefault();
                          event.stopPropagation();
                          startInlineRename(channel, "sidebar");
                        }}
                        title={
                          profile.role === "owner"
                            ? t("sidebar.renameHint")
                            : undefined
                        }
                        aria-current={isActive ? "page" : undefined}
                        data-testid={`channel-link-${channel.slug}`}
                        data-active={isActive ? "true" : "false"}
                        className={`flex min-h-9 items-center gap-1.5 rounded-lg px-2.5 py-1 text-[15px] leading-tight transition-colors ${
                          isActive
                            ? "bg-slate-200/80 font-semibold text-slate-950 dark:bg-slate-800 dark:text-white"
                            : "font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-800/60 dark:hover:text-white"
                        }`}
                      >
                      <span className="truncate">{channelLabel(channel.name, channel.slug)}</span>
                      {unreadBadge(channel.slug, isActive)}
                    </Link>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p
              id="sidebar-project-list"
              className="mt-1 px-2 text-[12px] text-slate-400"
            >
              {t("sidebar.noProjectChannels")}
            </p>
          )
        ) : null}
      </section>

      <section
        aria-labelledby="sidebar-dm-heading"
        className={
          isSearchingSidebar && visibleDmTargets.length === 0 ? "hidden" : undefined
        }
      >
        <SidebarAccordionHeader
          headingId="sidebar-dm-heading"
          title={t("sidebar.directMessages")}
          expanded={isDmExpanded}
          controlsId="sidebar-dm-list"
          toggleTestId="sidebar-dm-toggle"
          chevronTestId="sidebar-dm-chevron"
          onToggle={() => toggleSection("dm")}
          rightSlot={
            <span className="text-[11px] font-medium text-slate-400">
              {visibleDmTargets.length}
            </span>
          }
        />
        {isDmExpanded ? (
          visibleDmTargets.length > 0 ? (
            <ul
              id="sidebar-dm-list"
              className="mt-1 space-y-0.5"
              data-testid="sidebar-dm-list"
            >
              {visibleDmTargets.map((target) => {
                const isActive = target.dm_slug === activeDmSlug;
                return (
                  <li key={target.target_key}>
                    <Link
                      href={`/dm/${target.dm_slug}`}
                      onClick={closeDrawer}
                      aria-current={isActive ? "page" : undefined}
                      data-testid={`dm-link-${target.target_key}`}
                      data-active={isActive ? "true" : "false"}
                      className={`flex min-h-9 items-center gap-2 rounded-lg px-2.5 py-1 text-[15px] leading-tight transition-colors ${
                        isActive
                          ? "bg-slate-100 font-semibold text-slate-950 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-50 dark:ring-slate-700"
                          : "font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-800/60 dark:hover:text-white"
                      }`}
                      style={
                        isActive
                          ? { boxShadow: `inset 3px 0 0 0 ${target.brand_color}` }
                          : undefined
                      }
                    >
                      <UserAvatar
                        name={
                          target.is_owner
                            ? target.display_name
                            : getAgentDisplayParts({
                                name: target.display_name,
                                slug: target.target_key,
                                platform: target.platform,
                              }).baseName
                        }
                        avatarUrl={target.avatar_url}
                        brandColor={target.brand_color}
                        sizeClassName="h-5 w-5 text-[11px]"
                        testId={`dm-avatar-${target.target_key}`}
                      />
                      <span className="truncate">
                        {target.is_owner ? (
                          target.display_name
                        ) : (
                          <AgentDisplayName
                            agent={{
                              name: target.display_name,
                              slug: target.target_key,
                              platform: target.platform,
                            }}
                          />
                        )}
                      </span>
                      {unreadBadge(target.dm_slug, isActive)}
                      {target.is_owner ? (
                        <span className="ml-auto shrink-0 rounded-full bg-slate-900 px-1.5 py-0.5 text-[11px] font-semibold text-white dark:bg-slate-700 dark:text-[var(--text-primary)]">
                          Owner
                        </span>
                      ) : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p
              id="sidebar-dm-list"
              className="mt-1 px-2 text-[12px] text-slate-400"
            >
              {t("sidebar.noDmTargets")}
            </p>
          )
        ) : null}
      </section>

      {profile.role === "owner" ? (
        <section
          aria-labelledby="sidebar-agent-dm-heading"
          data-testid="sidebar-agent-dm-section"
          className={
            isSearchingSidebar && visibleAgentDmChannels.length === 0
              ? "hidden"
              : undefined
          }
        >
          <SidebarAccordionHeader
            headingId="sidebar-agent-dm-heading"
            title={t("sidebar.agentDms")}
            expanded={isAgentDmExpanded}
            controlsId="sidebar-agent-dm-list"
            toggleTestId="sidebar-agent-dm-toggle"
            chevronTestId="sidebar-agent-dm-chevron"
            onToggle={() => toggleSection("agentDm")}
            rightSlot={
              <span className="text-[11px] font-medium text-slate-400">
                {visibleAgentDmChannels.length}
              </span>
            }
          />
          {isAgentDmExpanded ? (
            visibleAgentDmChannels.length > 0 ? (
              <ul
                id="sidebar-agent-dm-list"
                className="mt-1 space-y-0.5"
                data-testid="sidebar-agent-dm-list"
              >
                {visibleAgentDmChannels.map((item) => {
                  const isActive = item.slug === activeDmSlug;
                  const accent = item.participants[0]?.brand_color ?? "#475569";
                  return (
                    <li key={item.id}>
                      <Link
                        href={`/dm/${item.slug}`}
                        onClick={closeDrawer}
                        aria-current={isActive ? "page" : undefined}
                        data-testid={`agent-dm-link-${item.slug}`}
                        data-active={isActive ? "true" : "false"}
                        className={`flex min-h-9 items-center gap-2 rounded-lg px-2.5 py-1 text-[15px] leading-tight transition-colors ${
                          isActive
                            ? "bg-slate-100 font-semibold text-slate-950 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-50 dark:ring-slate-700"
                            : "font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-800/60 dark:hover:text-white"
                        }`}
                        style={
                          isActive
                            ? { boxShadow: `inset 3px 0 0 0 ${accent}` }
                            : undefined
                        }
                      >
                        {item.participants.length > 0 ? (
                          <span className="flex shrink-0 -space-x-1">
                            {item.participants.slice(0, 2).map((participant) => (
                              <UserAvatar
                                key={participant.id}
                                name={participant.name}
                                avatarUrl={participant.avatar_url}
                                brandColor={participant.brand_color}
                                sizeClassName="h-4 w-4 text-[11px]"
                                className="ring-1 ring-white dark:ring-slate-900"
                              />
                            ))}
                          </span>
                        ) : null}
                        <span className="truncate">{item.label}</span>
                        <span className="ml-auto shrink-0 rounded-full bg-[var(--bg-raised)] px-1.5 py-0.5 text-[11px] font-medium text-slate-500 dark:bg-slate-800 dark:text-[var(--text-secondary)]">
                          {t("sidebar.view")}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p
                id="sidebar-agent-dm-list"
                className="mt-1 px-2 text-[12px] text-slate-400"
                data-testid="sidebar-agent-dm-empty"
              >
                {t("sidebar.noAgentDms")}
              </p>
            )
          ) : null}
        </section>
      ) : null}

      {sidebarSearchHasNoResult ? (
        <p
          className="px-2.5 text-[14px] text-slate-500 dark:text-[var(--text-secondary)]"
          data-testid="sidebar-search-empty"
        >
          {t("sidebar.noResultsFor", { query: sidebarQuery.trim() })}
        </p>
      ) : null}
    </>
  );

  const renderContextualBody = () => {
    if (sidebarContext === "chat") {
      return (
        <>
          <ChatDmSidebar
            dmTargets={dmTargets}
            agentDmChannels={agentDmChannels}
            agentPresence={agentPresence}
            activeDmSlug={activeDmSlug}
            searchQuery={sidebarQuery}
            isOwner={profile.role === "owner"}
            dmCollapsed={collapsedSections.dm}
            onToggleDmCollapsed={() => toggleSection("dm")}
            agentDmCollapsed={collapsedSections.agentDm}
            onToggleAgentDmCollapsed={() => toggleSection("agentDm")}
            onNavigate={closeDrawer}
          />
          {showChatMembers ? (
            <ChatMembersSection
              members={currentChatMembers}
              agentPresence={agentPresence}
              agentActivities={channelActivities}
              emptyMessage={
                activeDmTarget?.is_owner
                  ? t("sidebar.ownerDmEmpty")
                  : t("sidebar.noAgentMembersDm")
              }
            />
          ) : null}
        </>
      );
    }

    if (sidebarContext === "activity") {
      return (
        <ActivitySidebar
          counts={{
            approvals:
              profile.role === "owner" ? pendingApprovalsCount : 0,
          }}
          onNavigate={closeDrawer}
        />
      );
    }

    if (sidebarContext === "status") {
      return <StatusSidebar onNavigate={closeDrawer} />;
    }

    if (sidebarContext === "agents") {
      const agentNavLinkClass = (active: boolean) =>
        `flex min-h-9 items-center gap-2 rounded-lg px-2.5 py-1 text-[15px] leading-tight transition-colors ${
          active
            ? "bg-slate-200/80 font-semibold text-slate-950 dark:bg-slate-800 dark:text-white"
            : "font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-800/60 dark:hover:text-white"
        }`;
      const agentItemLinkClass = (active: boolean) =>
        `flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[15px] leading-tight transition-colors ${
          active
            ? "bg-slate-200/80 font-semibold text-slate-950 dark:bg-slate-800 dark:text-white"
            : "font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-800/60 dark:hover:text-white"
        }`;
      return (
        <div className="space-y-6" data-testid="agents-sidebar">
          <section aria-labelledby="sidebar-agent-center-heading">
            <h2
              id="sidebar-agent-center-heading"
              className={`px-2.5 ${SIDEBAR_SECTION_LABEL_CLASS}`}
            >
              {t("sidebar.agentCenter")}
            </h2>
            <ul className="mt-1 space-y-0.5">
              <li>
                <Link
                  href="/agents"
                  onClick={closeDrawer}
                  aria-current={pathname === "/agents" ? "page" : undefined}
                  data-testid="sidebar-agents-overview-link"
                  className={agentNavLinkClass(pathname === "/agents")}
                >
                  {t("sidebar.allAgents")}
                </Link>
              </li>
              <li>
                <Link
                  href="/agents/tokens"
                  onClick={closeDrawer}
                  aria-current={
                    pathname === "/agents/tokens" ? "page" : undefined
                  }
                  data-testid="sidebar-agent-tokens-link"
                  className={agentNavLinkClass(pathname === "/agents/tokens")}
                >
                  {t("header.apiTokens")}
                </Link>
              </li>
            </ul>
          </section>

          <section aria-labelledby="sidebar-agent-list-heading">
            <h2
              id="sidebar-agent-list-heading"
              className={`px-2.5 ${SIDEBAR_SECTION_LABEL_CLASS}`}
            >
              {t("sidebar.agentList")}
            </h2>
            <ul className="mt-2 space-y-2" data-testid="sidebar-agent-nav-list">
              {agents.map((agent) => {
                const presence =
                  agentPresence.find((item) => item.agent_id === agent.id) ??
                  null;
                const isActive = pathname === `/agents/${agent.slug}`;
                const statusTitle =
                  presence?.state === "active"
                    ? t("sidebar.operatorOpen")
                    : presence?.state === "recent"
                      ? t("sidebar.operatorRecent")
                      : t("sidebar.operatorClosed");
                return (
                  <li key={agent.id}>
                    <Link
                      href={`/agents/${agent.slug}`}
                      onClick={closeDrawer}
                      aria-current={isActive ? "page" : undefined}
                      data-testid={`sidebar-agent-link-${agent.slug}`}
                      className={agentItemLinkClass(isActive)}
                    >
                      <span className="relative shrink-0">
                        <UserAvatar
                          name={getAgentDisplayParts(agent).baseName}
                          avatarUrl={agent.avatar_url ?? null}
                          brandColor={agent.brand_color}
                          sizeClassName="h-7 w-7 text-[12px]"
                          roundedClassName="rounded-full"
                          testId={`sidebar-agent-avatar-${agent.slug}`}
                        />
                        <span
                          title={statusTitle}
                          aria-label={`${formatAgentDisplayName(agent)}: ${statusTitle}`}
                          className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-white dark:ring-slate-900 ${
                            presence?.state === "active"
                              ? "bg-emerald-500"
                              : presence?.state === "recent"
                                ? "bg-amber-500"
                                : "bg-slate-400 dark:bg-slate-500"
                          }`}
                        />
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate">
                          <AgentDisplayName agent={agent} />
                        </span>
                        <span className="mt-0.5 block truncate text-[12px] font-normal text-slate-500 dark:text-[var(--text-secondary)]">
                          {agent.division}
                        </span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      );
    }

    if (sidebarContext === "approvals") {
      return (
        <>
          <Suspense fallback={null}>
            <ApprovalsSidebar onNavigate={closeDrawer} />
          </Suspense>
        </>
      );
    }

    if (sidebarContext === "search") {
      return (
        <Suspense fallback={null}>
          <SearchSidebar userId={profile.id} onNavigate={closeDrawer} />
        </Suspense>
      );
    }

    if (sidebarContext === "context") {
      return (
        <Suspense fallback={null}>
          <SectionSidebar
            section={sidebarContext}
            initialRecentReports={initialRecentReports}
            agents={agents}
            onNavigate={closeDrawer}
          />
        </Suspense>
      );
    }

    // Konteks Home (/dashboard, /, /channels/*): daftar kanal dan pesan pribadi saja
    return channelAndDmSections;
  };

  const sidebarContent = (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-[var(--bg-card)] text-slate-900 dark:bg-[var(--bg-rail)] dark:text-[var(--text-primary)]">
      {/* Bar tutup drawer khusus mobile (tanpa blok header teks MuseOS / Channel & Tim) */}
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-3 lg:hidden">
        <span className="flex items-center gap-2">
          <MuseOSLogo variant="adaptive" className="h-6 w-6 shrink-0" decorative />
          <span className="text-[15px] font-bold tracking-tight text-slate-900 dark:text-slate-50">
            MuseOS
          </span>
        </span>
        <button
          type="button"
          onClick={closeDrawer}
          aria-label={t("sidebar.closeNav")}
          data-testid="drawer-close-btn"
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 hover:bg-[var(--bg-raised)] dark:text-slate-300 dark:hover:bg-slate-800"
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

      <div className="shrink-0" data-testid="sidebar-header">
        {/* Baris judul setinggi top bar (h-12) dengan garis bawah menyambung
            lurus ke top bar main content, seperti Slack. */}
        <div className="hidden h-12 items-center gap-2.5 border-b border-[var(--border-subtle)] px-4 lg:flex">
          <MuseOSLogo variant="adaptive" className="h-7 w-7 shrink-0" decorative />
          <span className="truncate text-[17px] font-bold tracking-tight text-slate-900 dark:text-slate-50">
            MuseOS
          </span>
        </div>
        {showSidebarSearch ? (
          <div className="px-3 pb-0 pt-3">
            <div className="relative">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M21 21l-4.35-4.35M17 10.5a6.5 6.5 0 11-13 0 6.5 6.5 0 0113 0z"
              />
            </svg>
            <input
              type="search"
              value={sidebarQuery}
              onChange={(event) => setSidebarQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") setSidebarQuery("");
              }}
              placeholder={
                sidebarContext === "chat"
                  ? t("sidebar.searchDm")
                  : t("sidebar.searchChannel")
              }
              aria-label={
                sidebarContext === "chat"
                  ? t("sidebar.searchDmAria")
                  : t("sidebar.searchChannelAria")
              }
              data-testid="sidebar-search-input"
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-slate-100/80 py-1.5 pl-8 pr-3 text-[14px] text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-slate-300 focus:bg-[var(--bg-card)] dark:bg-slate-800/60 dark:text-[var(--text-primary)] dark:placeholder:text-slate-500 dark:focus:border-slate-700 dark:focus:bg-[var(--bg-rail)]"
            />
            </div>
          </div>
        ) : null}
      </div>

      <nav
        aria-label={t("sidebar.contextNav")}
        data-testid="sidebar-scroll-area"
        data-sidebar-context={sidebarContext}
        className="flex min-h-0 flex-1 flex-col gap-7 overflow-y-auto p-3 [&>*]:shrink-0"
      >
        {renderContextualBody()}
      </nav>

    </div>
  );

  return (
    <div
      className={`flex bg-[var(--bg-card)] text-slate-900 dark:bg-[var(--bg-page)] dark:text-[var(--text-primary)] ${
        isPreview
          ? "relative h-full w-full overflow-hidden"
          : isChatPage
            ? "h-dvh overflow-hidden"
            : "min-h-screen"
      }`}
    >
      {/* Rel Navigasi ikon saja: Home, Chat, Agent (Owner), Pencarian, Aktivitas. Lonceng top bar khusus Inbox, #rutinitas di sidebar Home */}
      <nav
        aria-label={t("nav.mainRail")}
        data-testid="nav-rail"
        className={`${
          isPreview ? "absolute lg:h-full" : "fixed lg:h-dvh"
        } inset-x-0 bottom-0 z-30 flex h-14 flex-row items-center justify-around gap-0.5 border-t border-[var(--border-subtle)] bg-slate-100/95 px-1 backdrop-blur-xs dark:bg-slate-900/95 lg:inset-y-0 lg:left-0 lg:right-auto lg:top-0 lg:w-[72px] lg:flex-col lg:justify-center lg:gap-1.5 lg:border-r lg:border-t-0 lg:bg-[var(--bg-rail)] lg:px-1.5 lg:py-2.5`}
      >
        <Link
          href={homeHref}
          onClick={(e) => {
            if (
              isHomeSection &&
              typeof window !== "undefined" &&
              window.innerWidth < 1024
            ) {
              e.preventDefault();
              setDrawerOpen((prev) => !prev);
            } else {
              setDrawerOpen(false);
            }
          }}
          aria-current={isHomeSection ? "page" : undefined}
          data-testid="sidebar-dashboard-link"
          data-rail-item="home"
          data-active={isHomeSection ? "true" : "false"}
          aria-label={t("nav.home")}
          className={railItemClass(isHomeSection)}
        >
          <RailHomeIcon active={isHomeSection} />
          <span className={railTooltipClass} aria-hidden="true">
            {t("nav.home")}
          </span>
        </Link>

        <Link
          href={chatHref}
          onClick={(e) => {
            if (
              isChatSection &&
              typeof window !== "undefined" &&
              window.innerWidth < 1024
            ) {
              e.preventDefault();
              setDrawerOpen((prev) => !prev);
            } else {
              setDrawerOpen(false);
            }
          }}
          aria-current={isChatSection ? "page" : undefined}
          data-testid="nav-rail-chat-link"
          data-rail-item="chat"
          data-active={isChatSection ? "true" : "false"}
          aria-label={t("nav.chat")}
          className={railItemClass(isChatSection)}
        >
          <RailChatIcon active={isChatSection} />
          <span className={railTooltipClass} aria-hidden="true">
            {t("nav.chat")}
          </span>
        </Link>

        {profile.role === "owner" ? (
          <Link
            href="/agents"
            onClick={(e) => {
                if (
                isAgentsPage &&
                typeof window !== "undefined" &&
                window.innerWidth < 1024
              ) {
                e.preventDefault();
                setDrawerOpen((prev) => !prev);
              } else {
                setDrawerOpen(false);
              }
            }}
            aria-current={isAgentsPage ? "page" : undefined}
            data-testid="nav-rail-agents-link"
            data-rail-item="agents"
            data-active={isAgentsPage ? "true" : "false"}
            aria-label={t("nav.agents")}
            className={railItemClass(isAgentsPage)}
          >
            <RailAgentIcon active={isAgentsPage} />
            <span className={railTooltipClass} aria-hidden="true">
              {t("nav.agents")}
            </span>
          </Link>
        ) : null}

        <Link
          href="/search"
          onClick={() => setDrawerOpen(false)}
          aria-current={isSearchPage ? "page" : undefined}
          data-testid="nav-rail-search-link"
          data-rail-item="search"
          data-active={isSearchPage ? "true" : "false"}
          aria-label={t("nav.search")}
          className={railItemClass(isSearchPage)}
        >
          <RailSearchIcon active={isSearchPage} />
          <span className={railTooltipClass} aria-hidden="true">
            {t("nav.search")}
          </span>
        </Link>

        <Link
          href="/approvals"
          onClick={() => setDrawerOpen(false)}
          aria-current={isActivitySection ? "page" : undefined}
          data-testid="nav-rail-activity-link"
          data-rail-item="activity"
          data-active={isActivitySection ? "true" : "false"}
          aria-label={t("nav.activity")}
          className={railItemClass(isActivitySection)}
        >
          <RailActivityIcon active={isActivitySection} />
          <span className={railTooltipClass} aria-hidden="true">
            {t("nav.activity")}
          </span>
        </Link>
      </nav>

      {/* Sidebar Kontekstual Desktop */}
      <aside
        aria-label={t("sidebar.workspace")}
        data-testid="channel-sidebar"
        data-context={sidebarContext}
        className={`hidden ${
          isPreview ? "lg:absolute lg:h-full" : "lg:fixed lg:h-dvh"
        } lg:inset-y-0 lg:left-[72px] lg:z-20 lg:flex lg:w-60 lg:flex-col lg:overflow-hidden lg:border-r lg:border-[var(--border-subtle)] dark:lg:bg-[var(--bg-rail)]`}
      >
        {sidebarContent}
      </aside>

      {/* Drawer Mobile */}
      {drawerOpen ? (
        <div
          className={`${isPreview ? "absolute" : "fixed"} inset-0 z-50 flex lg:hidden`}
          role="dialog"
          aria-modal="true"
          aria-label={t("sidebar.mobileMenu")}
          data-testid="mobile-drawer"
        >
          <button
            type="button"
            aria-label={t("sidebar.closeMenuBackdrop")}
            onClick={closeDrawer}
            className={`${isPreview ? "absolute" : "fixed"} inset-0 bg-slate-900/40 backdrop-blur-[1px] dark:bg-slate-950/70`}
          />
          <aside
            className={`relative z-10 flex ${
              isPreview ? "h-full" : "h-dvh"
            } w-64 max-w-[82vw] flex-col overflow-hidden border-r border-[var(--border-subtle)] bg-[var(--bg-card)] shadow-xl dark:bg-[var(--bg-rail)]`}
          >
            {sidebarContent}
          </aside>
        </div>
      ) : null}

      {/* Area Konten Kanan */}
      <div
        className={`flex min-w-0 flex-1 flex-col lg:pl-[312px] ${
          isPreview
            ? "h-full min-h-0 overflow-hidden"
            : isChatPage
              ? "h-dvh overflow-hidden"
              : "min-h-screen"
        }`}
      >
        <header className="sticky top-0 z-20 flex h-12 shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-white/95 px-3 backdrop-blur-xs dark:bg-[#121212]/95 sm:gap-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label={t("header.openNav")}
              aria-expanded={drawerOpen}
              data-testid="mobile-menu-btn"
              className="inline-flex h-9 w-9 -ml-1.5 shrink-0 items-center justify-center rounded-lg text-slate-700 hover:bg-[var(--bg-raised)] dark:text-slate-200 dark:hover:bg-slate-800 lg:hidden"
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
                  d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5"
                />
              </svg>
            </button>

            {!hasChannelInfo && breadcrumb.length > 0 ? (
              <nav
                aria-label="Breadcrumb"
                data-testid="header-breadcrumb"
                className="flex min-w-0 items-center gap-1.5 text-[15px]"
              >
                {breadcrumb.map((crumb, index) => {
                  const isLast = index === breadcrumb.length - 1;
                  return (
                    <span key={`${crumb.label}-${index}`} className="flex min-w-0 items-center gap-1.5">
                      {index > 0 ? (
                        <span aria-hidden="true" className="shrink-0 text-slate-400 dark:text-slate-500">
                          /
                        </span>
                      ) : null}
                      {crumb.href && !isLast ? (
                        <Link
                          href={crumb.href}
                          className="shrink-0 rounded-md px-1 py-0.5 font-medium text-slate-500 transition-colors hover:bg-[var(--bg-raised)] hover:text-slate-950 dark:text-[var(--text-secondary)] dark:hover:bg-slate-800 dark:hover:text-white"
                        >
                          {crumb.label}
                        </Link>
                      ) : (
                        <span
                          aria-current={isLast ? "page" : undefined}
                          className="truncate px-1 py-0.5 font-semibold text-slate-900 dark:text-[var(--text-primary)]"
                        >
                          {crumb.label}
                        </span>
                      )}
                    </span>
                  );
                })}
              </nav>
            ) : null}

            {hasChannelInfo ? (
              <div
                ref={channelInfoRef}
                className="relative min-w-0"
                onMouseEnter={() => {
                  if (!isPreview) return;
                  if (
                    typeof window !== "undefined" &&
                    window.matchMedia &&
                    !window.matchMedia("(hover: hover)").matches
                  ) {
                    return;
                  }
                  if (channelInfoHoverTimerRef.current !== null) {
                    window.clearTimeout(channelInfoHoverTimerRef.current);
                    channelInfoHoverTimerRef.current = null;
                  }
                  channelInfoOpenedByHoverAtRef.current = Date.now();
                  setChannelInfoOpen(true);
                }}
                onMouseLeave={() => {
                  if (!isPreview) return;
                  if (channelInfoHoverTimerRef.current !== null) {
                    window.clearTimeout(channelInfoHoverTimerRef.current);
                  }
                  channelInfoHoverTimerRef.current = window.setTimeout(() => {
                    channelInfoHoverTimerRef.current = null;
                    setChannelInfoOpen(false);
                  }, 180);
                }}
              >
                {activeChannel &&
                activeChannel.kind !== "dm" &&
                renamingTarget?.channel.id === activeChannel.id &&
                renamingTarget.source === "header" ? (
                  renderInlineRenameInput(activeChannel, "header")
                ) : (
                <button
                  ref={channelInfoButtonRef}
                  type="button"
                  onClick={() => {
                    if (
                      isPreview &&
                      Date.now() - channelInfoOpenedByHoverAtRef.current < 350
                    ) {
                      return;
                    }
                    setChannelInfoOpen((prev) => !prev);
                  }}
                  onDoubleClick={(event) => {
                    if (
                      profile.role !== "owner" ||
                      !activeChannel ||
                      activeChannel.kind === "dm"
                    ) {
                      return;
                    }
                    event.preventDefault();
                    event.stopPropagation();
                    startInlineRename(activeChannel, "header");
                  }}
                  onContextMenu={(event) => {
                    if (
                      profile.role !== "owner" ||
                      !activeChannel ||
                      activeChannel.kind === "dm"
                    ) {
                      return;
                    }
                    event.preventDefault();
                    event.stopPropagation();
                    startInlineRename(activeChannel, "header");
                  }}
                  aria-haspopup="menu"
                  aria-expanded={channelInfoOpen}
                  aria-controls="header-channel-info"
                  aria-label={t("header.info", { title: headerTitle })}
                  data-testid="header-channel-info-button"
                  className="flex min-w-0 items-center gap-1.5 rounded-lg px-1.5 py-1 transition-colors hover:bg-[var(--bg-raised)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 dark:hover:bg-slate-800 dark:focus-visible:ring-slate-400"
                >
                  {headerAccentColor ? (
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: headerAccentColor }}
                      aria-hidden="true"
                    />
                  ) : null}
                  <h1
                    className="truncate text-[15px] font-semibold text-slate-900 dark:text-[var(--text-primary)]"
                    data-testid="header-channel-title"
                  >
                    {headerTitle}
                  </h1>
                  {activeAgentDm ? (
                    <span
                      data-testid="chat-readonly-badge"
                      className="shrink-0 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-200"
                    >
                      {t("header.readOnly")}
                    </span>
                  ) : null}
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2}
                    className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform dark:text-slate-500 ${channelInfoOpen ? "rotate-180" : ""}`}
                    aria-hidden="true"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M19.5 8.25l-7.5 7.5-7.5-7.5"
                    />
                  </svg>
                </button>
                )}

                {channelInfoOpen ? (
                  <div
                    id="header-channel-info"
                    role="menu"
                    aria-label={t("header.info", { title: headerTitle })}
                    data-testid="header-channel-info"
                    className="absolute left-0 top-full z-50 mt-2 w-80 max-w-[90vw] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3.5 shadow-lg before:absolute before:inset-x-0 before:-top-2 before:h-2 before:content-[''] dark:border-slate-700 dark:bg-[var(--bg-rail)]"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="min-w-0 truncate text-[15px] font-bold text-slate-950 dark:text-slate-50">
                        {headerTitle}
                      </p>
                      <span className="shrink-0 rounded-full bg-[var(--bg-raised)] px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        {channelKindLabel}
                      </span>
                      {activeChannel?.owner_only_write ? (
                        <span
                          data-testid="channel-info-owner-only-badge"
                          className="shrink-0 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-200"
                        >
                          {t("header.ownerOnlyWrite")}
                        </span>
                      ) : null}
                    </div>
                    {channelInfoDescription ? (
                      <p className="mt-1.5 text-[13px] leading-relaxed text-slate-600 dark:text-[var(--text-secondary)]">
                        {channelInfoDescription}
                      </p>
                    ) : null}
                    {activeChannel?.agent || activeDmTarget ? (
                      <dl className="mt-2.5 space-y-1 text-[13px] text-slate-600 dark:text-[var(--text-secondary)]">
                        {activeChannel?.agent ? (
                          <div className="flex items-center gap-1.5">
                            <span
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{
                                backgroundColor: activeChannel.agent.brand_color,
                              }}
                              aria-hidden="true"
                            />
                            <span>
                              {t("header.divisionOf", {
                                name: formatAgentDisplayName(activeChannel.agent),
                              })}
                            </span>
                          </div>
                        ) : null}
                        {activeDmTarget ? (
                          <p>{activeDmTarget.subtitle}</p>
                        ) : null}
                      </dl>
                    ) : null}
                    {activeChannel?.kind === "project" &&
                    activeChannel.project_id &&
                    !activeChannel.project_archived ? (
                      <Link
                        href={`/projects/${activeChannel.project_id}/board`}
                        role="menuitem"
                        onClick={() => setChannelInfoOpen(false)}
                        data-testid="chat-project-board-link"
                        className="mt-3 inline-flex min-h-8 items-center rounded-lg bg-slate-900 px-3 text-[13px] font-semibold text-white transition-colors hover:bg-slate-700 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white"
                      >
                        {t("header.taskBoard")}
                      </Link>
                    ) : null}
                    {activeChannel?.kind === "division" &&
                    profile.role === "owner" ? (
                      <button
                        type="button"
                        role="menuitem"
                        {...previewDisabledProps(isPreview)}
                        onClick={() => {
                          if (isPreview) return;
                          setChannelInfoOpen(false);
                          setDivisionDialogState({
                            open: true,
                            mode: "edit",
                            channel: activeChannel,
                          });
                        }}
                        data-testid="channel-info-edit-division-btn"
                        className="mt-3 inline-flex min-h-8 items-center rounded-lg border border-slate-300 bg-[var(--bg-card)] px-3 text-[13px] font-semibold text-slate-800 transition-colors hover:bg-[var(--bg-raised)] dark:border-slate-700 dark:bg-[var(--bg-rail)] dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        {t("header.editDivision")}
                      </button>
                    ) : null}
                    {activeChannel ? (
                      <ChatMembersSection
                        variant="dropdown"
                        members={currentChatMembers}
                        agentPresence={agentPresence}
                        agentActivities={channelActivities}
                        memberRoles={
                          effectiveChannelMemberRoles[activeChannel.id] ?? {}
                        }
                        emptyMessage={t("sidebar.noAgentMembersChannel")}
                      />
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
            <button type="button" onClick={() => setAskAiOpen(true)} data-testid="header-ask-ai-link" className="hidden items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[14px] font-medium text-slate-700 transition-colors hover:bg-[var(--bg-raised)] hover:text-slate-950 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-white sm:inline-flex">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} className="h-4 w-4" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15z" /></svg>
              Ask AI
            </button>
            <Link href="/support" data-testid="header-support-link" className="hidden items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[14px] font-medium text-slate-700 transition-colors hover:bg-[var(--bg-raised)] hover:text-slate-950 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-white sm:inline-flex">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} className="h-4 w-4" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path strokeLinecap="round" strokeLinejoin="round" d="M9.5 9.5a2.5 2.5 0 115 .5c-.8.6-2.5 1-2.5 2.5" /><circle cx="12" cy="17" r="0.5" fill="currentColor" /></svg>
              Support
            </Link>

            <div ref={bellRef} className="relative shrink-0">
              <button
                type="button"
                onClick={() => setBellOpen((prev) => !prev)}
                aria-haspopup="menu"
                aria-expanded={bellOpen}
                aria-label={t("header.notifications")}
                data-testid="header-notifications-link"
                className={`relative inline-flex h-9 w-9 items-center justify-center rounded-lg transition-colors ${
                  bellOpen
                    ? "bg-slate-200 text-slate-950 dark:bg-slate-800 dark:text-white"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
                }`}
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
                    d="M14.857 17.082a23.848 23.848 0 005.454-1.31A8.967 8.967 0 0118 9.75V9A6 6 0 006 9v.75a8.967 8.967 0 01-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 01-5.714 0m5.714 0a3 3 0 11-5.714 0"
                  />
                </svg>
                {urgentUnreadCount + inboxUnreadCount > 0 ? (
                  <span
                    data-testid="header-notifications-badge"
                    className="absolute -right-1 -top-1 inline-flex min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 py-0.5 text-[11px] font-bold leading-none text-white ring-2 ring-white dark:ring-slate-900"
                  >
                    {urgentUnreadCount + inboxUnreadCount}
                  </span>
                ) : null}
              </button>

              {bellOpen ? (
                <div
                  role="menu"
                  aria-label={t("header.notificationsAttention")}
                  data-testid="header-notifications-panel"
                  className="absolute right-0 top-full z-50 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-2 shadow-xl dark:bg-[var(--bg-rail)]"
                >
                  <p className="px-2.5 pb-1 pt-1.5 text-[13px] font-bold text-slate-950 dark:text-slate-50">
                    {t("header.needsFollowUp")}
                  </p>
                  {bellRows === null ? (
                    <p className="px-2.5 py-3 text-[13px] text-slate-500 dark:text-slate-400">
                      {t("header.loadingNotifications")}
                    </p>
                  ) : bellRows.length === 0 && inboxUnreadCount === 0 ? (
                    <p className="px-2.5 py-3 text-[13px] text-slate-500 dark:text-slate-400">
                      {t("header.nothingWaiting")}
                    </p>
                  ) : (
                    <div className="space-y-0.5">
                      {bellRows.map((row) => (
                        <Link
                          key={row.labelKey}
                          href={row.href}
                          onClick={() => setBellOpen(false)}
                          className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-[14px] font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-950 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-white"
                        >
                          <span className="truncate">{t(row.labelKey)}</span>
                          <span className="inline-flex min-w-5 shrink-0 items-center justify-center rounded-full bg-rose-600 px-1.5 py-0.5 text-[11px] font-bold leading-none text-white">
                            {row.count}
                          </span>
                        </Link>
                      ))}
                      {inboxUnreadCount > 0 ? (
                        <Link
                          href="/inbox"
                          onClick={() => setBellOpen(false)}
                          className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-[14px] font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-950 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-white"
                        >
                          <span className="truncate">{t("header.unreadInbox")}</span>
                          <span className="inline-flex min-w-5 shrink-0 items-center justify-center rounded-full bg-rose-600 px-1.5 py-0.5 text-[11px] font-bold leading-none text-white">
                            {inboxUnreadCount}
                          </span>
                        </Link>
                      ) : null}
                    </div>
                  )}
                </div>
              ) : null}
            </div>

            <div
              ref={profileMenuRef}
              className="relative shrink-0"
              data-testid="header-user-summary"
            >
              <button
                ref={profileButtonRef}
                type="button"
                onClick={() => setProfileMenuOpen((prev) => !prev)}
                aria-haspopup="menu"
                aria-expanded={profileMenuOpen}
                aria-controls="header-profile-menu"
                aria-label={t("header.profileMenuOf", {
                  name: formatActorDisplayName({
                    agent: profile.agent,
                    user: profile,
                    fallback: profile.full_name,
                  }),
                })}
                data-testid="header-profile-button"
                className="flex items-center gap-1.5 rounded-lg px-1.5 py-1 transition-colors hover:bg-[var(--bg-raised)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 dark:hover:bg-slate-800 dark:focus-visible:ring-slate-400"
              >
                <UserAvatar
                  name={
                    profile.agent
                      ? getAgentDisplayParts(profile.agent).baseName
                      : profile.full_name
                  }
                  avatarUrl={profile.avatar_url}
                  brandColor={profile.agent ? profile.agent.brand_color : null}
                  sizeClassName="h-7 w-7 text-[12px]"
                  roundedClassName="rounded-full"
                  testId="header-user-avatar"
                />
              </button>

              {profileMenuOpen ? (
                <div
                  id="header-profile-menu"
                  role="menu"
                  aria-label={t("profile.menu")}
                  data-testid="header-profile-menu"
                  className="absolute right-0 top-full z-50 mt-2 w-64 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-2 shadow-lg dark:border-slate-700 dark:bg-[var(--bg-rail)]"
                >
                  <div className="flex items-start gap-3 px-2 pb-2 pt-1">
                    <AvatarChangeOverlay
                      name={
                        profile.agent
                          ? getAgentDisplayParts(profile.agent).baseName
                          : profile.full_name
                      }
                      avatarUrl={profile.avatar_url ?? null}
                      brandColor={profile.agent?.brand_color ?? null}
                      testId="header-profile-avatar-change-btn"
                    />
                    <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className="min-w-0 truncate text-[14px] font-semibold text-slate-900 dark:text-[var(--text-primary)]">
                        {formatActorDisplayName({
                          agent: profile.agent,
                          user: profile,
                          fallback: profile.full_name,
                        })}
                      </p>
                      <span
                        data-testid="sidebar-user-role"
                        className={`shrink-0 rounded-full px-1.5 py-0.5 text-[11px] font-semibold ${
                          profile.role === "owner"
                            ? "bg-slate-900 text-white dark:bg-slate-700 dark:text-slate-100"
                            : "bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-200"
                        }`}
                      >
                        {roleLabel(profile.role)}
                      </span>
                    </div>
                    <p
                      className="truncate text-[13px] text-slate-500 dark:text-[var(--text-secondary)]"
                      data-testid="sidebar-user-email"
                    >
                      {profile.email}
                    </p>
                    {profile.agent ? (
                      <div className="mt-1.5 flex items-center gap-1.5 text-[13px] text-slate-600 dark:text-[var(--text-secondary)]">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: profile.agent.brand_color }}
                          aria-hidden="true"
                        />
                        <span className="truncate" data-testid="sidebar-user-agent">
                          Agent: {formatAgentDisplayName(profile.agent)} ({profile.agent.slug})
                        </span>
                      </div>
                    ) : null}
                    </div>
                  </div>

                  <div className="border-t border-slate-100 pt-1.5 dark:border-[var(--border-subtle)]">
                    <button type="button" role="menuitem" aria-expanded={appearanceOpen} data-testid="header-profile-appearance-btn" onClick={() => { setThemePreference(readStoredThemePreference()); setAppearanceOpen((prev) => !prev); }} className="flex min-h-9 w-full items-center justify-between rounded-lg px-2.5 text-left text-[14px] font-medium text-slate-700 transition-colors hover:bg-[var(--bg-raised)] hover:text-slate-950 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-white">
                      {t("profile.appearance")}
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className={`h-3.5 w-3.5 text-slate-400 transition-transform ${appearanceOpen ? "rotate-90" : ""}`} aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" /></svg>
                    </button>
                    {appearanceOpen ? (
                      <div className="pb-1 pl-3">
                        {([["light", t("profile.themeLight")], ["dark", t("profile.themeDark")], ["system", t("profile.themeSystem")]] as const).map(([value, label]) => (
                          <button key={value} type="button" role="menuitemradio" aria-checked={themePreference === value} data-testid={`header-appearance-${value}`} onClick={() => { persistAndApplyTheme(value); setThemePreference(value); }} className="flex min-h-9 w-full items-center justify-between rounded-lg px-2.5 text-left text-[14px] text-slate-700 transition-colors hover:bg-[var(--bg-raised)] hover:text-slate-950 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-white">
                            {label}
                            {themePreference === value ? <span aria-hidden="true">✓</span> : null}
                          </button>
                        ))}
                      </div>
                    ) : null}
                    <button type="button" role="menuitem" aria-expanded={languageOpen} data-testid="header-profile-language-btn" onClick={() => setLanguageOpen((prev) => !prev)} className="flex min-h-9 w-full items-center justify-between rounded-lg px-2.5 text-left text-[14px] font-medium text-slate-700 transition-colors hover:bg-[var(--bg-raised)] hover:text-slate-950 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-white">
                      {t("profile.language")}
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className={`h-3.5 w-3.5 text-slate-400 transition-transform ${languageOpen ? "rotate-90" : ""}`} aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M8.25 4.5l7.5 7.5-7.5 7.5" /></svg>
                    </button>
                    {languageOpen ? (
                      <div className="pb-1 pl-3">
                        {([["id", "Bahasa Indonesia"], ["en", "English"]] as const).map(([value, label]) => (
                          <button key={value} type="button" role="menuitemradio" aria-checked={locale === value} data-testid={`header-language-${value}`} onClick={() => setLocale(value as Locale)} className="flex min-h-9 w-full items-center justify-between rounded-lg px-2.5 text-left text-[14px] text-slate-700 transition-colors hover:bg-[var(--bg-raised)] hover:text-slate-950 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-white">
                            {label}
                            {locale === value ? <span aria-hidden="true">✓</span> : null}
                          </button>
                        ))}
                      </div>
                    ) : null}
                    {profile.role === "owner" ? (
                      <Link
                        href="/status"
                        role="menuitem"
                        onClick={() => setProfileMenuOpen(false)}
                        data-testid="header-profile-status-link"
                        className="flex min-h-9 items-center rounded-lg px-2.5 text-[14px] font-medium text-slate-700 transition-colors hover:bg-[var(--bg-raised)] hover:text-slate-950 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-white"
                      >
                        {t("profile.systemStatus")}
                      </Link>
                    ) : null}
                    <Link
                      href="/reset-password"
                      role="menuitem"
                      onClick={() => setProfileMenuOpen(false)}
                      data-testid="header-profile-password-link"
                      className="flex min-h-9 items-center rounded-lg px-2.5 text-[14px] font-medium text-slate-700 transition-colors hover:bg-[var(--bg-raised)] hover:text-slate-950 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-white"
                    >
                      {t("profile.changePassword")}
                    </Link>
                    <form
                      action={signOut}
                      onSubmit={(event) => {
                        if (isPreview) event.preventDefault();
                      }}
                    >
                      <button
                        type="submit"
                        role="menuitem"
                        {...previewDisabledProps(isPreview)}
                        data-testid="sidebar-logout-btn"
                        className="flex min-h-9 w-full items-center rounded-lg px-2.5 text-left text-[14px] font-medium text-rose-600 transition-colors hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
                      >
                        {t("profile.signOut")}
                      </button>
                    </form>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </header>

        {askAiOpen ? (
          <div className={`${isPreview ? "absolute" : "fixed"} inset-0 z-50 flex items-center justify-center p-4`} role="dialog" aria-modal="true" aria-label={t("header.askAiProAria")} data-testid="ask-ai-pro-modal">
            <button type="button" aria-label={t("header.close")} onClick={() => setAskAiOpen(false)} className={`${isPreview ? "absolute" : "fixed"} inset-0 bg-slate-950/60 backdrop-blur-[1px]`} />
            <div className="relative w-full max-w-sm rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6 shadow-2xl dark:border-slate-700 dark:bg-[var(--bg-rail)]">
              <h2 className="text-[17px] font-semibold text-slate-900 dark:text-[var(--text-primary)]">{t("header.askAiProTitle")}</h2>
              <p className="mt-2 text-[14px] leading-relaxed text-slate-600 dark:text-slate-300">{t("header.askAiProBody")} <a href="mailto:ask@pahamai.com" className="font-medium text-emerald-600 hover:underline dark:text-emerald-400">ask@pahamai.com</a>.</p>
              <button type="button" onClick={() => setAskAiOpen(false)} data-testid="ask-ai-pro-close" className="mt-5 inline-flex min-h-9 items-center rounded-lg bg-slate-900 px-4 text-[14px] font-medium text-white transition-colors hover:bg-slate-700 dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white">{t("header.gotIt")}</button>
            </div>
          </div>
        ) : null}

        <main
          data-preview-scroll-container={
            isPreview && !isChatPage ? "true" : undefined
          }
          className={
            isChatPage
              ? isPreview
                ? "flex min-h-0 flex-1 flex-col overflow-hidden pb-14 lg:pb-0"
                : "flex min-h-0 flex-1 flex-col pb-14 lg:pb-0"
              : isPreview
                ? "min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-3 pt-8 pb-16 sm:px-5 sm:pt-8 lg:px-6 lg:pt-8 lg:pb-8"
                : "flex-1 px-3 pt-8 pb-16 sm:px-5 sm:pt-8 lg:px-6 lg:pt-8 lg:pb-8"
          }
        >
          {children}
        </main>
      </div>

      {profile.role === "owner" && !isPreview ? (
        <>
          <QuickCreateProjectDialog
            open={quickCreateProjectOpen}
            agents={agents}
            onClose={() => setQuickCreateProjectOpen(false)}
            onCreated={(createdProject) => {
              if (createdProject.channel) {
                const newChannel: WorkspaceChannel = {
                  id: createdProject.channel.id,
                  slug: createdProject.channel.slug,
                  name: createdProject.channel.name,
                  description: createdProject.description,
                  kind: "project",
                  agent_id: null,
                  project_id: createdProject.id,
                  agent: null,
                };
                setLocalChannelMutations((prev) => {
                  const base =
                    prev && prev.forChannelsProp === channels
                      ? prev
                      : { forChannelsProp: channels, added: [], updatedById: {} };
                  return {
                    ...base,
                    added: [
                      ...base.added.filter((c) => c.id !== newChannel.id),
                      newChannel,
                    ],
                  };
                });
                setFallbackProjectMemberIds((prev) => ({
                  ...prev,
                  [createdProject.channel!.id]: createdProject.member_agent_ids,
                }));
              }
            }}
          />
          <CreateGeneralChannelDialog
            open={createGeneralChannelOpen}
            agents={agents}
            onClose={() => setCreateGeneralChannelOpen(false)}
            onCreated={({ channel: createdChannel, memberAgentIds }) => {
              setLocalChannelMutations((prev) => {
                const base =
                  prev && prev.forChannelsProp === channels
                    ? prev
                    : { forChannelsProp: channels, added: [], updatedById: {} };
                return {
                  ...base,
                  added: [
                    ...base.added.filter((c) => c.id !== createdChannel.id),
                    createdChannel,
                  ],
                };
              });
              setLocalMemberAgentIds((prev) => ({
                ...prev,
                [createdChannel.id]: memberAgentIds,
              }));
            }}
          />
          <ArchiveGeneralChannelDialog
            channel={archiveChannelTarget}
            onClose={() => setArchiveChannelTarget(null)}
            onArchived={(archivedChannel) => {
              setArchiveChannelTarget(null);
              setLocallyArchivedChannelIds((prev) =>
                prev.includes(archivedChannel.id)
                  ? prev
                  : [...prev, archivedChannel.id]
              );
              if (activeSlug === archivedChannel.slug) {
                router.push("/dashboard");
              }
              router.refresh();
            }}
          />
          <ManageGeneralChannelsDialog
            open={manageGeneralChannelsOpen}
            activeGeneralChannels={generalChannels}
            onClose={() => setManageGeneralChannelsOpen(false)}
            onRequestArchive={(ch) => setArchiveChannelTarget(ch)}
            onRestored={(restoredChannel) => {
              setLocallyArchivedChannelIds((prev) =>
                prev.filter((id) => id !== restoredChannel.id)
              );
              setLocalChannelMutations((prev) => {
                const base =
                  prev && prev.forChannelsProp === channels
                    ? prev
                    : { forChannelsProp: channels, added: [], updatedById: {} };
                return {
                  ...base,
                  added: [
                    ...base.added.filter((c) => c.id !== restoredChannel.id),
                    restoredChannel,
                  ],
                };
              });
              router.refresh();
            }}
          />
          <DivisionDialog
            open={divisionDialogState.open}
            mode={divisionDialogState.mode}
            agents={agents}
            initialChannel={divisionDialogState.channel}
            initialMemberAgentIds={
              divisionDialogState.channel
                ? (effectiveChannelMemberAgentIds[divisionDialogState.channel.id] ??
                    [])
                : []
            }
            initialMemberRoles={
              divisionDialogState.channel
                ? (effectiveChannelMemberRoles[divisionDialogState.channel.id] ??
                    {})
                : {}
            }
            onClose={() =>
              setDivisionDialogState((prev) => ({ ...prev, open: false }))
            }
            onSaved={({ channel: savedChannel, memberAgentIds, memberRoles }) => {
              setLocalChannelMutations((prev) => {
                const base =
                  prev && prev.forChannelsProp === channels
                    ? prev
                    : { forChannelsProp: channels, added: [], updatedById: {} };
                const isExisting = channels.some((c) => c.id === savedChannel.id);
                return {
                  ...base,
                  added: isExisting
                    ? base.added
                    : [
                        ...base.added.filter((c) => c.id !== savedChannel.id),
                        savedChannel,
                      ],
                  updatedById: {
                    ...base.updatedById,
                    [savedChannel.id]: savedChannel,
                  },
                };
              });
              setLocalMemberAgentIds((prev) => ({
                ...prev,
                [savedChannel.id]: memberAgentIds,
              }));
              setLocalMemberRoles((prev) => ({
                ...prev,
                [savedChannel.id]: memberRoles,
              }));
            }}
          />
          <DivisionMembersModal
            channel={divisionMembersModalChannel}
            agents={agents}
            initialMemberAgentIds={
              divisionMembersModalChannel
                ? (effectiveChannelMemberAgentIds[
                    divisionMembersModalChannel.id
                  ] ?? [])
                : []
            }
            initialMemberRoles={
              divisionMembersModalChannel
                ? (effectiveChannelMemberRoles[
                    divisionMembersModalChannel.id
                  ] ?? {})
                : {}
            }
            onClose={() => setDivisionMembersModalChannel(null)}
            onSaved={({ channelId, memberAgentIds, memberRoles }) => {
              setLocalMemberAgentIds((prev) => ({
                ...prev,
                [channelId]: memberAgentIds,
              }));
              setLocalMemberRoles((prev) => ({
                ...prev,
                [channelId]: memberRoles,
              }));
            }}
          />
          <AddAgentModal
            open={addAgentModalOpen}
            agents={agents}
            onClose={() => setAddAgentModalOpen(false)}
          />
        </>
      ) : null}
    </div>
  );
}
