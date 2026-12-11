"use client";

import React, { useState, useEffect } from "react";
import { LiveVisitor } from "@/types/radar";
import { StaffUser } from "@/types/auth";
import { useAuth } from "@/context/AuthContext";
import { resolveBrandColor, hexToRgba } from "@/utils/brandColorUtils";
import {
  getVisitorDisplayName,
  formatVisitorLastTime,
  resolveVisitTrafficAttribution,
} from "@/utils/visitorUtils";
import { formatRepFromStaffList } from "@/utils/repDisplay";
import {
  VisitorCardSkeleton,
  CollapsedAvatarSkeleton,
  ErrorStateCard,
  Skeleton,
} from "@/components/common/Skeleton";
import {
  Search,
  ChevronLeft,
  ChevronRight,
  MessageSquare,
  Trash2,
  Radio,
  RefreshCw,
  Clock,
  Loader2,
} from "lucide-react";

interface VisitorRadarListProps {
  visitors: LiveVisitor[];
  selectedVisitorId: string | null;
  openChatIds?: string[];
  onSelectVisitor: (visitor: LiveVisitor) => void;
  currentUser: StaffUser | null;
  onClaimVisitor: (visitorId: string) => void;
  activeChatCount: number;
  isCollapsed?: boolean;
  onToggleCollapsed?: (collapsed: boolean) => void;
  newChatNotificationCount?: number;
  onClearNewChatNotification?: () => void;
  unreadMessagesByChat?: Record<string, number>;
  reconnectedTimestamps?: Record<string, number>;
  myChatsNotificationCount?: number;
  visitorsNotificationCount?: number;
  totalNotificationCount?: number;
  notifiedVisitorIds?: Set<string>;
  onDeleteVisitor?: (visitorId: string) => void;
  deletingVisitorId?: string | null;
  isLoading?: boolean;
  error?: string | null;
  onRetry?: () => void;
}

export type ChatFilterTab = "my_chats" | "visitors" | "all";

