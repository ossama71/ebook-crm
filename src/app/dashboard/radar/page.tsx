"use client";

import React, { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { useAuth } from "@/context/AuthContext";
import {
  LiveVisitor,
  ChatMessage,
  CannedScript,
  ChatFileAttachment,
  FollowupReminder,
  LeadRecord,
  NegotiationLead,
  VisitorStatus,
  BookProject,
  RepFloorStatus,
  RepAvailabilityState,
} from "@/types/radar";
import { StaffUser } from "@/types/auth";
import { getStoredNegotiationLeads, saveStoredNegotiationLeads, mapDbLeadToNegotiationLead } from "@/utils/leadStorage";
import { getVisitorDisplayName } from "@/utils/visitorUtils";
import { VisitorRadarList } from "@/components/radar/VisitorRadarList";
import { SalesChatArena } from "@/components/radar/SalesChatArena";
import { ErrorBoundary } from "@/components/common/ErrorBoundary";
import { ArenaSkeleton } from "@/components/common/Skeleton";
import { FloorConcurrencyStrip } from "@/components/radar/FloorConcurrencyStrip";
import { MarketerAttributionView } from "@/components/radar/MarketerAttributionView";
import { ManageScriptsModal } from "@/components/radar/ManageScriptsModal";
import { SetFollowupModal } from "@/components/radar/SetFollowupModal";
import { ConfirmModal } from "@/components/common/ConfirmModal";
import { initAudioUnlock, playNegativeCsatAlert } from "@/utils/audioAlerts";
import { resolveBrandColor, hexToRgba } from "@/utils/brandColorUtils";
import { useToast } from "@/context/ToastContext";
import { useRadarNotifications } from "@/context/RadarNotificationContext";
import { useRealtime } from "@/context/RealtimeContext";
import { extractApiErrorMessage, getFriendlyErrorMessage, safeParseResponseJson } from "@/lib/clientError";
import {
  MessageSquare,
  Zap,
  Minus,
  X,
  Compass,
  Clock,
  Sparkles,
  ArrowRight,
  UserCheck,
  CheckCircle2,
  Calendar,
} from "lucide-react";

export default function RadarPage() {
  const { currentUser, isMainSidebarCollapsed, getPersonaForBrand, brands } = useAuth();
  const toast = useToast();
  const {
    totalNotificationCount,
    myChatsNotificationCount,
    visitorsNotificationCount,
    notifiedVisitorIds,
    unreadMessagesByChat: contextUnreadMessages,
    reconnectedTimestamps: contextReconnectedTimestamps,
    clearChatNotifications,
    clearVisitorsNotifications,
    clearMyChatsNotifications,
    setActiveVisibleChatIds,
  } = useRadarNotifications();

  const { on } = useRealtime();

  const [visitors, setVisitors] = useState<LiveVisitor[]>([]);
  const [messagesMap, setMessagesMap] = useState<Record<string, ChatMessage[]>>({});
  const messagesMapRef = useRef(messagesMap);
  messagesMapRef.current = messagesMap;
  const [isLoadingVisitors, setIsLoadingVisitors] = useState(true);
  const [visitorsError, setVisitorsError] = useState<string | null>(null);
  const [loadingMessagesIds, setLoadingMessagesIds] = useState<Set<string>>(new Set());
  const [messagesErrors, setMessagesErrors] = useState<Record<string, string>>({});
  const [isLoadingFloor, setIsLoadingFloor] = useState(true);
  const [visitorToDelete, setVisitorToDelete] = useState<LiveVisitor | null>(null);
  const [deletingVisitorId, setDeletingVisitorId] = useState<string | null>(null);
  const [reconnectedTimestamps, setReconnectedTimestamps] = useState<Record<string, number>>({});

  // Inbound notifications & audio alert refs
  const knownVisitorIdsRef = useRef<Set<string>>(new Set());
  const onlineStatusMapRef = useRef<Map<string, boolean>>(new Map());
  const isInitialVisitorsFetchRef = useRef(true);
  const knownMessageIdsRef = useRef<Set<string>>(new Set());
  const isInitialMessagesFetchRef = useRef(true);
  const knownNegativeCsatAlertIdsRef = useRef<Set<string>>(new Set());

  // In-flight concurrency locks to prevent stacked pending requests
  const isFetchingVisitorsRef = useRef<boolean>(false);
  const pendingVisitorsRefetchRef = useRef<boolean>(false);
  const isFetchingFloorMetricsRef = useRef<boolean>(false);
  const isFetchingMessagesRef = useRef<Record<string, boolean>>({});

  // Notification counters
  const [newChatsForCollapsedCount, setNewChatsForCollapsedCount] = useState<number>(0);
  const [unreadMessagesByChat, setUnreadMessagesByChat] = useState<Record<string, number>>({});
  const [firstUnreadMessageByChat, setFirstUnreadMessageByChat] = useState<Record<string, string>>({});

  // Unlock Web Audio API on first user interaction
  useEffect(() => {
    initAudioUnlock();
  }, []);

  // Multi-chat dock management: Persisted across reloads and tab switches
  // Initialized identically on SSR and initial client hydration to eliminate hydration mismatches
  const [hasMounted, setHasMounted] = useState<boolean>(false);
  const [openedChatIds, setOpenedChatIds] = useState<string[]>([]);
  const [minimizedChatIds, setMinimizedChatIds] = useState<string[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const activeChatIdRef = useRef(activeChatId);
  activeChatIdRef.current = activeChatId;
  const parallelChatIdsRef = useRef<string[]>([]);
  const lastAutoEntertainAtRef = useRef<Record<string, number>>({});
  const returnedInteractionTimestampsRef = useRef<Record<string, number>>({});

  const markVisibleChatEntertainedSilently = useCallback((visitorId: string) => {
    if (!visitorId) return;
    const now = Date.now();
    if (now - (lastAutoEntertainAtRef.current[visitorId] || 0) < 2500) return;
    lastAutoEntertainAtRef.current[visitorId] = now;
    fetch(`/api/radar/visitors/${visitorId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "entertain" }),
    }).catch(() => {});
  }, []);

  useEffect(() => {
    setHasMounted(true);
    try {
      const savedOpened = sessionStorage.getItem("omni_radar_opened_chats");
      if (savedOpened) {
        const parsed = JSON.parse(savedOpened);
        if (Array.isArray(parsed)) setOpenedChatIds(parsed);
      }
      const savedMin = sessionStorage.getItem("omni_radar_minimized_chats");
      if (savedMin) {
        const parsed = JSON.parse(savedMin);
        if (Array.isArray(parsed)) setMinimizedChatIds(parsed);
      }
      const savedActive = sessionStorage.getItem("omni_radar_active_chat");
      if (savedActive) setActiveChatId(savedActive);
    } catch {
      // ignore
    }
  }, []);

  // Sync open chats state to sessionStorage (guarded so empty SSR state never overwrites stored chats)
  useEffect(() => {
    if (!hasMounted) return;
    try {
      sessionStorage.setItem("omni_radar_opened_chats", JSON.stringify(openedChatIds));
      sessionStorage.setItem("omni_radar_minimized_chats", JSON.stringify(minimizedChatIds));
      if (activeChatId) {
        sessionStorage.setItem("omni_radar_active_chat", activeChatId);
      } else {
        sessionStorage.removeItem("omni_radar_active_chat");
      }
    } catch {
      // ignore
    }
  }, [hasMounted, openedChatIds, minimizedChatIds, activeChatId]);

  // Open chat if visitorId is present in URL search params (e.g. from Cold Lead Pool or Campaigns)
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const params = new URLSearchParams(window.location.search);
      const targetVisitorId = params.get("visitorId");
      if (targetVisitorId) {
        setOpenedChatIds(prev => (prev.includes(targetVisitorId) ? prev : [...prev, targetVisitorId]));
        setActiveChatId(targetVisitorId);
      }
    } catch {
      // ignore
    }
  }, []);

  // Chats list sidebar collapsed state (tracked to determine parallel slots)
  const [isChatsSidebarCollapsed, setIsChatsSidebarCollapsedState] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("omni_chats_sidebar_collapsed");
      if (saved !== null) {
        setIsChatsSidebarCollapsedState(saved === "true");
      }
    } catch {
      // ignore
    }
  }, []);

  const setIsChatsSidebarCollapsed = (val: boolean | ((prev: boolean) => boolean)) => {
    setIsChatsSidebarCollapsedState(prev => {
      const nextVal = typeof val === "function" ? val(prev) : val;
      try {
        localStorage.setItem("omni_chats_sidebar_collapsed", String(nextVal));
      } catch {
        // ignore
      }
      return nextVal;
    });
  };

  // 3 parallel chats appear ONLY when both sidebars are collapsed; otherwise 2 chats max
  const bothSidebarsCollapsed = Boolean(isMainSidebarCollapsed && isChatsSidebarCollapsed);
  const parallelCapacity = bothSidebarsCollapsed ? 3 : 2;

  // Modals state
  const [isScriptsModalOpen, setIsScriptsModalOpen] = useState(false);
  const [followupVisitor, setFollowupVisitor] = useState<LiveVisitor | null>(null);
  const [scripts, setScripts] = useState<CannedScript[]>([]);
  const [floorReps, setFloorReps] = useState<RepFloorStatus[]>([]);
  const [floorSettings, setFloorSettings] = useState<{
    targetFrtSeconds?: number;
    criticalFrtAlertSeconds?: number;
    showFloorLeaderboardToReps?: boolean;
    enableGranularRepStatus?: boolean;
    enableNegativeCsatAlert?: boolean;
    negativeCsatThreshold?: number;
    enableChatDispositions?: boolean;
    requireDispositionOnResolve?: boolean;
    customDispositionTags?: string;
    enableRepeatVisitorHistory?: boolean;
    maxPastSessionsDisplay?: number;
    negativeCsatAlertSound?: boolean;
    notifySupervisorsOnly?: boolean;
  } | undefined>(undefined);

  const floorSettingsRef = useRef(floorSettings);
  floorSettingsRef.current = floorSettings;

  const fetchFloorMetrics = useCallback(async () => {
    if (isFetchingFloorMetricsRef.current) return;
    isFetchingFloorMetricsRef.current = true;
    try {
      if (typeof navigator !== "undefined" && !navigator.onLine) return;
      const res = await fetch("/api/radar/reps-concurrency");
      if (!res.ok) return;
      const data = await res.json();
      if (data.success && Array.isArray(data.reps)) {
        setFloorReps(data.reps);
        if (data.settings) setFloorSettings(data.settings);
      }
    } catch (err: any) {
      const isNetworkDrop =
        err?.name === "TypeError" ||
        err?.message?.includes("fetch") ||
        err?.message?.includes("Failed to fetch") ||
        err?.message?.includes("NetworkError");
      if (!isNetworkDrop) {
        console.error("Failed to fetch floor concurrency metrics:", err);
      }
    } finally {
      isFetchingFloorMetricsRef.current = false;
      setIsLoadingFloor(false);
    }
  }, []);

  useEffect(() => {
    fetchFloorMetrics();
    const interval = setInterval(() => {
      fetchFloorMetrics();
    }, 30000);
    return () => clearInterval(interval);
  }, [fetchFloorMetrics]);

  const handleFloorAvailabilityChange = useCallback((newAvail: RepAvailabilityState) => {
    if (!currentUser?.id) return;
    setFloorReps(prev =>
      prev.map(r => {
        if (r.userId === currentUser.id) {
          const isOff = newAvail === "offline";
          return {
            ...r,
            floorAvailability: newAvail,
            isOnline: !isOff,
            status: isOff
              ? "offline"
              : newAvail === "on_call" || newAvail === "break" || newAvail === "wrap_up"
              ? "away"
              : "online",
          };
        }
        return r;
      })
    );
  }, [currentUser?.id]);

  const isMarketer = currentUser?.role === "marketer";
  const isOwner = currentUser?.role === "owner";
  const isLead = currentUser?.role === "sales_lead";

  // Brand-aware persona for current user
  const currentPersona =
    (currentUser?.westernPersonaName && currentUser.westernPersonaName !== "Pending Assignment"
      ? currentUser.westernPersonaName
      : null) ||
    currentUser?.realFullName ||
    "Sales Specialist";

  // Fetch visitors from PostgreSQL
  const fetchVisitors = useCallback(async () => {
    if (isFetchingVisitorsRef.current) {
      pendingVisitorsRefetchRef.current = true;
      return;
    }
    isFetchingVisitorsRef.current = true;
    try {
      if (typeof navigator !== "undefined" && !navigator.onLine) return;
      const res = await fetch("/api/radar/visitors");
      const data = await safeParseResponseJson(res);
      if (!res.ok) {
        setVisitorsError(await extractApiErrorMessage(res, "Unable to sync floor visitors right now.", data));
        return;
      }
      if (data?.success && Array.isArray(data.visitors)) {
        setVisitorsError(null);
        const dedupedMap = new Map<string, LiveVisitor>();
        for (const v of data.visitors as LiveVisitor[]) {
          if (v?.id && !dedupedMap.has(v.id)) {
            dedupedMap.set(v.id, v);
          }
        }
        const fetchedVisitors: LiveVisitor[] = Array.from(dedupedMap.values()).map(v => {
          const returnedAtMs = returnedInteractionTimestampsRef.current[v.id] || 0;
          const currentInteractionMs = v.lastInteractionAt ? new Date(v.lastInteractionAt).getTime() : 0;
          return returnedAtMs > currentInteractionMs
            ? { ...v, lastInteractionAt: new Date(returnedAtMs).toISOString() }
            : v;
        });
        setVisitors(fetchedVisitors);

        // Pre-warm messagesMap synchronously so opening ANY chat renders instantly on frame 1
        setMessagesMap(prev => {
          let changed = false;
          const next = { ...prev };
          fetchedVisitors.forEach(v => {
            if (v.messages && v.messages.length > 0) {
              const current = next[v.id];
              if (
                !current ||
                current.length !== v.messages.length ||
                current[current.length - 1]?.id !== v.messages[v.messages.length - 1]?.id
              ) {
                next[v.id] = v.messages;
                changed = true;
              }
            }
          });
          return changed ? next : prev;
        });

        // Detect brand-new inbound chats and returning visitors/leads coming back online
        if (isInitialVisitorsFetchRef.current) {
          fetchedVisitors.forEach(v => {
            knownVisitorIdsRef.current.add(v.id);
            onlineStatusMapRef.current.set(v.id, v.isOnline);
            if (v.messages && Array.isArray(v.messages)) {
              v.messages.forEach(m => knownMessageIdsRef.current.add(m.id));
            } else if (v.lastMessage && v.lastMessage.senderType === "author") {
              knownMessageIdsRef.current.add(v.lastMessage.id);
            }
          });
          isInitialVisitorsFetchRef.current = false;
          isInitialMessagesFetchRef.current = false;
        } else {
          // 1. Brand new visitors who have never been seen before
          const brandNew = fetchedVisitors.filter(v => !knownVisitorIdsRef.current.has(v.id));

          // 2. Returning visitors or leads who were offline and have now come back online!
          let returningCount = 0;
          const newlyReturnedMap: Record<string, number> = {};
          const nowTs = Date.now();

          fetchedVisitors.forEach(v => {
            const wasKnown = knownVisitorIdsRef.current.has(v.id);
            const wasOnline = onlineStatusMapRef.current.get(v.id);
            const lastActiveMs = new Date(v.lastActive).getTime();
            const createdMs = v.createdAt ? new Date(v.createdAt).getTime() : 0;
            const isFirstSession = !createdMs || nowTs - createdMs < 20000;
            const isFreshActivity = !Number.isNaN(lastActiveMs) && nowTs - lastActiveMs < 90000;
            const isReturning =
              wasKnown &&
              wasOnline === false &&
              Boolean(v.isOnline) &&
              v.isTabFocused !== false &&
              isFreshActivity &&
              !isFirstSession;

            if (isReturning) {
              returningCount++;
              newlyReturnedMap[v.id] = nowTs;
              returnedInteractionTimestampsRef.current[v.id] = nowTs;
              v.lastInteractionAt = new Date(
                Math.max(nowTs, v.lastInteractionAt ? new Date(v.lastInteractionAt).getTime() : 0)
              ).toISOString();
            }
            onlineStatusMapRef.current.set(v.id, v.isOnline);
          });

          if (brandNew.length > 0) {
            brandNew.forEach(v => {
              knownVisitorIdsRef.current.add(v.id);
              onlineStatusMapRef.current.set(v.id, v.isOnline);
              if (v.messages && Array.isArray(v.messages)) {
                v.messages.forEach(m => knownMessageIdsRef.current.add(m.id));
              }
            });
          }

          if (Object.keys(newlyReturnedMap).length > 0) {
            setReconnectedTimestamps(prev => ({ ...prev, ...newlyReturnedMap }));
            setVisitors(prev =>
              prev.map(item =>
                newlyReturnedMap[item.id]
                  ? {
                      ...item,
                      lastInteractionAt: new Date(
                        Math.max(
                          newlyReturnedMap[item.id],
                          item.lastInteractionAt ? new Date(item.lastInteractionAt).getTime() : 0
                        )
                      ).toISOString(),
                    }
                  : item
              )
            );
          }

          if (brandNew.length > 0 || returningCount > 0) {
            setNewChatsForCollapsedCount(prev => prev + brandNew.length + returningCount);
          }
        }

        // Detect Negative CSAT Escalation Alerts (<= threshold)
        const currentFloorSettings = floorSettingsRef.current;
        if (currentFloorSettings?.enableNegativeCsatAlert !== false) {
          const isSupervisor = currentUser?.role === "owner" || currentUser?.role === "sales_lead";
          const canHearAlert = !currentFloorSettings?.notifySupervisorsOnly || isSupervisor;
          const threshold = currentFloorSettings?.negativeCsatThreshold ?? 2;

          fetchedVisitors.forEach(v => {
            if (v.csatRating !== null && v.csatRating !== undefined && v.csatRating <= threshold) {
              if (!knownNegativeCsatAlertIdsRef.current.has(v.id)) {
                knownNegativeCsatAlertIdsRef.current.add(v.id);
                if (
                  !isInitialVisitorsFetchRef.current &&
                  canHearAlert &&
                  currentFloorSettings?.negativeCsatAlertSound !== false
                ) {
                  playNegativeCsatAlert({
                    reason: `Negative CSAT Rating (${v.csatRating}★)`,
                    detail: `${v.authorName || "Visitor"} rated ${v.csatRating}★`,
                    brandName: v.brandName || undefined,
                    source: "radar",
                  });
                }
              }
            }
          });
        }

        // Detect new incoming author messages across all visitors
        const isPageVisible = typeof document === "undefined" || !document.hidden;
        fetchedVisitors.forEach(v => {
          const isOpenAndVisible =
            isPageVisible &&
            (activeChatIdRef.current === v.id || parallelChatIdsRef.current.includes(v.id));

          if (v.messages && Array.isArray(v.messages)) {
            v.messages.forEach(m => {
              if (!knownMessageIdsRef.current.has(m.id)) {
                // If the chat is active/visible in current viewport, mark known without unread alarm
                if (isOpenAndVisible) {
                  knownMessageIdsRef.current.add(m.id);
                } else if (m.senderType === "author") {
                  knownMessageIdsRef.current.add(m.id);
                  if (!isInitialMessagesFetchRef.current) {
                    setUnreadMessagesByChat(prev => ({
                      ...prev,
                      [v.id]: (prev[v.id] || 0) + 1,
                    }));
                    setFirstUnreadMessageByChat(prev => {
                      if (!prev[v.id]) {
                        return { ...prev, [v.id]: m.id };
                      }
                      return prev;
                    });
                  }
                } else {
                  knownMessageIdsRef.current.add(m.id);
                }
              }
            });
          } else if (v.lastMessage && v.lastMessage.senderType === "author") {
            const msgId = v.lastMessage.id;
            if (!knownMessageIdsRef.current.has(msgId)) {
              if (isOpenAndVisible) {
                knownMessageIdsRef.current.add(msgId);
              } else {
                knownMessageIdsRef.current.add(msgId);
                if (!isInitialMessagesFetchRef.current) {
                  setUnreadMessagesByChat(prev => ({
                    ...prev,
                    [v.id]: (prev[v.id] || 0) + 1,
                  }));
                  setFirstUnreadMessageByChat(prev => {
                    if (!prev[v.id]) {
                      return { ...prev, [v.id]: msgId };
                    }
                    return prev;
                  });
                }
              }
            }
          }
        });

        // Clear local unread messages if entertained, closed, deleted, or visible on screen
        const activeIdSet = new Set(fetchedVisitors.map(v => v.id));
        const closedOrOtherIds = new Set<string>();
        fetchedVisitors.forEach(v => {
          const isClaimedOther = Boolean(
            (v.leadId || v.leadRecord) &&
              v.assignedRepId &&
              v.assignedRepId !== currentUser?.id &&
              !v.joinedReps?.some(r => r.userId === currentUser?.id)
          );
          if (v.status === "closed" || isClaimedOther) {
            closedOrOtherIds.add(v.id);
          }
          if (v.entertainedAt) {
            const entertainedTs = new Date(v.entertainedAt).getTime();
            const lastMsgTs = v.lastMessage?.createdAt ? new Date(v.lastMessage.createdAt).getTime() : 0;
            if (entertainedTs >= lastMsgTs) {
              closedOrOtherIds.add(v.id);
            }
          }
        });

        setUnreadMessagesByChat(prev => {
          let changed = false;
          const next = { ...prev };
          for (const key of Object.keys(next)) {
            if (!activeIdSet.has(key) || closedOrOtherIds.has(key)) {
              delete next[key];
              changed = true;
            }
          }
          return changed ? next : prev;
        });

        if (closedOrOtherIds.size > 0) {
          setFirstUnreadMessageByChat(prev => {
            let changed = false;
            const next = { ...prev };
            closedOrOtherIds.forEach(id => {
              if (next[id]) {
                delete next[id];
                changed = true;
              }
            });
            return changed ? next : prev;
          });
        }

        isInitialMessagesFetchRef.current = false;
      } else {
        setVisitorsError(await extractApiErrorMessage(res, "Unable to sync floor visitors.", data));
      }
    } catch (err: any) {
      const isNetworkDrop =
        err?.name === "TypeError" ||
        err?.message?.includes("fetch") ||
        err?.message?.includes("Failed to fetch") ||
        err?.message?.includes("NetworkError");

      if (isNetworkDrop) {
        console.warn("Live chat radar polling re-establishing connection...");
      } else {
        console.error("Failed to fetch live visitors:", err);
        setVisitorsError(getFriendlyErrorMessage(err, "Unable to connect to live chat radar."));
      }
    } finally {
      isFetchingVisitorsRef.current = false;
      setIsLoadingVisitors(false);
      if (pendingVisitorsRefetchRef.current) {
        pendingVisitorsRefetchRef.current = false;
        Promise.resolve().then(() => fetchVisitors());
      }
    }
  }, [currentUser?.role, currentUser?.id]);

  // Fetch messages for a specific visitor (isSilent avoids flashing loading skeletons during polling)
  const fetchMessagesForVisitor = useCallback(async (visitorId: string, isSilent = false) => {
    if (!visitorId) return;
    if (isFetchingMessagesRef.current[visitorId]) return;
    isFetchingMessagesRef.current[visitorId] = true;

    const hasCachedMessages = (messagesMapRef.current[visitorId]?.length ?? 0) > 0;
    const shouldShowSkeleton = !isSilent && !hasCachedMessages;

    if (shouldShowSkeleton) {
      setLoadingMessagesIds(prev => new Set(prev).add(visitorId));
    }
    if (!isSilent) {
      setMessagesErrors(prev => {
        if (!prev[visitorId]) return prev;
        const next = { ...prev };
        delete next[visitorId];
        return next;
      });
    }

    try {
      if (typeof navigator !== "undefined" && !navigator.onLine) return;
      const res = await fetch(`/api/radar/visitors/${visitorId}/messages`);
      const data = await safeParseResponseJson(res);
      if (!res.ok) {
        if (!isSilent) {
          const msg = await extractApiErrorMessage(res, "Could not load chat messages.", data);
          setMessagesErrors(prev => ({ ...prev, [visitorId]: msg }));
        }
        return;
      }
      if (data?.success && Array.isArray(data.messages)) {
        const msgs: ChatMessage[] = data.messages;
        const isFirstChatLoad = !messagesMapRef.current[visitorId] || messagesMapRef.current[visitorId].length === 0;
        const isPageVisible = typeof document === "undefined" || !document.hidden;
        const isActiveChat =
          isPageVisible &&
          (activeChatIdRef.current === visitorId || parallelChatIdsRef.current.includes(visitorId));

        // Detect new incoming messages from author
        msgs.forEach(m => {
          if (!knownMessageIdsRef.current.has(m.id)) {
            knownMessageIdsRef.current.add(m.id);
            if (!isFirstChatLoad && !isActiveChat && m.senderType === "author" && !isInitialMessagesFetchRef.current) {
              setUnreadMessagesByChat(prev => ({
                ...prev,
                [visitorId]: (prev[visitorId] || 0) + 1,
              }));
              setFirstUnreadMessageByChat(prev => {
                if (!prev[visitorId]) {
                  return { ...prev, [visitorId]: m.id };
                }
                return prev;
              });
            }
          }
        });

        setMessagesMap(prev => ({
          ...prev,
          [visitorId]: msgs,
        }));
      } else {
        if (!isSilent) {
          setMessagesErrors(prev => ({ ...prev, [visitorId]: getFriendlyErrorMessage(data?.error, "Failed to load messages.") }));
        }
      }
    } catch (err: any) {
      const isNetworkDrop =
        err?.name === "TypeError" ||
        err?.message?.includes("fetch") ||
        err?.message?.includes("Failed to fetch") ||
        err?.message?.includes("NetworkError");

      if (isNetworkDrop) {
        if (!isSilent) console.warn(`Re-establishing chat messages for ${visitorId}...`);
      } else {
        console.error(`Failed to fetch messages for ${visitorId}:`, err);
        if (!isSilent) {
          setMessagesErrors(prev => ({ ...prev, [visitorId]: getFriendlyErrorMessage(err, "Unable to load chat history.") }));
        }
      }
    } finally {
      isFetchingMessagesRef.current[visitorId] = false;
      if (shouldShowSkeleton) {
        setLoadingMessagesIds(prev => {
          const next = new Set(prev);
          next.delete(visitorId);
          return next;
        });
      }
    }
  }, []);

  // Mark chat as read and clear unread & returned markers
  const handleMarkChatRead = useCallback((visitorId: string) => {
    clearChatNotifications(visitorId);
    setUnreadMessagesByChat(prev => {
      if (!prev[visitorId]) return prev;
      const next = { ...prev };
      delete next[visitorId];
      return next;
    });
    setFirstUnreadMessageByChat(prev => {
      if (!prev[visitorId]) return prev;
      const next = { ...prev };
      delete next[visitorId];
      return next;
    });
    setReconnectedTimestamps(prev => {
      if (!prev[visitorId]) return prev;
      const next = { ...prev };
      delete next[visitorId];
      return next;
    });
  }, [clearChatNotifications]);

  // Real-time WebSocket event subscription for instant updates
  useEffect(() => {
    // 1. Instant message arrival
    const unsubMsg = on("chat:message", (msg: any) => {
      if (!msg || !msg.chatId) return;
      const targetId = msg.chatId;
      const isPageVisible = typeof document === "undefined" || !document.hidden;
      const isOpenVisible =
        isPageVisible &&
        (activeChatIdRef.current === targetId || parallelChatIdsRef.current.includes(targetId));

      if (msg.id) {
        knownMessageIdsRef.current.add(msg.id);
      }

      setMessagesMap(prev => {
        const existing = prev[targetId] || [];
        if (existing.some(m => m.id === msg.id)) return prev;
        if (msg.senderType === "rep") {
          const optIdx = existing.findIndex(
            m => typeof m.id === "string" && m.id.startsWith("temp-") && m.content === msg.content
          );
          if (optIdx !== -1) {
            const next = [...existing];
            next[optIdx] = msg;
            return { ...prev, [targetId]: next };
          }
        }
        return {
          ...prev,
          [targetId]: [...existing, msg],
        };
      });

      // Optimistically bump lastMessage, lastInteractionAt & lastActive so the sidebar moves this chat to top instantly
      if (msg.senderType !== "system" || msg.content === "Visitor visited again") {
        const msgCreatedIso = msg.createdAt || new Date().toISOString();
        setVisitors(prev =>
          prev.map(v =>
            v.id === targetId
              ? {
                  ...v,
                  lastActive: msgCreatedIso,
                  lastInteractionAt: msgCreatedIso,
                  ...(msg.senderType !== "system"
                    ? {
                        lastMessage: {
                          id: msg.id || `ws-${Date.now()}`,
                          content: msg.content || "",
                          senderType: msg.senderType,
                          senderName: msg.senderName || "Visitor",
                          timestamp: msg.timestamp || new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
                          createdAt: msgCreatedIso,
                        },
                      }
                    : {}),
                }
              : v
          )
        );
      }

      if (isOpenVisible) {
        clearChatNotifications(targetId);
        if (msg.senderType === "author") {
          markVisibleChatEntertainedSilently(targetId);
        }
      } else if (msg.senderType === "author") {
        setUnreadMessagesByChat(prev => ({
          ...prev,
          [targetId]: (prev[targetId] || 0) + 1,
        }));
      }

      fetchVisitors();
    });

    // 2. Visitor telemetry update / new arrival
    const unsubVis = on("visitor:update", () => {
      fetchVisitors();
    });

    const unsubArrived = on("visitor:arrived", (payload: any) => {
      const vId = payload?.visitorId || payload?.visitor?.id;
      if (vId && payload?.isLanding) {
        const wasKnown = knownVisitorIdsRef.current.has(vId);
        const wasOffline = wasKnown && onlineStatusMapRef.current.get(vId) === false;
        if (wasOffline) {
          const nowTs = Date.now();
          const returnIso = new Date(nowTs).toISOString();
          returnedInteractionTimestampsRef.current[vId] = nowTs;
          setReconnectedTimestamps(prev => ({ ...prev, [vId]: nowTs }));
          setVisitors(prev =>
            prev.map(v =>
              v.id === vId
                ? { ...v, isOnline: true, isTabFocused: true, lastInteractionAt: returnIso }
                : v
            )
          );
          if (openedChatIdsRef.current.includes(vId)) {
            const vName = payload?.visitor ? getVisitorDisplayName(payload.visitor) : "Visitor";
            toast.info(`${vName} is back online on the website!`);
          }
        }
      }
      fetchVisitors();
    });

    // 3. Chat claimed / released
    const unsubClaim = on("chat:claimed", () => {
      fetchVisitors();
    });

    const unsubRelease = on("chat:released", () => {
      fetchVisitors();
    });

    // 4. Floor rep availability
    const unsubRep = on("rep:availability", () => {
      fetchFloorMetrics();
    });

    // 5. Real-time visitor tab focus / presence status
    const unsubPresence = on("visitor:presence", (payload: any) => {
      if (!payload || !payload.visitorId) return;
      if (payload.isOnline === false) {
        onlineStatusMapRef.current.set(payload.visitorId, false);
      }
      setVisitors(prev =>
        prev.map(v => {
          if (v.id === payload.visitorId) {
            return {
              ...v,
              isOnline: payload.isOnline !== undefined ? payload.isOnline : v.isOnline,
              isTabFocused: payload.isTabFocused !== undefined ? payload.isTabFocused : v.isTabFocused,
              tabStatus: payload.tabStatus || (payload.isOnline ? (payload.isTabFocused ? "active" : "away") : "offline"),
            };
          }
          return v;
        })
      );
      if (payload.isOnline) {
        fetchVisitors();
      }
    });

    return () => {
      unsubMsg();
      unsubVis();
      unsubArrived();
      unsubClaim();
      unsubRelease();
      unsubRep();
      unsubPresence();
    };
  }, [on, fetchVisitors, fetchFloorMetrics, clearChatNotifications, markVisibleChatEntertainedSilently]);

  // Initial fetch and 30-second safety background sync for visitors
  useEffect(() => {
    fetchVisitors();
    const interval = setInterval(() => {
      fetchVisitors();
    }, 30000);

    const handleReconnect = () => {
      if (typeof navigator !== "undefined" && navigator.onLine) {
        fetchVisitors();
        fetchFloorMetrics();
        openedChatIdsRef.current.forEach(id => {
          fetchMessagesForVisitor(id, true);
        });
      }
    };

    window.addEventListener("online", handleReconnect);
    document.addEventListener("visibilitychange", handleReconnect);

    return () => {
      clearInterval(interval);
      window.removeEventListener("online", handleReconnect);
      document.removeEventListener("visibilitychange", handleReconnect);
    };
  }, [fetchVisitors, fetchFloorMetrics, fetchMessagesForVisitor]);

  // Initial load and 30-second safety sync for opened chat messages
  const openedChatIdsRef = useRef(openedChatIds);
  openedChatIdsRef.current = openedChatIds;

  useEffect(() => {
    if (openedChatIds.length === 0) return;
    openedChatIds.forEach(id => fetchMessagesForVisitor(id, false));

    const msgInterval = setInterval(() => {
      openedChatIdsRef.current.forEach(id => {
        fetchMessagesForVisitor(id, true);
      });
    }, 30000);

    return () => clearInterval(msgInterval);
  }, [openedChatIds, fetchMessagesForVisitor]);

  // Active chats count for current user (only conversations recorded as a lead to current rep)
  const activeChatsForUser = visitors.filter(
    v => (v.leadId || v.leadRecord) && v.assignedRepId === currentUser?.id && v.status !== "closed"
  ).length;

  // Unminimized open chats
  const visibleOpenChatIds = openedChatIds.filter(id => !minimizedChatIds.includes(id));

  // Parallel chats according to auto-calculated capacity (3 if both sidebars collapsed, else 2)
  const parallelChatIds = visibleOpenChatIds.slice(0, parallelCapacity);
  parallelChatIdsRef.current = parallelChatIds;
  const parallelChatIdsKey = parallelChatIds.join(",");

  useEffect(() => {
    if (parallelChatIdsKey || totalNotificationCount === 0) {
      setNewChatsForCollapsedCount(0);
    }
  }, [parallelChatIdsKey, totalNotificationCount]);

  // Sync visible open chats into RadarNotificationContext so open chats never show unread/red alarms
  // while the user is actively viewing them in the foreground tab.
  useEffect(() => {
    const syncVisibleChats = () => {
      const currentParallel = parallelChatIdsKey ? parallelChatIdsKey.split(",") : [];
      if (typeof document !== "undefined" && document.hidden) {
        setActiveVisibleChatIds([]);
        return;
      }
      setActiveVisibleChatIds(currentParallel);
      currentParallel.forEach(id => {
        setUnreadMessagesByChat(prev => {
          if (!prev[id]) return prev;
          const next = { ...prev };
          delete next[id];
          return next;
        });
      });
    };

    syncVisibleChats();
    document.addEventListener("visibilitychange", syncVisibleChats);
    return () => {
      document.removeEventListener("visibilitychange", syncVisibleChats);
      setActiveVisibleChatIds([]);
    };
  }, [parallelChatIdsKey, setActiveVisibleChatIds]);

  // Open or focus an author conversation (brings to front of parallel slots)
  const handleSelectVisitor = (visitor: LiveVisitor) => {
    clearChatNotifications(visitor.id);
    handleMarkChatRead(visitor.id);

    // Immediately seed messages into state if available on visitor object for 0ms instant display
    if (visitor.messages && visitor.messages.length > 0) {
      setMessagesMap(prev => {
        if (!prev[visitor.id] || prev[visitor.id].length === 0) {
          return { ...prev, [visitor.id]: visitor.messages! };
        }
        return prev;
      });
      visitor.messages.forEach(m => knownMessageIdsRef.current.add(m.id));
    }

    setOpenedChatIds(prev => [visitor.id, ...prev.filter(id => id !== visitor.id)]);
    setMinimizedChatIds(prev => prev.filter(id => id !== visitor.id));
    setActiveChatId(visitor.id);

    const hasMessages = Boolean(visitor.messages?.length || messagesMapRef.current[visitor.id]?.length);
    fetchMessagesForVisitor(visitor.id, hasMessages);

    // Notify backend that this visitor is opened/entertained so notification clears across EVERY account
    fetch(`/api/radar/visitors/${visitor.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "entertain" }),
    }).catch(err => {
      console.warn("Failed to mark visitor entertained:", err);
    });
  };

  // Minimize a chat window
  const handleMinimizeChat = (visitorId: string) => {
    if (!minimizedChatIds.includes(visitorId)) {
      setMinimizedChatIds(prev => [...prev, visitorId]);
    }
    if (activeChatId === visitorId) {
      const remaining = visibleOpenChatIds.filter(id => id !== visitorId);
      setActiveChatId(remaining.length > 0 ? remaining[0] : null);
    }
  };

  // Restore a minimized chat from dock (brings to front of parallel slots)
  const handleRestoreChat = (visitorId: string) => {
    handleMarkChatRead(visitorId);
    setMinimizedChatIds(prev => prev.filter(id => id !== visitorId));
    setOpenedChatIds(prev => [visitorId, ...prev.filter(id => id !== visitorId)]);
    setActiveChatId(visitorId);
    fetchMessagesForVisitor(visitorId);
    markVisibleChatEntertainedSilently(visitorId);
  };

  // Close a chat tab
  const handleCloseChat = (visitorId: string) => {
    setOpenedChatIds(prev => prev.filter(id => id !== visitorId));
    setMinimizedChatIds(prev => prev.filter(id => id !== visitorId));
    if (activeChatId === visitorId) {
      const remaining = openedChatIds.filter(id => id !== visitorId && !minimizedChatIds.includes(id));
      setActiveChatId(remaining.length > 0 ? remaining[0] : null);
    }

    // Broadcast departure if rep was participating or assigned
    fetch(`/api/radar/visitors/${visitorId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "close_chat" }),
    })
      .then(r => r.json())
      .then(data => {
        if (data.leftAnnounced) {
          fetchMessagesForVisitor(visitorId, true);
        }
      })
      .catch(err => {
        console.warn("Failed to notify rep left chat:", err);
      });
  };

  // Auto-open chat if ?visitorId= query parameter is in URL (when navigated from other tabs)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const checkQueryVisitor = () => {
      try {
        const params = new URLSearchParams(window.location.search);
        const vId = params.get("visitorId");
        if (vId) {
          handleMarkChatRead(vId);
          setOpenedChatIds(prev => (prev.includes(vId) ? prev : [vId, ...prev]));
          setMinimizedChatIds(prev => prev.filter(id => id !== vId));
          setActiveChatId(vId);
          fetchMessagesForVisitor(vId);
          markVisibleChatEntertainedSilently(vId);
        }
      } catch {
        // ignore
      }
    };

    checkQueryVisitor();
    window.addEventListener("popstate", checkQueryVisitor);
    return () => window.removeEventListener("popstate", checkQueryVisitor);
  }, [fetchMessagesForVisitor, handleMarkChatRead, markVisibleChatEntertainedSilently]);

  // Claim an author into rep's active queue
  const handleClaimVisitor = async (visitorId: string) => {
    try {
      const res = await fetch(`/api/radar/visitors/${visitorId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "claim" }),
      });
      const data = await safeParseResponseJson(res);
      if (res.ok && data?.success) {
        await fetchVisitors();
        await fetchMessagesForVisitor(visitorId);

        // Immediately sync claimed lead to rep's client leadStorage so it appears in Follow-ups / Pipeline
        if (data.assignedLead) {
          const l = data.assignedLead;
          const newNeg: NegotiationLead = {
            id: l.id,
            visitorId,
            authorName: l.authorName,
            phoneNumber: l.phoneNumber,
            emailAddress: l.emailAddress || "",
            locationCity: l.locationCity || "",
            locationStateOrCountry: l.locationState ? `${l.locationState}, USA` : "",
            timeZone: l.timeZone || "EDT (Eastern Time)",
            brandName: l.brandName,
            closerPersona: l.closerPersona,
            closerId: currentUser?.id,
            genre: l.genre || "General Fiction",
            wordCount: l.wordCount || 0,
            dealValue: l.dealValue || 0,
            depositRequirement: l.depositRequirement || 0,
            pipelineStage: l.pipelineStage as any,
            chatHistory: l.chatHistory,
            nextStep: {
              id: `flw-init-${Date.now()}`,
              authorName: l.authorName,
              brandName: l.brandName,
              closerPersona: l.closerPersona,
              channel: "Phone Call",
              scheduledAt: "Today",
              plannedAction: "Pre-Chat Lead claimed by closer from floor queue",
              status: "scheduled",
              createdAt: new Date().toISOString(),
            },
            stepsHistory: [
              {
                id: `flw-claimed-${Date.now()}`,
                authorName: l.authorName,
                brandName: l.brandName,
                closerPersona: l.closerPersona,
                channel: "Phone Call",
                scheduledAt: "Today",
                plannedAction: "Pre-chat lead claimed from queue into rep leads",
                status: "completed",
                outcomeType: "Attended Call / Completed",
                notes: "Claimed from pre-chat floor leads queue into rep portfolio.",
                loggedAt: "Just now",
                createdAt: new Date().toISOString(),
              },
            ],
            updatedAt: "Just now",
          };
          const existingStored = getStoredNegotiationLeads();
          saveStoredNegotiationLeads([newNeg, ...existingStored.filter(item => item.id !== newNeg.id)]);
        }
      }
    } catch (err) {
      console.error("Claim visitor failed:", err);
    }

    setOpenedChatIds(prev => [visitorId, ...prev.filter(id => id !== visitorId)]);
    setMinimizedChatIds(prev => prev.filter(id => id !== visitorId));
    setActiveChatId(visitorId);
  };

  // Send message (optimistic UI render at 0ms + background persistence & WS broadcast)
  const handleSendMessage = async (targetVisitorId: string, content: string) => {
    const trimmed = content.trim();
    if (!trimmed) return;

    const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const targetVisitor = visitors.find(v => v.id === targetVisitorId);
    const matchedPersona = targetVisitor?.brandId
      ? currentUser?.brandPersonas?.find(p => p.brandId === targetVisitor.brandId)
      : undefined;
    const optimisticSenderName =
      matchedPersona?.pseudonymName ||
      currentUser?.westernPersonaName ||
      currentUser?.realFullName ||
      "Rep";
    const optimisticMessage = {
      id: tempId,
      chatId: targetVisitorId,
      senderType: "rep" as const,
      senderName: optimisticSenderName,
      content: trimmed,
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    };

    setMessagesMap(prev => ({
      ...prev,
      [targetVisitorId]: [...(prev[targetVisitorId] || []), optimisticMessage],
    }));

    const sentIso = new Date().toISOString();
    setVisitors(prev =>
      prev.map(v =>
        v.id === targetVisitorId
          ? {
              ...v,
              lastActive: sentIso,
              lastInteractionAt: sentIso,
              entertainedAt: sentIso,
              lastMessage: {
                id: tempId,
                content: trimmed,
                senderType: "rep",
                senderName: optimisticSenderName,
                timestamp: optimisticMessage.timestamp,
                createdAt: sentIso,
              },
            }
          : v
      )
    );
    clearChatNotifications(targetVisitorId);

    try {
      const res = await fetch(`/api/radar/visitors/${targetVisitorId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content: trimmed,
          senderType: "rep",
        }),
      });
      const data = await safeParseResponseJson(res);
      if (res.ok && data?.success && data?.message) {
        setMessagesMap(prev => {
          let list = prev[targetVisitorId] || [];
          if (data.joinMessage && !list.some(m => m.id === data.joinMessage.id)) {
            const tempIdx = list.findIndex(m => m.id === tempId);
            if (tempIdx >= 0) {
              list = [...list.slice(0, tempIdx), data.joinMessage, ...list.slice(tempIdx)];
            } else {
              list = [...list, data.joinMessage];
            }
          }
          const alreadyHasReal = list.some(m => m.id === data.message.id);
          if (alreadyHasReal) {
            return {
              ...prev,
              [targetVisitorId]: list.filter(m => m.id !== tempId),
            };
          }
          const hasTemp = list.some(m => m.id === tempId);
          return {
            ...prev,
            [targetVisitorId]: hasTemp
              ? list.map(m => (m.id === tempId ? data.message : m))
              : [...list, data.message],
          };
        });
      } else {
        setMessagesMap(prev => ({
          ...prev,
          [targetVisitorId]: (prev[targetVisitorId] || []).filter(m => m.id !== tempId),
        }));
        toast.error(await extractApiErrorMessage(res, "Failed to send message.", data));
        await fetchVisitors();
      }
    } catch (err) {
      console.error("Send message failed:", err);
      setMessagesMap(prev => ({
        ...prev,
        [targetVisitorId]: (prev[targetVisitorId] || []).filter(m => m.id !== tempId),
      }));
      toast.error(getFriendlyErrorMessage(err, "Failed to send message."));
    }
  };

  // Release claimed visitor back to public floor queue
  const handleReleaseChat = async (visitorId: string) => {
    try {
      const res = await fetch(`/api/radar/visitors/${visitorId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "release" }),
      });
      const data = await safeParseResponseJson(res);
      if (res.ok && data?.success) {
        toast.success("Visitor released back to public floor");
        try {
          const stored = getStoredNegotiationLeads();
          const updated = stored.filter(l => l.visitorId !== visitorId);
          saveStoredNegotiationLeads(updated);
        } catch {}

        handleCloseChat(visitorId);
        await fetchVisitors();
      } else {
        toast.error(await extractApiErrorMessage(res, "Failed to release visitor.", data));
      }
    } catch (err) {
      console.error("Release chat failed:", err);
      toast.error(getFriendlyErrorMessage(err, "Failed to release visitor."));
    }
  };

  // Join active conversation as co-agent
  const handleJoinChat = async (visitorId: string) => {
    try {
      const res = await fetch(`/api/radar/visitors/${visitorId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "join" }),
      });
      const data = await safeParseResponseJson(res);
      if (res.ok && data?.success) {
        toast.success("Joined conversation as co-agent");
        await fetchVisitors();
        await fetchMessagesForVisitor(visitorId);
      } else {
        toast.error(await extractApiErrorMessage(res, "Failed to join conversation.", data));
      }
    } catch (err) {
      console.error("Join chat failed:", err);
      toast.error(getFriendlyErrorMessage(err, "Failed to join conversation."));
    }
  };

  // Leave active co-agent conversation
  const handleLeaveChat = async (visitorId: string) => {
    try {
      const res = await fetch(`/api/radar/visitors/${visitorId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "leave" }),
      });
      const data = await safeParseResponseJson(res);
      if (res.ok && data?.success) {
        toast.success("Left co-agent conversation");
        await fetchVisitors();
        await fetchMessagesForVisitor(visitorId);
      } else {
        toast.error(await extractApiErrorMessage(res, "Failed to leave conversation.", data));
      }
    } catch (err) {
      console.error("Leave chat failed:", err);
      toast.error(getFriendlyErrorMessage(err, "Failed to leave conversation."));
    }
  };

  // Broadcast sales rep typing state (debounced at component level)
  const handleRepTyping = async (visitorId: string, isTyping: boolean) => {
    try {
      await fetch(`/api/radar/visitors/${visitorId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "typing", isTyping }),
      });
    } catch {
      // Non-blocking fire-and-forget for typing indicators
    }
  };

  // Transfer chat to ANY team member
  const handleTransferChat = async (visitorId: string, targetMember: StaffUser, note: string) => {
    try {
      const res = await fetch(`/api/radar/visitors/${visitorId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "transfer",
          targetUserId: targetMember.id,
          note,
        }),
      });
      const data = await safeParseResponseJson(res);
      if (res.ok && data?.success) {
        await fetchVisitors();
        await fetchMessagesForVisitor(visitorId);
      } else {
        toast.error(await extractApiErrorMessage(res, "Failed to transfer conversation.", data));
      }
    } catch (err) {
      console.error("Transfer chat failed:", err);
      toast.error(getFriendlyErrorMessage(err, "Failed to transfer conversation."));
    }
  };

  // Send attachment (niche work sample or custom upload — supports pure attachment without companion text)
  const handleSendAttachment = async (
    targetVisitorId: string,
    attachment: ChatFileAttachment,
    companionText?: string
  ) => {
    try {
      const res = await fetch(`/api/radar/visitors/${targetVisitorId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content: typeof companionText === "string" ? companionText.trim() : "",
          fileAttachment: attachment,
        }),
      });
      const data = await safeParseResponseJson(res);
      if (res.ok && data?.success && data?.message) {
        setMessagesMap(prev => {
          let existing = prev[targetVisitorId] || [];
          if (data.joinMessage && !existing.some(m => m.id === data.joinMessage.id)) {
            existing = [...existing, data.joinMessage];
          }
          if (existing.some(m => m.id === data.message.id)) {
            return existing === (prev[targetVisitorId] || []) ? prev : { ...prev, [targetVisitorId]: existing };
          }
          return {
            ...prev,
            [targetVisitorId]: [...existing, data.message],
          };
        });
      } else {
        toast.error(await extractApiErrorMessage(res, "Failed to send attachment.", data));
      }
    } catch (err) {
      console.error("Send attachment failed:", err);
      toast.error(getFriendlyErrorMessage(err, "Failed to send attachment."));
    }
  };

  // Schedule follow-up
  const handleSaveFollowup = async (visitorId: string, followup: FollowupReminder) => {
    try {
      const res = await fetch(`/api/radar/visitors/${visitorId}/followup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(followup),
      });
      const data = await safeParseResponseJson(res);
      if (res.ok && data?.success) {
        setVisitors(prev =>
          prev.map(v => {
            if (v.id === visitorId) {
              return {
                ...v,
                followupReminder: followup,
              };
            }
            return v;
          })
        );
      } else {
        toast.error(await extractApiErrorMessage(res, "Failed to schedule follow-up.", data));
        return;
      }
    } catch (err) {
      console.error("Failed to persist followup:", err);
      toast.error(getFriendlyErrorMessage(err, "Failed to schedule follow-up."));
      return;
    }

    handleSendMessage(
      visitorId,
      `📅 Follow-up scheduled for ${followup.scheduledAt} (${followup.actionType}) by ${followup.setByPersona}${
        followup.notes ? ` — Note: "${followup.notes}"` : ""
      }.`
    );
  };

  // Request removal of visitor session (Owner only) -> opens in-app ConfirmModal
  const handleDeleteVisitor = (visitorId: string) => {
    if (currentUser?.role !== "owner") {
      toast.error("Only the Agency Owner can delete visitor sessions.");
      return;
    }
    const v = visitors.find(item => item.id === visitorId);
    if (v) {
      setVisitorToDelete(v);
    }
  };

  // Confirmed execution of visitor deletion (Owner only)
  const executeDeleteVisitor = async () => {
    if (!visitorToDelete) return;
    if (currentUser?.role !== "owner") {
      toast.error("Only the Agency Owner can delete visitor sessions.");
      setVisitorToDelete(null);
      return;
    }
    const vId = visitorToDelete.id;
    const vName = getVisitorDisplayName(visitorToDelete);
    setDeletingVisitorId(vId);
    try {
      const res = await fetch(`/api/radar/visitors/${vId}`, { method: "DELETE" });
      const data = await safeParseResponseJson(res);
      if (res.ok && data?.success) {
        toast.success(`Visitor session for ${vName} permanently removed`);
        setVisitors(prev => prev.filter(v => v.id !== vId));
        setOpenedChatIds(prev => prev.filter(id => id !== vId));
        if (activeChatId === vId) setActiveChatId(null);
      } else {
        toast.error(await extractApiErrorMessage(res, "Failed to remove visitor.", data));
      }
    } catch (err) {
      toast.error(getFriendlyErrorMessage(err, "Failed to remove visitor."));
    } finally {
      setDeletingVisitorId(null);
      setVisitorToDelete(null);
    }
  };

  // Save or Update Lead Record (From sidebar "+ Add Lead" or direct intake)
  const handleSaveLead = async (
    lead: LeadRecord,
    targetVisitorId?: string,
    routing: "myself" | "general_pool" = "myself"
  ): Promise<boolean> => {
    try {
      // 1. Persist lead in PostgreSQL database
      const res = await fetch(`/api/leads`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...lead,
          visitorId: targetVisitorId || lead.visitorId,
          routingDestination: routing,
        }),
      });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success || !data?.lead) {
        toast.error(await extractApiErrorMessage(res, "Failed to save lead.", data));
        return false;
      }
      const createdLead = data.lead;

      // 2. Map canonical DB Lead row into NegotiationLead for instant sync across Follow-ups, Pool & Analytics
      const newNeg: NegotiationLead = mapDbLeadToNegotiationLead(createdLead);

      const existingStored = getStoredNegotiationLeads();
      saveStoredNegotiationLeads([newNeg, ...existingStored.filter(l => l.id !== newNeg.id)]);

      // 3. Synchronize visitors state immediately and refresh canonical payload from API
      const canonicalLeadRecord = newNeg.leadRecord || { ...lead, id: createdLead.id };
      setVisitors(prev =>
        prev.map(v => {
          const isMatch =
            (targetVisitorId && v.id === targetVisitorId) ||
            (lead.visitorId && v.id === lead.visitorId) ||
            (lead.emailAddress && v.email?.toLowerCase() === lead.emailAddress.toLowerCase()) ||
            (lead.phoneNumber && v.phone === lead.phoneNumber);
          if (isMatch) {
            return {
              ...v,
              authorName: createdLead.authorName || lead.fullName,
              leadId: createdLead.id,
              leadRecord: canonicalLeadRecord,
              assignedRepId: createdLead.closerId || v.assignedRepId,
              assignedRepName: createdLead.closerPersona || v.assignedRepName,
            };
          }
          return v;
        })
      );

      await fetchVisitors();

      if (targetVisitorId) {
        await fetchMessagesForVisitor(targetVisitorId);
      }
      return true;
    } catch (err) {
      console.error("Save lead failed:", err);
      toast.error(getFriendlyErrorMessage(err, "Failed to save lead."));
      return false;
    }
  };

  // Fetch canned scripts from PostgreSQL
  const fetchScripts = useCallback(async () => {
    try {
      const res = await fetch("/api/scripts");
      if (!res.ok) return;
      const data = await safeParseResponseJson(res);
      if (data?.success && Array.isArray(data.scripts)) {
        setScripts(data.scripts);
      }
    } catch (err) {
      console.error("Failed to fetch scripts:", err);
    }
  }, []);

  useEffect(() => {
    fetchScripts();
  }, [fetchScripts]);

  // Scripts management
  const handleAddScript = async (newScript: Omit<CannedScript, "id">) => {
    try {
      const res = await fetch("/api/scripts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(newScript),
      });
      const data = await safeParseResponseJson(res);
      if (res.ok && data?.success && data?.script) {
        setScripts(prev => [...prev, data.script]);
        toast.success("Script saved");
      } else {
        toast.error(await extractApiErrorMessage(res, "Failed to create script.", data));
      }
    } catch (err) {
      console.error("Add script failed:", err);
      toast.error(getFriendlyErrorMessage(err, "Failed to create script."));
    }
  };

  const handleUpdateScript = async (updated: CannedScript) => {
    try {
      const res = await fetch("/api/scripts", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(updated),
      });
      const data = await safeParseResponseJson(res);
      if (res.ok && data?.success && data?.script) {
        setScripts(prev => prev.map(s => (s.id === updated.id ? data.script : s)));
        toast.success("Script updated");
      } else {
        toast.error(await extractApiErrorMessage(res, "Failed to update script.", data));
      }
    } catch (err) {
      console.error("Update script failed:", err);
      toast.error(getFriendlyErrorMessage(err, "Failed to update script."));
    }
  };

  const handleDeleteScript = async (id: string) => {
    try {
      const res = await fetch(`/api/scripts?id=${id}`, {
        method: "DELETE",
      });
      const data = await safeParseResponseJson(res);
      if (res.ok && data?.success) {
        setScripts(prev => prev.filter(s => s.id !== id));
        toast.success("Script deleted");
      } else {
        toast.error(await extractApiErrorMessage(res, "Failed to delete script.", data));
      }
    } catch (err) {
      console.error("Delete script failed:", err);
      toast.error(getFriendlyErrorMessage(err, "Failed to delete script."));
    }
  };

  // Resolve / End Chat
  const handleResolveChat = async (visitorId: string, disposition?: string, notes?: string) => {
    try {
      const res = await fetch(`/api/radar/visitors/${visitorId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "close", disposition, notes }),
      });
      const data = await safeParseResponseJson(res);
      if (res.ok && data?.success) {
        handleCloseChat(visitorId);
        await fetchVisitors();
      } else {
        toast.error(await extractApiErrorMessage(res, "Failed to resolve chat.", data));
      }
    } catch (err) {
      console.error("Failed to resolve chat:", err);
      toast.error(getFriendlyErrorMessage(err, "Failed to resolve chat."));
    }
  };

  // Persist dossier books & closer notes to PostgreSQL
  const handleUpdateVisitorBooks = async (visitorId: string, books: BookProject[]) => {
    setVisitors(prev => prev.map(v => (v.id === visitorId ? { ...v, books } : v)));
    try {
      const res = await fetch(`/api/radar/visitors/${visitorId}/dossier`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ books }),
      });
      if (!res.ok) {
        toast.error(await extractApiErrorMessage(res, "Failed to save book details."));
      }
    } catch (err) {
      console.error("Failed to persist dossier books:", err);
      toast.error(getFriendlyErrorMessage(err, "Failed to save book details."));
    }
  };

  const handleSaveCloserNotes = async (visitorId: string, closerNotes: string) => {
    setVisitors(prev => prev.map(v => (v.id === visitorId ? { ...v, closerNotes } : v)));
    try {
      const res = await fetch(`/api/radar/visitors/${visitorId}/dossier`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ closerNotes }),
      });
      if (!res.ok) {
        toast.error(await extractApiErrorMessage(res, "Failed to save closer notes."));
      }
    } catch (err) {
      console.error("Failed to persist closer notes:", err);
      toast.error(getFriendlyErrorMessage(err, "Failed to save closer notes."));
    }
  };

  const focusAndMarkChatRead = (v: LiveVisitor) => {
    setActiveChatId(v.id);
    if (unreadMessagesByChat[v.id] || contextUnreadMessages[v.id] || !v.entertainedAt) {
      handleMarkChatRead(v.id);
      if (!v.entertainedAt) {
        fetch(`/api/radar/visitors/${v.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "entertain" }),
        }).catch(() => {});
      }
    }
  };

  // Active chat visitor objects for parallel docking
  const parallelVisitors = parallelChatIds
    .map(id => visitors.find(v => v.id === id))
    .filter((v): v is LiveVisitor => Boolean(v));

  // Determine active conversation title
  const activeChatVisitor = visitors.find(v => v.id === activeChatId);

  // Merge local + global unread counts while always suppressing unread alerts for currently visible open chats
  const effectiveUnreadMessagesByChat = useMemo(() => {
    const merged: Record<string, number> = {
      ...unreadMessagesByChat,
      ...contextUnreadMessages,
    };
    parallelChatIds.forEach(id => {
      delete merged[id];
    });
    return merged;
  }, [unreadMessagesByChat, contextUnreadMessages, parallelChatIds]);

  return (
    <div className="flex flex-col h-full w-full overflow-hidden bg-slate-100">
      {/* If Marketer role: Show Lead Attribution Dashboard View */}
      {isMarketer ? (
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 max-w-7xl mx-auto w-full">
          <MarketerAttributionView />
        </div>
      ) : (
        /* Floor Staff & Closer Cockpit View */
        <div className="flex-1 flex overflow-hidden">
          {/* Left: Collapsible Chats & Visitors List */}
          <VisitorRadarList
            visitors={visitors}
            selectedVisitorId={activeChatId}
            openChatIds={parallelChatIds}
            onSelectVisitor={handleSelectVisitor}
            currentUser={currentUser}
            onClaimVisitor={handleClaimVisitor}
            activeChatCount={activeChatsForUser}
            isCollapsed={isChatsSidebarCollapsed}
            onToggleCollapsed={setIsChatsSidebarCollapsed}
            newChatNotificationCount={totalNotificationCount}
            onClearNewChatNotification={() => {
              clearVisitorsNotifications();
              clearMyChatsNotifications();
              setNewChatsForCollapsedCount(0);
            }}
            unreadMessagesByChat={effectiveUnreadMessagesByChat}
            reconnectedTimestamps={{ ...reconnectedTimestamps, ...contextReconnectedTimestamps }}
            myChatsNotificationCount={myChatsNotificationCount}
            visitorsNotificationCount={visitorsNotificationCount}
            totalNotificationCount={totalNotificationCount}
            notifiedVisitorIds={notifiedVisitorIds}
            onDeleteVisitor={currentUser?.role === "owner" ? handleDeleteVisitor : undefined}
            deletingVisitorId={deletingVisitorId}
            isLoading={isLoadingVisitors}
            error={visitorsError}
            onRetry={fetchVisitors}
          />

          {/* Right Main Arena: Multi-Chat Floor Container */}
          <div className="flex-1 flex flex-col min-w-0 bg-slate-100/70 border-l border-slate-200 overflow-hidden relative">
            {/* Live Floor Concurrency & FRT Monitor Strip */}
            <FloorConcurrencyStrip
              reps={floorReps}
              settings={floorSettings}
              currentUserId={currentUser?.id}
              currentUserRole={currentUser?.role}
              onAvailabilityChange={handleFloorAvailabilityChange}
              isLoading={isLoadingFloor}
            />

            {/* Arena Content Body */}
            <div className="flex-1 flex overflow-hidden relative p-2.5 sm:p-3">
              {isLoadingVisitors && (openedChatIds.length > 0 || activeChatId) ? (
                /* Immediate loading skeleton when chat(s) were opened in active session */
                <div className="flex-1 flex items-center justify-center h-full w-full overflow-hidden">
                  <ArenaSkeleton />
                </div>
              ) : parallelVisitors.length > 0 ? (
                parallelVisitors.length === 1 ? (
                  /* Single Chat View: Clean, comfortable max-width, never expanding to full screen width */
                  <div className="flex-1 flex items-center justify-center h-full w-full overflow-hidden">
                    {(() => {
                      const v = parallelVisitors[0];
                      const isFocused = v.id === activeChatId;
                      const vBrandColor = resolveBrandColor(v, brands);
                      return (
                        <div
                          onClick={() => focusAndMarkChatRead(v)}
                          className="w-full max-w-xl h-full flex flex-col min-w-0 bg-white rounded-2xl border transition overflow-hidden shadow-xs"
                          style={{
                            borderColor: isFocused ? hexToRgba(vBrandColor, 0.6) : "#e2e8f0",
                            boxShadow: isFocused
                              ? `0 0 0 2px ${hexToRgba(vBrandColor, 0.2)}, 0 4px 6px -1px rgba(0,0,0,0.06)`
                              : undefined,
                          }}
                        >
                          <ErrorBoundary fallbackTitle="Chat Arena View">
                          <SalesChatArena
                            visitor={v}
                            messages={messagesMap[v.id] || []}
                            currentUser={currentUser}
                            scripts={scripts}
                            floorSettings={floorSettings}
                            onSendMessage={content =>
                              handleSendMessage(v.id, content)
                            }
                            onClaimVisitor={() => handleClaimVisitor(v.id)}
                            onReleaseChat={handleReleaseChat}
                            onJoinChat={handleJoinChat}
                            onLeaveChat={handleLeaveChat}
                            onRepTyping={handleRepTyping}
                            onTransferChat={(vId, targetMember, note) =>
                              handleTransferChat(vId, targetMember, note)
                            }
                            onSendAttachment={(attachment, companionText) =>
                              handleSendAttachment(v.id, attachment, companionText)
                            }
                            onSaveFollowup={handleSaveFollowup}
                            onOpenScriptsLibrary={() => setIsScriptsModalOpen(true)}
                            onSaveLead={(lead, vId, routing) =>
                              handleSaveLead(lead, vId, routing)
                            }
                            onMinimize={() => handleMinimizeChat(v.id)}
                            onCloseChat={() => handleCloseChat(v.id)}
                            onResolveChat={handleResolveChat}
                            onDeleteVisitor={currentUser?.role === "owner" ? handleDeleteVisitor : undefined}
                            isCompactMode={false}
                            firstUnreadMessageId={firstUnreadMessageByChat[v.id]}
                            unreadCount={effectiveUnreadMessagesByChat[v.id] || 0}
                            returnedAt={contextReconnectedTimestamps[v.id] || reconnectedTimestamps[v.id]}
                            onMarkChatRead={handleMarkChatRead}
                            isLoadingMessages={loadingMessagesIds.has(v.id)}
                            messagesError={messagesErrors[v.id]}
                            onRetryMessages={() => fetchMessagesForVisitor(v.id)}
                          />
                        </ErrorBoundary>
                        </div>
                      );
                    })()}
                  </div>
                ) : (
                  /* Multi-Chat Grid: Distinct rounded cards with clean distance and breathing room between columns */
                  <div
                    className={`flex-1 grid h-full w-full gap-2.5 sm:gap-3 overflow-hidden ${
                      parallelVisitors.length === 2
                        ? "grid-cols-1 md:grid-cols-2"
                        : "grid-cols-1 md:grid-cols-2 lg:grid-cols-3"
                    }`}
                  >
                    {parallelVisitors.map(v => {
                      const isCompact = true;
                      const isFocused = v.id === activeChatId;
                      const vBrandColor = resolveBrandColor(v, brands);

                      return (
                        <div
                          key={v.id}
                          onClick={() => focusAndMarkChatRead(v)}
                          className="h-full flex flex-col min-w-0 bg-white rounded-2xl border transition overflow-hidden"
                          style={{
                            borderColor: isFocused ? hexToRgba(vBrandColor, 0.6) : "#e2e8f0",
                            boxShadow: isFocused
                              ? `0 0 0 2px ${hexToRgba(vBrandColor, 0.2)}, 0 4px 6px -1px rgba(0,0,0,0.06)`
                              : "0 1px 2px 0 rgba(0,0,0,0.05)",
                          }}
                        >
                          <ErrorBoundary fallbackTitle="Chat Arena View">
                          <SalesChatArena
                            visitor={v}
                            messages={messagesMap[v.id] || []}
                            currentUser={currentUser}
                            scripts={scripts}
                            floorSettings={floorSettings}
                            onSendMessage={content =>
                              handleSendMessage(v.id, content)
                            }
                            onClaimVisitor={() => handleClaimVisitor(v.id)}
                            onReleaseChat={handleReleaseChat}
                            onJoinChat={handleJoinChat}
                            onLeaveChat={handleLeaveChat}
                            onRepTyping={handleRepTyping}
                            onTransferChat={(vId, targetMember, note) =>
                              handleTransferChat(vId, targetMember, note)
                            }
                            onSendAttachment={(attachment, companionText) =>
                              handleSendAttachment(v.id, attachment, companionText)
                            }
                            onSaveFollowup={handleSaveFollowup}
                            onOpenScriptsLibrary={() => setIsScriptsModalOpen(true)}
                            onSaveLead={(lead, vId, routing) =>
                              handleSaveLead(lead, vId, routing)
                            }
                            onMinimize={() => handleMinimizeChat(v.id)}
                            onCloseChat={() => handleCloseChat(v.id)}
                            onResolveChat={handleResolveChat}
                            onDeleteVisitor={currentUser?.role === "owner" ? handleDeleteVisitor : undefined}
                            isCompactMode={isCompact}
                            firstUnreadMessageId={firstUnreadMessageByChat[v.id]}
                            unreadCount={effectiveUnreadMessagesByChat[v.id] || 0}
                            returnedAt={contextReconnectedTimestamps[v.id] || reconnectedTimestamps[v.id]}
                            onMarkChatRead={handleMarkChatRead}
                            isLoadingMessages={loadingMessagesIds.has(v.id)}
                            messagesError={messagesErrors[v.id]}
                            onRetryMessages={() => fetchMessagesForVisitor(v.id)}
                          />
                        </ErrorBoundary>
                        </div>
                      );
                    })}
                  </div>
                )
              ) : (
                /* Empty Arena State: By default NO chat appears */
                <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-slate-50/40">
                  <div className="max-w-md w-full bg-white rounded-3xl border border-slate-200/80 shadow-xs p-8 animate-in fade-in zoom-in-95">
                    <div className="w-14 h-14 rounded-2xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 mx-auto mb-4 shadow-2xs">
                      <MessageSquare className="w-7 h-7" />
                    </div>

                    <h3 className="text-base font-extrabold text-slate-900 mb-1.5">
                      No Active Conversations Opened
                    </h3>
                    <p className="text-xs text-slate-500 mb-6 leading-relaxed">
                      Select an incoming visitor conversation or live browsing visitor from the radar queue on the left to start live negotiations.
                    </p>

                    <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 text-left space-y-2 mb-6">
                      <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
                        <Zap className="w-3.5 h-3.5 text-amber-500" />
                        <span>High-Efficiency Closer Features:</span>
                      </div>
                      <ul className="text-[11px] text-slate-500 space-y-1.5 list-disc list-inside">
                        <li>Parallel split-view (up to 3 simultaneous chat windows)</li>
                        <li>Slash commands (<code className="text-indigo-600 font-mono font-bold">/</code>) for canned pitch scripts</li>
                        <li>Automated brand-aware pseudonym resolution</li>
                        <li>1-Click brand NDA, contracts &amp; payment links</li>
                      </ul>
                    </div>

                    {visitors.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const firstActive = visitors.find(v => v.status === "active_chat") || visitors[0];
                          if (firstActive) handleSelectVisitor(firstActive);
                        }}
                        className="w-full py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs shadow-xs transition flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <span>Open Next Available Conversation</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Bottom Multi-Chat Dock Bar */}
            {openedChatIds.length > 0 && (
              <div className="h-10 px-3 bg-white/95 backdrop-blur-md border-t border-slate-200 flex items-center justify-start shrink-0 text-xs shadow-xs z-20">
                <div className="flex items-center gap-1.5 overflow-x-auto min-w-0">
                  {openedChatIds.map(chatId => {
                    const visitor = visitors.find(v => v.id === chatId);
                    if (!visitor) return null;

                    const isMinimized = minimizedChatIds.includes(chatId);
                    const isVisibleInParallel = parallelChatIds.includes(chatId);
                    const isFocused = activeChatId === chatId;
                    const unreadCount = isVisibleInParallel ? 0 : effectiveUnreadMessagesByChat[chatId] || 0;
                    const isUnread = unreadCount > 0;
                    const chatMsgs = messagesMap[chatId] || [];
                    const isInternalSystemMsg = (m?: { senderType?: string; content?: string } | null) =>
                      !m ||
                      m.senderType === "system" ||
                      /^\[(Floor Coverage Required|Auto-Reroute|Lead Created|Auto-Transcript Dispatched|Staff Joined|Staff Left|Chat Released|Chat Transferred|Chat Resolved)\]/i.test(
                        m.content || ""
                      );
                    const nonSystemMsgs = chatMsgs.filter(m => !isInternalSystemMsg(m));
                    const latestMsg =
                      nonSystemMsgs.length > 0
                        ? nonSystemMsgs[nonSystemMsgs.length - 1]
                        : !isInternalSystemMsg(visitor.lastMessage)
                        ? visitor.lastMessage
                        : null;
                    const vBrandColor = resolveBrandColor(visitor, brands);

                    return (
                      <div
                        key={chatId}
                        onClick={() => {
                          if (isMinimized) {
                            handleRestoreChat(chatId);
                          } else {
                            setActiveChatId(chatId);
                          }
                          handleMarkChatRead(chatId);
                        }}
                        className={`group px-2.5 py-1 rounded-lg text-xs font-semibold transition cursor-pointer flex items-center gap-2 shrink-0 border ${
                          isUnread
                            ? "bg-rose-50/90 border-rose-300 text-rose-950 ring-2 ring-rose-400/40 shadow-xs font-bold"
                            : isFocused && !isMinimized
                            ? "shadow-2xs font-bold"
                            : isVisibleInParallel && !isMinimized
                            ? "bg-slate-100 hover:bg-slate-200/70 border-slate-200 text-slate-800"
                            : "bg-white hover:bg-slate-50 border-slate-200 text-slate-500 hover:text-slate-700"
                        }`}
                        style={
                          !isUnread && isFocused && !isMinimized
                            ? {
                                backgroundColor: hexToRgba(vBrandColor, 0.1),
                                borderColor: hexToRgba(vBrandColor, 0.4),
                                color: vBrandColor,
                              }
                            : undefined
                        }
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            visitor.isOnline ? "bg-emerald-500 animate-pulse" : "bg-slate-400"
                          }`}
                        />
                        <span className="truncate max-w-[120px]">{getVisitorDisplayName(visitor)}</span>

                        {/* Unread Message Badge on Chat Tab */}
                        {isUnread && (
                          <span className="px-1.5 py-0.2 rounded-full bg-rose-500 text-white font-black text-[9px] animate-pulse shrink-0">
                            {unreadCount} new
                          </span>
                        )}

                        {/* Incoming Message Snippet Preview */}
                        {latestMsg && (
                          <span className="truncate max-w-[130px] text-[10px] text-slate-500 italic font-normal hidden md:inline">
                            &ldquo;{latestMsg.content}&rdquo;
                          </span>
                        )}

                        <span
                          className="text-[9px] px-1 py-0.2 rounded font-bold font-mono border"
                          style={{
                            backgroundColor: hexToRgba(vBrandColor, 0.1),
                            color: vBrandColor,
                            borderColor: hexToRgba(vBrandColor, 0.25),
                          }}
                        >
                          {(visitor.brandName || "Brand").split(" ")[0]}
                        </span>

                        {isMinimized ? (
                          <span className="text-[9px] text-amber-600 font-medium">[min]</span>
                        ) : null}

                        {/* Minimize toggle */}
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            if (isMinimized) {
                              handleRestoreChat(chatId);
                            } else {
                              handleMinimizeChat(chatId);
                            }
                          }}
                          className="p-0.5 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition"
                          title={isMinimized ? "Restore to active arena" : "Minimize to dock"}
                        >
                          <Minus className="w-3 h-3" />
                        </button>

                        {/* Close button */}
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            handleCloseChat(chatId);
                          }}
                          className="p-0.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition"
                          title="Close chat"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Manage Sales Scripts Library Modal */}
      <ManageScriptsModal
        isOpen={isScriptsModalOpen}
        onClose={() => setIsScriptsModalOpen(false)}
        scripts={scripts}
        onAddScript={handleAddScript}
        onUpdateScript={handleUpdateScript}
        onDeleteScript={handleDeleteScript}
      />

      {/* Set Follow-up Reminder Modal */}
      {followupVisitor && (
        <SetFollowupModal
          isOpen={!!followupVisitor}
          onClose={() => setFollowupVisitor(null)}
          visitor={followupVisitor}
          currentPersonaName={currentPersona}
          onSaveFollowup={(vId, followup) => {
            handleSaveFollowup(vId, followup);
            setFollowupVisitor(null);
          }}
        />
      )}

      {/* Remove Visitor Session In-App Confirmation Modal */}
      <ConfirmModal
        isOpen={!!visitorToDelete}
        onClose={() => setVisitorToDelete(null)}
        onConfirm={executeDeleteVisitor}
        title="Delete Visitor Session"
        message={`Are you sure you want to remove ${
          visitorToDelete ? getVisitorDisplayName(visitorToDelete) : "this visitor"
        } from the radar floor?`}
        details={
          visitorToDelete ? (
            <div className="text-xs text-slate-500 space-y-1">
              <p><strong className="text-slate-700">Brand:</strong> {visitorToDelete.brandName}</p>
              <p><strong className="text-slate-700">Reference:</strong> {visitorToDelete.referenceNumber || visitorToDelete.id.slice(0, 10)}</p>
              <p className="text-rose-600 font-semibold pt-1">All active conversation transcripts and radar telemetry will be permanently wiped.</p>
            </div>
          ) : undefined
        }
        confirmText="Delete Session"
        loadingText="Deleting Session..."
        cancelText="Cancel"
        variant="danger"
        icon="trash"
        isLoading={Boolean(deletingVisitorId)}
      />
    </div>
  );
}