function cleanReference(ref?: string): string {
  if (!ref) return "";
  return ref.replace(/^#+/, "#");
}

function getBrandColor(visitor: LiveVisitor): string {
  if (visitor.brandColor && visitor.brandColor.startsWith("#")) {
    return visitor.brandColor;
  }
  const name = (visitor.brandName || "").toLowerCase();
  const id = (visitor.brandId || "").toLowerCase();
  if (name.includes("royal") || id.includes("royal")) return "#0284c7"; // Sky Blue
  if (name.includes("starlight") || id.includes("starlight")) return "#7c3aed"; // Purple
  return "#4f46e5"; // Indigo default (Apex)
}

function getTrafficTerm(visitor: LiveVisitor): { engine: string; term: string } {
  const attr = resolveVisitTrafficAttribution({
    searchKeyword: visitor.searchKeyword,
    referralSource: visitor.referralSource,
    currentUrl: visitor.currentUrl,
    genre: visitor.manuscript?.genre,
  });
  return { engine: attr.engine, term: attr.term };
}

export function VisitorRadarList({
  visitors,
  selectedVisitorId,
  openChatIds = [],
  onSelectVisitor,
  currentUser,
  onClaimVisitor,
  activeChatCount,
  isCollapsed: propIsCollapsed,
  onToggleCollapsed,
  newChatNotificationCount = 0,
  onClearNewChatNotification,
  unreadMessagesByChat = {},
  reconnectedTimestamps = {},
  myChatsNotificationCount = 0,
  visitorsNotificationCount = 0,
  totalNotificationCount = 0,
  notifiedVisitorIds,
  onDeleteVisitor,
  deletingVisitorId = null,
  isLoading = false,
  error = null,
  onRetry,
}: VisitorRadarListProps) {
  const { brands, users } = useAuth();
  const [activeTab, setActiveTab] = useState<ChatFilterTab>("my_chats");
  const [searchQuery, setSearchQuery] = useState("");
  const [internalCollapsed, setInternalCollapsed] = useState(false);

  const isCollapsed = propIsCollapsed !== undefined ? propIsCollapsed : internalCollapsed;
  const setIsCollapsed = (val: boolean) => {
    if (onToggleCollapsed) {
      onToggleCollapsed(val);
    } else {
      setInternalCollapsed(val);
    }
  };

  const isOwner = currentUser?.role === "owner";
  const isOwnerOrLead = currentUser?.role === "owner" || currentUser?.role === "sales_lead";
  const maxChats = currentUser?.maxConcurrentChats || 4;
  const isAtCapacity = activeChatCount >= maxChats;

  React.useEffect(() => {
    if (!isOwnerOrLead && activeTab === "all") {
      setActiveTab("my_chats");
    }
  }, [isOwnerOrLead, activeTab]);

  // Filter visitors based on tab and search (mutually exclusive: My Chats vs Visitors)
  const filteredVisitors = visitors.filter(v => {
    const isLeadRecordedToAnyRep = Boolean((v.leadId || v.leadRecord) && v.assignedRepId);
    const hasValidPersonalPseudo = Boolean(
      currentUser?.westernPersonaName && currentUser.westernPersonaName !== "Pending Assignment"
    );
    const isLeadRecordedToMe = Boolean(
      isLeadRecordedToAnyRep &&
        (v.assignedRepId === currentUser?.id ||
          (hasValidPersonalPseudo && v.leadRecord?.assignedPersona === currentUser?.westernPersonaName))
    );
    const isJoinedByMe =
      isLeadRecordedToAnyRep &&
      !isLeadRecordedToMe &&
      Boolean(v.joinedReps?.some(r => r.userId === currentUser?.id));

    const effectiveTab = !isOwnerOrLead && activeTab === "all" ? "my_chats" : activeTab;

    if (effectiveTab === "my_chats") {
      // My Chats: Claimed leads assigned to me, OR another rep's lead I explicitly joined as Co-Agent
      if (!isLeadRecordedToMe && !isJoinedByMe) return false;
      if (v.status === "closed") return false;
    } else if (effectiveTab === "visitors") {
      // Visitors: All unclaimed visitors not yet claimed as a lead by any rep
      if (isLeadRecordedToAnyRep) return false;
      if (v.status === "closed") return false;
    } else if (effectiveTab === "all") {
      // All open floor visitors & lead chats (Owner & Team Lead only)
      if (v.status === "closed") return false;
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const vName = getVisitorDisplayName(v).toLowerCase();
      const matchName = vName.includes(q) || (v.authorName || "").toLowerCase().includes(q);
      const matchLoc =
        (v.locationCity || "").toLowerCase().includes(q) ||
        (v.locationStateOrCountry || "").toLowerCase().includes(q);
      const matchGenre =
        (v.manuscript?.genre || "").toLowerCase().includes(q) ||
        (v.books?.[0]?.genre || "").toLowerCase().includes(q) ||
        (v.leadRecord?.genre || "").toLowerCase().includes(q);
      const matchKw = (v.searchKeyword || "").toLowerCase().includes(q);
      const matchUrl = (v.currentUrl || "").toLowerCase().includes(q);
      const matchRef = (v.referenceNumber || "").toLowerCase().includes(q.replace("#", ""));
      if (!matchName && !matchLoc && !matchGenre && !matchKw && !matchUrl && !matchRef) return false;
    }

    return true;
  });

  // Sort visitors strictly by most recent visit (landing/revisit) or message timestamp:
  // 1. Newest visitors and newest messages always appear at the top (even if they leave offline as missed,
  //    or after being clicked/opened).
  // 2. Ties prefer online visitors, then latest activity fallback.
  const sortedVisitors = [...filteredVisitors].sort((a, b) => {
    const interactionA = a.lastInteractionAt ? new Date(a.lastInteractionAt).getTime() : 0;
    const interactionB = b.lastInteractionAt ? new Date(b.lastInteractionAt).getTime() : 0;

    const msgTimeA = a.lastMessage?.createdAt ? new Date(a.lastMessage.createdAt).getTime() : 0;
    const msgTimeB = b.lastMessage?.createdAt ? new Date(b.lastMessage.createdAt).getTime() : 0;

    const createdA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const createdB = b.createdAt ? new Date(b.createdAt).getTime() : 0;

    const timeA = Math.max(interactionA, msgTimeA, createdA);
    const timeB = Math.max(interactionB, msgTimeB, createdB);

    if (timeB !== timeA) return timeB - timeA;
    if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
    const activeFallbackA = new Date(a.lastActive).getTime() || 0;
    const activeFallbackB = new Date(b.lastActive).getTime() || 0;
    return activeFallbackB - activeFallbackA;
  });

  const myChatsCount = visitors.filter(v => {
    const isLeadRecordedToAnyRep = Boolean((v.leadId || v.leadRecord) && v.assignedRepId);
    const hasValidPersonalPseudo = Boolean(
      currentUser?.westernPersonaName && currentUser.westernPersonaName !== "Pending Assignment"
    );
    const isLeadRecordedToMe = Boolean(
      isLeadRecordedToAnyRep &&
        (v.assignedRepId === currentUser?.id ||
          (hasValidPersonalPseudo && v.leadRecord?.assignedPersona === currentUser?.westernPersonaName))
    );
    const isJoinedByMe =
      isLeadRecordedToAnyRep &&
      !isLeadRecordedToMe &&
      Boolean(v.joinedReps?.some(r => r.userId === currentUser?.id));
    return (isLeadRecordedToMe || isJoinedByMe) && v.status !== "closed";
  }).length;

  const visitorsCount = visitors.filter(v => {
    const isLeadRecordedToAnyRep = Boolean((v.leadId || v.leadRecord) && v.assignedRepId);
    return !isLeadRecordedToAnyRep && v.status !== "closed";
  }).length;

  const allCount = visitors.filter(v => v.status !== "closed").length;

  // Collapsed Mode View: Clean expand button + single Chats notification icon with live badge count
  if (isCollapsed) {
    const badgeCount = totalNotificationCount > 0 ? totalNotificationCount : newChatNotificationCount;

    return (
      <div className="flex flex-col h-full bg-white border-r border-slate-200 w-14 shrink-0 items-center py-3 select-none transition-all gap-2">
        {/* Expand Sidebar Button */}
        <button
          type="button"
          onClick={() => setIsCollapsed(false)}
          className="w-9 h-9 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition cursor-pointer"
          title="Expand Chats sidebar"
        >
          <ChevronRight className="w-4 h-4" />
        </button>

        <div className="w-6 h-px bg-slate-200 shrink-0" />

        {/* Chats Tab Notification Summary Icon */}
        <button
          type="button"
          onClick={() => setIsCollapsed(false)}
          className={`relative w-10 h-10 rounded-xl flex items-center justify-center transition cursor-pointer ${
            badgeCount > 0
              ? "bg-indigo-50 text-indigo-600 hover:bg-indigo-100 border border-indigo-200 shadow-2xs"
              : "bg-slate-50 text-slate-500 hover:bg-slate-100 border border-slate-200"
          }`}
          title={badgeCount > 0 ? `${badgeCount} notifications in Chats` : "Open Chats list"}
        >
          <MessageSquare className="w-4.5 h-4.5" />
          {badgeCount > 0 && (
            <span className="absolute -top-1.5 -right-1.5 flex h-4.5 min-w-[18px] px-1 items-center justify-center rounded-full bg-rose-500 text-[9px] font-extrabold text-white shadow-xs ring-2 ring-white">
              {badgeCount > 99 ? "99+" : badgeCount}
            </span>
          )}
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full bg-white border-r border-slate-200 w-76 lg:w-82 shrink-0 select-none overflow-hidden transition-all">
      {/* Header */}
      <div className="h-13 border-b border-slate-200 px-3.5 flex items-center justify-between shrink-0 bg-white">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 leading-tight">Chats</h2>
        </div>

        {/* Right side: Collapse Toggle */}
        <div className="flex items-center gap-1.5">
          {/* Collapse Sidebar Button */}
          <button
            type="button"
            onClick={() => setIsCollapsed(true)}
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
            title="Collapse Chats sidebar"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Tabs & Search Strip */}
      <div className="p-2.5 border-b border-slate-100 bg-slate-50/60 space-y-2 shrink-0">
        {/* Clean Neutral Segmented Tabs (3 Tabs for Owner/Team Lead; 2 Tabs for Sales Rep) */}
        <div
          className={`grid ${
            isOwnerOrLead ? "grid-cols-3" : "grid-cols-2"
          } gap-1 p-1 bg-slate-200/60 rounded-lg text-xs text-center font-medium`}
        >
          <button
            type="button"
            onClick={() => setActiveTab("my_chats")}
            className={`py-1 rounded-md transition flex items-center justify-center gap-1 cursor-pointer truncate ${
              activeTab === "my_chats"
                ? "bg-white text-slate-900 shadow-2xs font-semibold"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <span>My Chats</span>
            {isLoading ? (
              <Skeleton className="w-3.5 h-2.5 rounded bg-slate-300" />
            ) : myChatsNotificationCount > 0 ? (
              <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-rose-500 text-white font-extrabold shadow-2xs animate-pulse">
                {myChatsNotificationCount}
              </span>
            ) : myChatsCount > 0 ? (
              <span className="text-[10px] px-1 rounded-full bg-slate-200/70 text-slate-700 font-semibold">
                {myChatsCount}
              </span>
            ) : null}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("visitors")}
            className={`py-1 rounded-md transition flex items-center justify-center gap-1 cursor-pointer truncate ${
              activeTab === "visitors"
                ? "bg-white text-slate-900 shadow-2xs font-semibold"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <span>Visitors</span>
            {isLoading ? (
              <Skeleton className="w-3.5 h-2.5 rounded bg-slate-300" />
            ) : visitorsNotificationCount > 0 ? (
              <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-rose-500 text-white font-extrabold shadow-2xs animate-pulse">
                {visitorsNotificationCount}
              </span>
            ) : visitorsCount > 0 ? (
              <span className="text-[10px] px-1 rounded-full bg-slate-200/70 text-slate-700 font-semibold">
                {visitorsCount}
              </span>
            ) : null}
          </button>

          {isOwnerOrLead && (
            <button
              type="button"
              onClick={() => setActiveTab("all")}
              className={`py-1 rounded-md transition flex items-center justify-center gap-1 cursor-pointer truncate ${
                activeTab === "all"
                  ? "bg-white text-slate-900 shadow-2xs font-semibold"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <span>All</span>
              {isLoading ? (
                <Skeleton className="w-3.5 h-2.5 rounded bg-slate-300" />
              ) : totalNotificationCount > 0 ? (
                <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-rose-500 text-white font-extrabold shadow-2xs animate-pulse">
                  {totalNotificationCount}
                </span>
              ) : allCount > 0 ? (
                <span className="text-[10px] px-1 rounded-full bg-slate-200/70 text-slate-700 font-semibold">
                  {allCount}
                </span>
              ) : null}
            </button>
          )}
        </div>

        {/* Clean Search Input */}
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
          <input
            type="text"
            placeholder="Search by ID, brand, term..."
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            className="w-full pl-8 pr-2.5 py-1.5 rounded-md border border-slate-200 bg-white text-xs placeholder:text-slate-400 focus:outline-none focus:border-slate-400 transition"
          />
        </div>
      </div>

      {/* Clean Compact Cards List */}
      <div className="flex-1 overflow-y-auto p-2 space-y-1.5 chat-scrollbar">
        {isLoading ? (
          <div className="space-y-1.5 animate-in fade-in">
            {/* Live radar connection indicator */}
            <div className="p-2 rounded-lg bg-indigo-50/70 border border-indigo-100 flex items-center justify-between text-indigo-700 text-[11px] font-semibold">
              <div className="flex items-center gap-2">
                <Radio className="w-3.5 h-3.5 text-indigo-600 animate-pulse shrink-0" />
                <span className="truncate">Scanning live chat radar...</span>
              </div>
              <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 animate-ping shrink-0" />
            </div>
            <VisitorCardSkeleton index={0} />
            <VisitorCardSkeleton index={1} />
            <VisitorCardSkeleton index={2} />
            <VisitorCardSkeleton index={3} />
            <VisitorCardSkeleton index={4} />
          </div>
        ) : error ? (
          <div className="p-2">
            <ErrorStateCard
              title="Radar Sync Paused"
              message={error}
              onRetry={onRetry}
            />
          </div>
        ) : !isOwner && (!currentUser?.assignedBrandIds || currentUser.assignedBrandIds.length === 0) && !currentUser?.assignedBrandId ? (
          <div className="py-10 px-4 text-center text-slate-400 text-xs space-y-1.5">
            <div className="w-8 h-8 rounded-full bg-amber-50 text-amber-600 border border-amber-200 mx-auto flex items-center justify-center font-bold">
              !
            </div>
            <p className="font-bold text-slate-700">No Brands Assigned</p>
            <p className="text-[11px] text-slate-400 max-w-xs mx-auto leading-relaxed">
              You are not assigned to any publishing brands yet. Your Agency Owner can allocate your brands in the Team &amp; Employees roster.
            </p>
          </div>
        ) : sortedVisitors.length === 0 ? (
          <div className="py-12 px-4 text-center text-slate-400 text-xs">
            <p className="font-medium text-slate-600">No conversations</p>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {activeTab === "my_chats"
                ? "No claimed lead chats in your queue right now."
                : activeTab === "visitors"
                ? "No live visitors waiting right now."
                : "No conversations match your search."}
            </p>
          </div>
        ) : (
          sortedVisitors.map(visitor => {
            const isSelected = selectedVisitorId === visitor.id;
            const isOpenInArena = openChatIds.includes(visitor.id);
            const isLeadRecorded = Boolean(visitor.leadId || visitor.leadRecord);
            const isClaimedAny = isLeadRecorded && Boolean(visitor.assignedRepId);
            const isClaimedByMe = isClaimedAny && visitor.assignedRepId === currentUser?.id;
            const isJoinedByMe =
              isClaimedAny &&
              !isClaimedByMe &&
              Boolean(visitor.joinedReps?.some(r => r.userId === currentUser?.id));
            const displayName = getVisitorDisplayName(visitor);
            const isLead = Boolean(visitor.leadId || visitor.leadRecord || visitor.preChatDataJson);
            const traffic = getTrafficTerm(visitor);
            const unread = isOpenInArena ? 0 : unreadMessagesByChat[visitor.id] || 0;
            const isNotifiedChat =
              !isOpenInArena &&
              Boolean(unread > 0 || notifiedVisitorIds?.has(visitor.id));
            const brandColor = resolveBrandColor(visitor, brands);
            const lastTime = formatVisitorLastTime(visitor);
            const isDeletingThis = deletingVisitorId === visitor.id;

            return (
              <div
                key={visitor.id}
                onClick={() => {
                  if (!isDeletingThis) onSelectVisitor(visitor);
                }}
                className={`relative px-3 py-2.5 rounded-lg border transition select-none border-l-4 ${
                  isDeletingThis
                    ? "opacity-50 pointer-events-none bg-rose-50/40 border-rose-200"
                    : isNotifiedChat
                    ? "cursor-pointer bg-rose-50/45 hover:bg-rose-50/70 border-rose-300 shadow-xs"
                    : isSelected || isOpenInArena
                    ? "cursor-pointer bg-indigo-50/45 hover:bg-indigo-50/65 border-indigo-300 shadow-2xs"
                    : "cursor-pointer bg-white hover:bg-slate-50/80 border-slate-200/80 hover:border-slate-300"
                }`}
                style={{
                  borderLeftColor: isNotifiedChat ? "#f43f5e" : brandColor,
                }}
              >
                {/* Line 1: Visitor ID / Name + Lead Badge + Active Status & Last Time */}
                <div className="flex items-center justify-between gap-2 mb-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-xs font-semibold text-slate-900 truncate">
                      {displayName}
                    </span>
                    {isLead && (
                      <span className="px-1.5 py-0.2 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
                        Lead
                      </span>
                    )}
                    {isOpenInArena && (
                      <span className="px-1.5 py-0.2 rounded text-[9px] font-semibold bg-indigo-100/90 text-indigo-700 border border-indigo-200 shrink-0">
                        Open
                      </span>
                    )}
                    {unread > 0 ? (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded-full bg-rose-500 text-white font-bold text-[9px] shrink-0 shadow-2xs">
                        <span className="w-1.5 h-1.5 rounded-full bg-white animate-ping" />
                        <span>{unread} new</span>
                      </span>
                    ) : !isOpenInArena && !visitor.isOnline && !visitor.entertainedAt && notifiedVisitorIds?.has(visitor.id) ? (
                      <span
                        className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded-full bg-amber-500 text-white font-bold text-[9px] shrink-0 shadow-2xs"
                        title="Visitor visited and left before anyone opened or replied to the chat"
                      >
                        <span>Missed</span>
                      </span>
                    ) : !isOpenInArena && notifiedVisitorIds?.has(visitor.id) ? (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded-full bg-rose-500 text-white font-bold text-[9px] shrink-0 shadow-2xs">
                        <span className="w-1.5 h-1.5 rounded-full bg-white animate-ping" />
                        <span>New</span>
                      </span>
                    ) : null}
                    {visitor.isOnline && visitor.isTabFocused !== false && reconnectedTimestamps[visitor.id] && Date.now() - reconnectedTimestamps[visitor.id] < 120000 && (
                      <span
                        className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300 shrink-0 animate-pulse"
                        title="Visitor just returned back online on the website"
                      >
                        Back Online
                      </span>
                    )}
                  </div>

                  {/* Status & Last Time */}
                  <div className="flex items-center gap-2 shrink-0">
                    {lastTime && (
                      <span
                        suppressHydrationWarning
                        className="text-[10px] font-medium text-slate-400 flex items-center gap-0.5 shrink-0"
                        title={
                          visitor.lastMessage?.createdAt
                            ? `Last message: ${new Date(visitor.lastMessage.createdAt).toLocaleString()}`
                            : `Last active: ${new Date(visitor.lastActive).toLocaleString()}`
                        }
                      >
                        <Clock className="w-2.5 h-2.5 text-slate-400 shrink-0" />
                        <span>{lastTime}</span>
                      </span>
                    )}
                    {visitor.isOnline && visitor.isTabFocused !== false ? (
                      <span className="flex items-center gap-1 text-[11px] font-medium text-emerald-600 shrink-0" title="Visitor is actively viewing website tab">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                        Active
                      </span>
                    ) : visitor.isOnline && visitor.isTabFocused === false ? (
                      <span className="flex items-center gap-1 text-[11px] font-medium text-amber-600 shrink-0" title="Website is open in browser, but visitor switched tabs">
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                        Switched Tab
                      </span>
                    ) : (
                      <span className="flex items-center gap-1 text-[11px] font-medium text-slate-400 shrink-0" title="Visitor closed website">
                        <span className="w-1.5 h-1.5 rounded-full bg-slate-300" />
                        Offline
                      </span>
                    )}
                  </div>
                </div>

                {/* Message Snippet or Live Typing Preview */}
                {visitor.typingText ? (
                  <div className="text-[11px] text-amber-600 italic truncate mb-1.5 flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-ping shrink-0" />
                    <span className="truncate">typing: &quot;{visitor.typingText}&quot;</span>
                  </div>
                ) : visitor.lastMessage?.content ? (
                  <div className="text-[11px] text-slate-500 truncate mb-1.5" title={visitor.lastMessage.content}>
                    {visitor.lastMessage.senderType !== "system" &&
                      !/^\[(Floor Coverage Required|Auto-Reroute|Lead Created|Auto-Transcript Dispatched|Staff Joined|Staff Left|Chat Released|Chat Transferred|Chat Resolved)\]/i.test(
                        visitor.lastMessage.content
                      ) && (
                      <span className="font-medium text-slate-600">
                        {visitor.lastMessage.senderType === "author" ? "Visitor:" : "Rep:"}{" "}
                      </span>
                    )}
                    {visitor.lastMessage.content.replace(
                      /^\[(Floor Coverage Required|Auto-Reroute|Lead Created|Auto-Transcript Dispatched|Staff Joined|Staff Left|Chat Released|Chat Transferred|Chat Resolved)\]:\s*/i,
                      ""
                    )}
                  </div>
                ) : (
                  <div className="text-[11px] italic truncate mb-1.5 text-slate-400">
                    {!visitor.isOnline && !visitor.entertainedAt
                      ? "Missed visitor — left before chat started"
                      : "Visited website — no messages yet"}
                  </div>
                )}

                {/* Line 2: Brand + Search Term + Quick Claim */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0 truncate">
                    {/* Brand Tag with Dynamic Brand Color */}
                    <span
                      className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded border max-w-[95px] shrink-0 transition"
                      style={{
                        backgroundColor: hexToRgba(brandColor, 0.1),
                        color: brandColor,
                        borderColor: hexToRgba(brandColor, 0.25),
                      }}
                      title={visitor.brandName}
                    >
                      <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: brandColor }} />
                      <span className="truncate">{visitor.brandName}</span>
                    </span>

                    {/* Search Term / Traffic Source */}
                    <div className="flex items-center gap-1 text-[11px] text-slate-500 truncate" title={`${traffic.engine}: ${traffic.term}`}>
                      <Search className="w-3 h-3 text-slate-400 shrink-0" />
                      <span className="truncate">
                        <span className="font-medium text-slate-700">{traffic.engine}:</span> {traffic.term}
                      </span>
                    </div>
                  </div>

                  {/* Rep Status & Delete Option */}
                  <div className="flex items-center gap-1 shrink-0">
                    {isClaimedByMe ? (
                      <span
                        className="text-[10px] font-semibold text-indigo-600 bg-indigo-50 border border-indigo-200 px-1.5 py-0.2 rounded shrink-0"
                        title="Assigned to you"
                      >
                        My Lead
                      </span>
                    ) : visitor.isCoveringForOfflineRep && visitor.leadOwnerRepName ? (
                      <span
                        className="text-[10px] font-bold text-amber-800 bg-amber-50 border border-amber-300 px-1.5 py-0.2 rounded truncate max-w-[125px] shrink-0"
                        title={`Owner: ${formatRepFromStaffList(visitor.leadOwnerRepName, users, visitor.brandName || visitor.brandId)} (Rep is away — floor coverage active)`}
                      >
                        Cover: {formatRepFromStaffList(visitor.leadOwnerRepName, users, visitor.brandName || visitor.brandId)}
                      </span>
                    ) : isJoinedByMe ? (
                      <span
                        className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.2 rounded shrink-0"
                        title="You joined this chat as a co-agent"
                      >
                        Co-Agent
                      </span>
                    ) : visitor.assignedRepId && isLeadRecorded ? (
                      <span
                        className="text-[10px] font-medium text-slate-600 bg-slate-100 border border-slate-200 px-1.5 py-0.2 rounded truncate max-w-[120px] shrink-0"
                        title={`Assigned Lead to ${formatRepFromStaffList(visitor.assignedRepName, users, visitor.brandName || visitor.brandId, visitor.assignedRepId)}`}
                      >
                        {formatRepFromStaffList(visitor.assignedRepName, users, visitor.brandName || visitor.brandId, visitor.assignedRepId) || "Assigned"}
                      </span>
                    ) : visitor.entertainedBy ? (
                      <span
                        className="text-[10px] font-medium text-sky-700 bg-sky-50 border border-sky-200 px-1.5 py-0.2 rounded truncate max-w-[120px] shrink-0"
                        title={`Currently being entertained by ${formatRepFromStaffList(visitor.entertainedBy, users, visitor.brandName || visitor.brandId)}`}
                      >
                        with {formatRepFromStaffList(visitor.entertainedBy, users, visitor.brandName || visitor.brandId)}
                      </span>
                    ) : (
                      <span
                        className="text-[10px] font-medium text-slate-500 bg-slate-100 px-1.5 py-0.2 rounded shrink-0"
                        title="Unclaimed on floor — any available closer can pick up"
                      >
                        Floor
                      </span>
                    )}

                    {onDeleteVisitor && isOwner && (
                      <button
                        type="button"
                        disabled={isDeletingThis}
                        onClick={e => {
                          e.stopPropagation();
                          if (!isDeletingThis) onDeleteVisitor(visitor.id);
                        }}
                        className="p-0.5 rounded text-slate-300 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer shrink-0 disabled:opacity-100 disabled:cursor-wait"
                        title={isDeletingThis ? "Deleting session..." : "Remove visitor session"}
                      >
                        {isDeletingThis ? (
                          <Loader2 className="w-3 h-3 animate-spin text-rose-600" />
                        ) : (
                          <Trash2 className="w-3 h-3" />
                        )}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
