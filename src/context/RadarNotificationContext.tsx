"use client";

import React, { createContext, useContext, useState, useEffect, useRef, useCallback, useMemo } from "react";
import { usePathname } from "next/navigation";
import { LiveVisitor } from "@/types/radar";
import { useAuth } from "@/context/AuthContext";
import { useRealtime } from "@/context/RealtimeContext";
import {
  playVisitorOnlineAlert,
  playNewMessageAlert,
  initAudioUnlock,
  showDesktopNotification,
  requestDesktopNotificationPermission,
} from "@/utils/audioAlerts";
import { getVisitorDisplayName } from "@/utils/visitorUtils";
import { extractApiErrorMessage, getFriendlyErrorMessage, safeParseResponseJson } from "@/lib/clientError";

interface RadarNotificationContextType {
  // Notification counts for UI badges
  totalNotificationCount: number;
  myChatsNotificationCount: number;
  visitorsNotificationCount: number;
  unreadAppNotificationsCount: number;
  unreadEmailsCount: number;
  todayFollowupsCount: number;
  notifiedVisitorIds: Set<string>;

  // Real-time floor state
  visitors: LiveVisitor[];
  activeChatsCount: number;
  unreadMessagesByChat: Record<string, number>;
  reconnectedTimestamps: Record<string, number>;
  isLoadingVisitors: boolean;
  visitorsError: string | null;

  // Actions
  clearChatNotifications: (visitorId: string) => void;
  clearVisitorsNotifications: () => void;
  clearMyChatsNotifications: () => void;
  setActiveVisibleChatIds: (visitorIds: string[]) => void;
  requestDesktopNotificationPermission: () => Promise<boolean>;
  refreshVisitors: () => Promise<void>;
  refreshAppNotifications: () => Promise<void>;
}

const RadarNotificationContext = createContext<RadarNotificationContextType | undefined>(undefined);

export function RadarNotificationProvider({ children }: { children: React.ReactNode }) {
  const { currentUser, brands } = useAuth();
  const brandsRef = useRef(brands);
  brandsRef.current = brands;

  const resolveBrandSound = useCallback(
    (brandId?: string | null, brandName?: string | null, kind: "visitor" | "message" = "visitor") => {
      const list = brandsRef.current || [];
      const cleanName = brandName?.toLowerCase().trim();
      const matched = list.find(
        b => (brandId && b.id === brandId) || (cleanName && b.name.toLowerCase().trim() === cleanName)
      );
      if (kind === "visitor") {
        return matched?.visitorAlertSound || "doorbell";
      }
      return matched?.messageAlertSound || "chime_pulse";
    },
    []
  );

  const [visitors, setVisitors] = useState<LiveVisitor[]>([]);
  const [unreadAppNotificationsCount, setUnreadAppNotificationsCount] = useState<number>(0);
  const [unreadEmailsCount, setUnreadEmailsCount] = useState<number>(0);
  const [todayFollowupsCount, setTodayFollowupsCount] = useState<number>(0);
  const [isLoadingVisitors, setIsLoadingVisitors] = useState<boolean>(true);
  const [visitorsError, setVisitorsError] = useState<string | null>(null);

  const [unreadMessagesByChat, setUnreadMessagesByChat] = useState<Record<string, number>>({});
  const [reconnectedTimestamps, setReconnectedTimestamps] = useState<Record<string, number>>({});
  const [newUnassignedVisitorIds, setNewUnassignedVisitorIds] = useState<Set<string>>(new Set());
  const [newMyChatVisitorIds, setNewMyChatVisitorIds] = useState<Set<string>>(new Set());
  const newUnassignedVisitorIdsRef = useRef<Set<string>>(new Set());
  const newMyChatVisitorIdsRef = useRef<Set<string>>(new Set());

  // Polling & tracking refs
  const visitorsRef = useRef<LiveVisitor[]>([]);
  const knownVisitorIdsRef = useRef<Set<string>>(new Set());
  const onlineStatusMapRef = useRef<Map<string, boolean>>(new Map());
  const isInitialVisitorsFetchRef = useRef<boolean>(true);
  const knownMessageIdsRef = useRef<Set<string>>(new Set());
  const isInitialMessagesFetchRef = useRef<boolean>(true);
  const isFetchingRef = useRef<boolean>(false);
  const pendingRefetchRef = useRef<boolean>(false);
  const lastLandingChimeRef = useRef<Map<string, number>>(new Map());
  const activeVisibleChatIdsRef = useRef<Set<string>>(new Set());
  const seenWsMessageFingerprintsRef = useRef<Map<string, number>>(new Map());
  const returnedInteractionTimestampsRef = useRef<Record<string, number>>({});

  const isChatVisibleOnScreen = useCallback((visitorId?: string | null) => {
    if (!visitorId || typeof document === "undefined" || document.hidden) return false;
    return activeVisibleChatIdsRef.current.has(visitorId);
  }, []);

  // Initialize Web Audio API and notification permission listeners on first interaction
  useEffect(() => {
    initAudioUnlock();
  }, []);

  const pathname = usePathname();
  const isDashboardActive = Boolean(currentUser?.id && pathname?.startsWith("/dashboard"));

  const fetchVisitors = useCallback(async () => {
    if (!currentUser?.id || !pathname?.startsWith("/dashboard")) return;
    if (isFetchingRef.current) {
      pendingRefetchRef.current = true;
      return;
    }
    if (typeof navigator !== "undefined" && !navigator.onLine) return;

    isFetchingRef.current = true;
    try {
      const res = await fetch("/api/radar/visitors");
      const data = await safeParseResponseJson(res);
      if (!res.ok) {
        setVisitorsError(await extractApiErrorMessage(res, "Unable to sync live visitors right now.", data));
        return;
      }

      if (data?.success && Array.isArray(data.visitors)) {
        setVisitorsError(null);
        const dedupedVisitorsMap = new Map<string, LiveVisitor>();
        for (const v of data.visitors as LiveVisitor[]) {
          if (v?.id && !dedupedVisitorsMap.has(v.id)) {
            const returnedAtMs = returnedInteractionTimestampsRef.current[v.id] || 0;
            const currentInteractionMs = v.lastInteractionAt ? new Date(v.lastInteractionAt).getTime() : 0;
            dedupedVisitorsMap.set(
              v.id,
              returnedAtMs > currentInteractionMs
                ? { ...v, lastInteractionAt: new Date(returnedAtMs).toISOString() }
                : v
            );
          }
        }
        const fetchedVisitors: LiveVisitor[] = Array.from(dedupedVisitorsMap.values());
        setVisitors(fetchedVisitors);
        visitorsRef.current = fetchedVisitors;

        const nowTs = Date.now();
        const newlyReturnedMap: Record<string, number> = {};

        const isLeadRecordedToAnyRep = (v: LiveVisitor) =>
          Boolean((v.leadId || v.leadRecord) && v.assignedRepId);

        const hasValidPersonalPseudo = Boolean(
          currentUser?.westernPersonaName && currentUser.westernPersonaName !== "Pending Assignment"
        );
        const isAssignedToMe = (v: LiveVisitor) => {
          if (!currentUser) return false;
          const isLead = Boolean(
            (v.leadId || v.leadRecord) &&
              (v.assignedRepId === currentUser.id ||
                (hasValidPersonalPseudo && v.leadRecord?.assignedPersona === currentUser.westernPersonaName))
          );
          const isDirectRep = v.assignedRepId === currentUser.id;
          const isJoinedOtherClaimed =
            isLeadRecordedToAnyRep(v) &&
            v.assignedRepId !== currentUser.id &&
            Boolean(v.joinedReps?.some(r => r.userId === currentUser.id));
          return isLead || isDirectRep || isJoinedOtherClaimed;
        };

        const isClaimedByOtherRep = (v: LiveVisitor) =>
          Boolean(
            isLeadRecordedToAnyRep(v) &&
              v.assignedRepId !== currentUser?.id &&
              !v.joinedReps?.some(r => r.userId === currentUser?.id)
          );

        // 1. Initial Load: Populate known IDs and seed active unassigned / my_chat visitors
        if (isInitialVisitorsFetchRef.current) {
          const initialFloorIds = new Set<string>();
          const initialMyChatIds = new Set<string>();

          fetchedVisitors.forEach(v => {
            knownVisitorIdsRef.current.add(v.id);
            onlineStatusMapRef.current.set(v.id, Boolean(v.isOnline));
            if (v.messages && Array.isArray(v.messages)) {
              v.messages.forEach(m => knownMessageIdsRef.current.add(m.id));
            } else if (v.lastMessage && v.lastMessage.senderType === "author") {
              knownMessageIdsRef.current.add(v.lastMessage.id);
            }

            // Seed unentertained active OR recently-missed (<24h) visitors (skip open visible chats)
            const interactionMs = Math.max(
              v.lastInteractionAt ? new Date(v.lastInteractionAt).getTime() : 0,
              v.createdAt ? new Date(v.createdAt).getTime() : 0,
              new Date(v.lastActive).getTime() || 0
            );
            const isRecentOrOnline = Boolean(v.isOnline) || Date.now() - interactionMs < 24 * 60 * 60 * 1000;
            if (v.status !== "closed" && isRecentOrOnline && !v.entertainedAt && !isChatVisibleOnScreen(v.id)) {
              if (isAssignedToMe(v)) {
                initialMyChatIds.add(v.id);
              } else if (!isLeadRecordedToAnyRep(v) && (currentUser?.role === "owner" || !v.assignedRepId)) {
                initialFloorIds.add(v.id);
              }
            }
          });

          setNewUnassignedVisitorIds(initialFloorIds);
          newUnassignedVisitorIdsRef.current = initialFloorIds;
          setNewMyChatVisitorIds(initialMyChatIds);
          newMyChatVisitorIdsRef.current = initialMyChatIds;

          isInitialVisitorsFetchRef.current = false;
          isInitialMessagesFetchRef.current = false;
        } else {
          // 2. Continuous Real-time Background Detection
          let shouldChime = false;
          const chimeRef: { visitor: LiveVisitor | null; reason: string } = {
            visitor: null,
            reason: "Visitor arrived on website",
          };

          const nextFloorIds = new Set(newUnassignedVisitorIdsRef.current);
          const nextMyChatIds = new Set(newMyChatVisitorIdsRef.current);

          fetchedVisitors.forEach(v => {
            const isOnline = Boolean(v.isOnline);
            const wasKnown = knownVisitorIdsRef.current.has(v.id);
            const wasOnline = onlineStatusMapRef.current.get(v.id);
            const lastActiveMs = new Date(v.lastActive).getTime();
            const createdMs = v.createdAt ? new Date(v.createdAt).getTime() : 0;
            const isFirstSession = !createdMs || nowTs - createdMs < 20000;
            const isFreshActivity = !Number.isNaN(lastActiveMs) && nowTs - lastActiveMs < 90000;
            const becameOnline =
              wasKnown &&
              wasOnline === false &&
              isOnline &&
              v.isTabFocused !== false &&
              isFreshActivity &&
              !isFirstSession;

            knownVisitorIdsRef.current.add(v.id);
            onlineStatusMapRef.current.set(v.id, isOnline);

            if (becameOnline) {
              newlyReturnedMap[v.id] = nowTs;
              returnedInteractionTimestampsRef.current[v.id] = nowTs;
              v.lastInteractionAt = new Date(
                Math.max(
                  nowTs,
                  v.lastInteractionAt ? new Date(v.lastInteractionAt).getTime() : 0
                )
              ).toISOString();
            }

            if (v.messages && Array.isArray(v.messages)) {
              v.messages.forEach(m => knownMessageIdsRef.current.add(m.id));
            } else if (v.lastMessage && v.lastMessage.senderType === "author") {
              knownMessageIdsRef.current.add(v.lastMessage.id);
            }

            // Pruning: if visitor is explicitly resolved/closed or already visible open on screen, remove from pending notification sets
            const isOpenVisible = isChatVisibleOnScreen(v.id);
            if (v.status === "closed" || isOpenVisible) {
              nextFloorIds.delete(v.id);
              nextMyChatIds.delete(v.id);
              return;
            }

            // Pruning: if claimed as an official lead to any rep or entertained, remove from floor queue
            if (isLeadRecordedToAnyRep(v) || (v.assignedRepId && currentUser?.role !== "owner") || v.entertainedAt) {
              nextFloorIds.delete(v.id);
            }

            // Pruning: if claimed by another rep or entertained, remove from MyChats queue
            if ((v.assignedRepId && v.assignedRepId !== currentUser?.id) || v.entertainedAt) {
              nextMyChatIds.delete(v.id);
            }

            // Target 1: Floor Visitor (notifies Owner & unassigned reps even if round-robin tagged a rep, until entertained or claimed as a Lead)
            const interactionMs = Math.max(
              v.lastInteractionAt ? new Date(v.lastInteractionAt).getTime() : 0,
              createdMs,
              lastActiveMs || 0
            );
            const isRecentMissed = !isOnline && nowTs - interactionMs < 24 * 60 * 60 * 1000;

            if (!isLeadRecordedToAnyRep(v) && (currentUser?.role === "owner" || !v.assignedRepId) && !v.entertainedAt && (isOnline || isRecentMissed)) {
              if (!nextFloorIds.has(v.id)) {
                nextFloorIds.add(v.id);
                if (isOnline) {
                  shouldChime = true;
                  if (!chimeRef.visitor) {
                    chimeRef.visitor = v;
                    chimeRef.reason = "New visitor landed on website (Floor Queue)";
                  }
                }
              } else if (becameOnline) {
                shouldChime = true;
                if (!chimeRef.visitor) {
                  chimeRef.visitor = v;
                  chimeRef.reason = "Visitor returned online on website (Floor Queue)";
                }
              }
            }

            // Target 2: My Chats Visitor (assigned to current rep — also remains highlighted if missed offline)
            if (isAssignedToMe(v) && !v.entertainedAt && (isOnline || isRecentMissed)) {
              if (!nextMyChatIds.has(v.id)) {
                nextMyChatIds.add(v.id);
                if (isOnline) {
                  shouldChime = true;
                  if (!chimeRef.visitor) {
                    chimeRef.visitor = v;
                    chimeRef.reason = "Assigned lead/visitor came online (My Chats)";
                  }
                }
              } else if (becameOnline) {
                shouldChime = true;
                if (!chimeRef.visitor) {
                  chimeRef.visitor = v;
                  chimeRef.reason = "Assigned lead/visitor returned online (My Chats)";
                }
              }
            }
          });

          // Remove any stale visitor IDs no longer returned by the API
          for (const id of Array.from(nextFloorIds)) {
            if (!dedupedVisitorsMap.has(id)) nextFloorIds.delete(id);
          }
          for (const id of Array.from(nextMyChatIds)) {
            if (!dedupedVisitorsMap.has(id)) nextMyChatIds.delete(id);
          }

          if (Object.keys(newlyReturnedMap).length > 0) {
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
            visitorsRef.current = fetchedVisitors;
          }

          // Sync state and refs
          setNewUnassignedVisitorIds(nextFloorIds);
          newUnassignedVisitorIdsRef.current = nextFloorIds;
          setNewMyChatVisitorIds(nextMyChatIds);
          newMyChatVisitorIdsRef.current = nextMyChatIds;

          if (Object.keys(newlyReturnedMap).length > 0) {
            setReconnectedTimestamps(prev => ({ ...prev, ...newlyReturnedMap }));
          }

          // Single collective chime for arrival / online event (using that brand's configured visitor voice)
          const chimeVisitor = chimeRef.visitor;
          if (shouldChime && chimeVisitor) {
            lastLandingChimeRef.current.set(chimeVisitor.id, Date.now());
            playVisitorOnlineAlert(
              resolveBrandSound(chimeVisitor.brandId, chimeVisitor.brandName, "visitor"),
              chimeVisitor.brandName,
              {
                reason: chimeRef.reason,
                detail: `${getVisitorDisplayName(chimeVisitor)} (${chimeVisitor.currentUrl || "Website"})`,
                source: "polling",
              }
            );

            if (typeof document !== "undefined" && document.hidden) {
              const name = getVisitorDisplayName(chimeVisitor);
              showDesktopNotification("🟢 Visitor Online | PublishFlow Radar", {
                body: `${name} (${chimeVisitor.brandName || "Website"}) arrived on the website!`,
              });
            }
          }

          // 3. Detect New Inbound Messages (Author Messages)
          fetchedVisitors.forEach(v => {
            if (v.lastMessage && v.lastMessage.senderType === "author") {
              const msgId = v.lastMessage.id;
              if (!knownMessageIdsRef.current.has(msgId)) {
                knownMessageIdsRef.current.add(msgId);

                if (isChatVisibleOnScreen(v.id)) {
                  return;
                }

                const isSuppressedForOther =
                  isClaimedByOtherRep(v) ||
                  (currentUser?.role !== "owner" && Boolean(v.assignedRepId && v.assignedRepId !== currentUser?.id));
                if (!isSuppressedForOther && v.status !== "closed") {
                  setUnreadMessagesByChat(prev => ({
                    ...prev,
                    [v.id]: (prev[v.id] || 0) + 1,
                  }));

                  // Collective debounced chime using this brand's configured message sound
                  playNewMessageAlert(
                    resolveBrandSound(v.brandId, v.brandName, "message"),
                    v.brandName,
                    {
                      reason: "New live chat message (Polling Sync)",
                      detail: `${getVisitorDisplayName(v)}: "${(v.lastMessage.content || "Attachment/Message").slice(0, 80)}"`,
                      source: "polling",
                    }
                  );

                  if (typeof document !== "undefined" && document.hidden) {
                    showDesktopNotification(`💬 Message from ${getVisitorDisplayName(v)}`, {
                      body: v.lastMessage.content || "New message received in chat.",
                    });
                  }
                }
              }
            }
          });

          // 4. Purge messages if deleted, claimed by another rep, or closed
          setUnreadMessagesByChat(prev => {
            let changed = false;
            const next = { ...prev };
            for (const existingId of Object.keys(next)) {
              const v = dedupedVisitorsMap.get(existingId);
              if (!v || v.status === "closed" || isChatVisibleOnScreen(existingId)) {
                delete next[existingId];
                changed = true;
                continue;
              }
              const isSuppressedForOther =
                isClaimedByOtherRep(v) ||
                (currentUser?.role !== "owner" && Boolean(v.assignedRepId && v.assignedRepId !== currentUser?.id));
              if (isSuppressedForOther) {
                delete next[existingId];
                changed = true;
              }
            }
            return changed ? next : prev;
          });

          // Global entertainment synchronization: If someone opened/entertained visitor, clear unread
          const newlyEntertainedIds = new Set<string>();
          fetchedVisitors.forEach(v => {
            if (v.entertainedAt) {
              const entertainedTs = new Date(v.entertainedAt).getTime();
              const lastMsgTs = v.lastMessage?.createdAt ? new Date(v.lastMessage.createdAt).getTime() : 0;
              if (entertainedTs >= lastMsgTs) {
                newlyEntertainedIds.add(v.id);
              }
            }
          });

          if (newlyEntertainedIds.size > 0) {
            setUnreadMessagesByChat(prev => {
              let changed = false;
              const next = { ...prev };
              newlyEntertainedIds.forEach(id => {
                if (next[id]) {
                  delete next[id];
                  changed = true;
                }
              });
              return changed ? next : prev;
            });
          }
        }
      }
    } catch (err: any) {
      console.error("Radar global background polling error:", err);
      setVisitorsError(getFriendlyErrorMessage(err, "Live radar sync interrupted. Retrying automatically..."));
    } finally {
      isFetchingRef.current = false;
      setIsLoadingVisitors(false);
      if (pendingRefetchRef.current) {
        pendingRefetchRef.current = false;
        Promise.resolve().then(() => fetchVisitors());
      }
    }
  }, [currentUser]);

  // Listen for instant WebSocket events from the floor
  const { on } = useRealtime();

  useEffect(() => {
    const unsubMsg = on("chat:message", (msg: any) => {
      if (!msg) return;
      const now = Date.now();
      const fingerprint = `${msg.chatId || ""}:${msg.senderType || ""}:${msg.content || ""}`;
      const lastSeenAt = seenWsMessageFingerprintsRef.current.get(fingerprint) || 0;
      seenWsMessageFingerprintsRef.current.set(fingerprint, now);

      if (msg.id && knownMessageIdsRef.current.has(msg.id)) return;
      if (!msg.id && now - lastSeenAt < 2500) return;

      // Optimistically bump lastMessage, lastInteractionAt & lastActive on visitors list for instant ordering
      if (msg.chatId && (msg.senderType !== "system" || msg.content === "Visitor visited again")) {
        const msgCreatedIso = msg.createdAt || new Date().toISOString();
        setVisitors(prev =>
          prev.map(v =>
            v.id === msg.chatId
              ? {
                  ...v,
                  lastActive: msgCreatedIso,
                  lastInteractionAt: msgCreatedIso,
                  ...(msg.senderType !== "system"
                    ? {
                        lastMessage: {
                          id: msg.id || `ws-${now}`,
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

      if (msg.senderType === "author") {
        if (msg.id) knownMessageIdsRef.current.add(msg.id);

        if (isChatVisibleOnScreen(msg.chatId)) {
          fetchVisitors();
          return;
        }

        const targetVisitor = visitorsRef.current.find(v => v.id === msg.chatId);
        const isClaimedOther = Boolean(
          targetVisitor &&
            (targetVisitor.leadId || targetVisitor.leadRecord) &&
            targetVisitor.assignedRepId &&
            targetVisitor.assignedRepId !== currentUser?.id &&
            !targetVisitor.joinedReps?.some(r => r.userId === currentUser?.id)
        );
        const isAssignedToOther =
          isClaimedOther ||
          (currentUser?.role !== "owner" &&
            Boolean(targetVisitor?.assignedRepId && targetVisitor.assignedRepId !== currentUser?.id));

        if (!isAssignedToOther && now - lastSeenAt > 1200) {
          playNewMessageAlert(
            resolveBrandSound(targetVisitor?.brandId || msg.brandId, targetVisitor?.brandName || msg.brandName, "message"),
            targetVisitor?.brandName || msg.brandName,
            {
              reason: "New live chat message (WebSocket)",
              detail: `${msg.senderName || targetVisitor?.authorName || "Visitor"}: "${(msg.content || "Attachment/Message").slice(0, 80)}"`,
              source: "websocket",
            }
          );
          if (typeof document !== "undefined" && document.hidden) {
            showDesktopNotification(`New message from ${msg.senderName || "Visitor"}`, {
              body: msg.content || "Sent a message",
            });
          }
          if (msg.chatId) {
            setUnreadMessagesByChat((prev) => ({
              ...prev,
              [msg.chatId]: (prev[msg.chatId] || 0) + 1,
            }));
          }
        }
      }
      fetchVisitors();
    });

    const unsubArrived = on("visitor:arrived", (payload: any) => {
      const vId = payload?.visitorId || payload?.visitor?.id;
      if (vId && payload?.isLanding) {
        const now = Date.now();
        const lastChime = lastLandingChimeRef.current.get(vId) || 0;
        const wasKnown = knownVisitorIdsRef.current.has(vId);
        const alreadyKnownOnline = onlineStatusMapRef.current.get(vId) === true;
        // When a previously offline visitor returns, bump their interaction timestamp immediately so they sort to top
        if (wasKnown && !alreadyKnownOnline) {
          returnedInteractionTimestampsRef.current[vId] = now;
          const returnIso = new Date(now).toISOString();
          setVisitors(prev =>
            prev.map(v =>
              v.id === vId
                ? { ...v, isOnline: true, isTabFocused: true, lastInteractionAt: returnIso }
                : v
            )
          );
        }
        if (!isChatVisibleOnScreen(vId)) {
          if (wasKnown && !alreadyKnownOnline && now - lastChime > 15000) {
            lastLandingChimeRef.current.set(vId, now);
            onlineStatusMapRef.current.set(vId, false);
          } else if (!wasKnown && now - lastChime > 15000) {
            lastLandingChimeRef.current.set(vId, now);
          }
        }
      }
      fetchVisitors();
    });

    const unsubPresence = on("visitor:presence", (payload: any) => {
      if (!payload?.visitorId) return;
      if (!payload.isOnline) {
        onlineStatusMapRef.current.set(payload.visitorId, false);
      }
      setVisitors(prev =>
        prev.map(v =>
          v.id === payload.visitorId
            ? {
                ...v,
                isOnline: payload.isOnline !== undefined ? Boolean(payload.isOnline) : v.isOnline,
                isTabFocused:
                  payload.isTabFocused !== undefined ? Boolean(payload.isTabFocused) : v.isTabFocused,
                tabStatus: payload.tabStatus || (!payload.isOnline ? "offline" : payload.isTabFocused === false ? "away" : "active"),
              }
            : v
        )
      );
      fetchVisitors();
    });

    const unsubVisitor = on("visitor:update", (updatedVisitor: any) => {
      if (updatedVisitor?.id && (updatedVisitor.assignedRepId || updatedVisitor.entertainedAt)) {
        newUnassignedVisitorIdsRef.current.delete(updatedVisitor.id);
        setNewUnassignedVisitorIds(new Set(newUnassignedVisitorIdsRef.current));
      }
      fetchVisitors();
    });

    const unsubLeadUpdated = on("lead:updated", () => {
      fetchVisitors();
      refreshAppNotifications();
    });

    const unsubClaimed = on("chat:claimed", (payload: any) => {
      if (payload?.visitorId) {
        // Immediate 0ms removal of floor badge when claimed by ANY rep
        newUnassignedVisitorIdsRef.current.delete(payload.visitorId);
        setNewUnassignedVisitorIds(new Set(newUnassignedVisitorIdsRef.current));

        // If claimed by another rep, clear from current user's unread & MyChats
        if (payload.repId && payload.repId !== currentUser?.id) {
          setUnreadMessagesByChat(prev => {
            if (!prev[payload.visitorId]) return prev;
            const next = { ...prev };
            delete next[payload.visitorId];
            return next;
          });
          newMyChatVisitorIdsRef.current.delete(payload.visitorId);
          setNewMyChatVisitorIds(new Set(newMyChatVisitorIdsRef.current));
        }
      }
      fetchVisitors();
    });

    const unsubEntertained = on("chat:entertained", (payload: any) => {
      if (payload?.visitorId) {
        newUnassignedVisitorIdsRef.current.delete(payload.visitorId);
        setNewUnassignedVisitorIds(new Set(newUnassignedVisitorIdsRef.current));
      }
      fetchVisitors();
    });

    const unsubReleased = on("chat:released", () => {
      fetchVisitors();
    });

    const unsubAppNotif = on("notification:new", () => {
      refreshAppNotifications();
    });

    const unsubEmailInbound = on<any>("email:inbound", (payload) => {
      const targetUserId = payload?.recipientUserId;
      const isForCurrentUser =
        !targetUserId ||
        targetUserId === currentUser?.id ||
        currentUser?.role === "owner" ||
        currentUser?.role === "sales_lead";

      if (isForCurrentUser) {
        setUnreadEmailsCount((prev) => prev + 1);
        const soundName = resolveBrandSound(payload?.brandId, payload?.brandName, "message");
        playNewMessageAlert(soundName as any, payload?.brandName, {
          reason: "New inbound email received",
          detail: `${payload?.authorName || payload?.authorEmail || "Prospect"} — ${payload?.subject || "Inbox Email"}`,
          source: "websocket",
          categoryOverride: "email",
        });
        showDesktopNotification(
          `New Email from ${payload?.authorName || payload?.authorEmail || "Prospect"}`,
          payload?.subject || payload?.snippet || "New message in Inbox"
        );
      }
      refreshAppNotifications();
    });

    return () => {
      unsubMsg();
      unsubArrived();
      unsubPresence();
      unsubVisitor();
      unsubLeadUpdated();
      unsubClaimed();
      unsubEntertained();
      unsubReleased();
      unsubAppNotif();
      unsubEmailInbound();
    };
  }, [on, fetchVisitors, currentUser]);

  const refreshAppNotifications = useCallback(async () => {
    if (!currentUser) return;
    try {
      const [notifRes, emailCountsRes] = await Promise.all([
        fetch("/api/notifications", { cache: "no-store" }),
        currentUser.role === "marketer"
          ? Promise.resolve(null)
          : fetch("/api/emails/threads?folder=inbox&countsOnly=1", { cache: "no-store" }),
      ]);
      if (notifRes.ok) {
        const data = await safeParseResponseJson(notifRes);
        if (data?.success) {
          if (typeof data.unreadCount === "number") {
            setUnreadAppNotificationsCount(data.unreadCount);
          }
          if (typeof data.todayFollowupsCount === "number") {
            setTodayFollowupsCount(data.todayFollowupsCount);
          }
        }
      }
      if (emailCountsRes && emailCountsRes.ok) {
        const emailData = await safeParseResponseJson(emailCountsRes);
        if (emailData?.success && typeof emailData.folderCounts?.unreadInbox === "number") {
          setUnreadEmailsCount(emailData.folderCounts.unreadInbox);
        }
      }
    } catch {}
  }, [currentUser, pathname]);

  // Global lightweight safety background sync every 30s (only when authenticated inside /dashboard)
  useEffect(() => {
    if (!isDashboardActive) return;

    fetchVisitors();
    refreshAppNotifications();
    const interval = setInterval(() => {
      fetchVisitors();
      refreshAppNotifications();
    }, 30000);

    const handleReconnect = () => {
      if (typeof navigator !== "undefined" && navigator.onLine) {
        fetchVisitors();
        refreshAppNotifications();
      }
    };

    window.addEventListener("online", handleReconnect);
    return () => {
      clearInterval(interval);
      window.removeEventListener("online", handleReconnect);
    };
  }, [isDashboardActive, fetchVisitors, refreshAppNotifications]);

  // Compute live section badges without double-counting a visitor that is both in new*Ids and has unread messages
  const myChatsNotificationCount = visitors.reduce((sum, v) => {
    if (v.status === "closed" || isChatVisibleOnScreen(v.id)) return sum;
    const isLeadRecordedToMe = Boolean(
      (v.leadId || v.leadRecord) &&
        (v.assignedRepId === currentUser?.id || v.leadRecord?.assignedPersona === currentUser?.westernPersonaName)
    );
    const isJoinedByMe = v.joinedReps?.some(r => r.userId === currentUser?.id);
    if (!isLeadRecordedToMe && !isJoinedByMe) return sum;
    const unread = unreadMessagesByChat[v.id] || 0;
    const isNewAlert = newMyChatVisitorIds.has(v.id) ? 1 : 0;
    return sum + Math.max(unread, isNewAlert);
  }, 0);

  const visitorsNotificationCount = visitors.reduce((sum, v) => {
    if (v.status === "closed" || isChatVisibleOnScreen(v.id)) return sum;
    const isLeadRecordedToAnyRep = Boolean((v.leadId || v.leadRecord) && v.assignedRepId);
    if (isLeadRecordedToAnyRep) return sum;
    const unread = unreadMessagesByChat[v.id] || 0;
    const isNewAlert = newUnassignedVisitorIds.has(v.id) ? 1 : 0;
    return sum + Math.max(unread, isNewAlert);
  }, 0);

  const totalNotificationCount = myChatsNotificationCount + visitorsNotificationCount;

  // Active chats count
  const activeChatsCount = visitors.filter(v => {
    const isClaimedAny = Boolean((v.leadId || v.leadRecord) && v.assignedRepId);
    const isLeadRecordedToMe = Boolean(
      isClaimedAny &&
        (v.assignedRepId === currentUser?.id || v.leadRecord?.assignedPersona === currentUser?.westernPersonaName)
    );
    const isJoinedByMe =
      isClaimedAny &&
      v.assignedRepId !== currentUser?.id &&
      Boolean(v.joinedReps?.some(r => r.userId === currentUser?.id));
    return (isLeadRecordedToMe || isJoinedByMe) && v.status !== "closed";
  }).length;

  // Single authoritative browser tab document.title updater across dashboard routes
  useEffect(() => {
    if (typeof document === "undefined" || typeof window === "undefined") return;
    const originalTitle = "PublishFlow — Sales Cockpit";
    if (!window.location.pathname.startsWith("/dashboard")) return;

    if (totalNotificationCount <= 0) {
      document.title = originalTitle;
      return;
    }

    const activeTitle = `(${totalNotificationCount}) New Message${totalNotificationCount > 1 ? "s" : ""} | PublishFlow`;
    document.title = activeTitle;

    let isAlt = false;
    const interval = setInterval(() => {
      if (typeof document === "undefined") return;
      if (document.hidden) {
        document.title = isAlt ? activeTitle : `⚠️ New Activity | PublishFlow`;
        isAlt = !isAlt;
      } else if (document.title !== activeTitle) {
        document.title = activeTitle;
      }
    }, 1500);

    return () => {
      clearInterval(interval);
      document.title = originalTitle;
    };
  }, [totalNotificationCount]);

  // Clearing actions
  const clearChatNotifications = useCallback((visitorId: string) => {
    setUnreadMessagesByChat(prev => {
      if (!prev[visitorId]) return prev;
      const next = { ...prev };
      delete next[visitorId];
      return next;
    });

    newUnassignedVisitorIdsRef.current.delete(visitorId);
    setNewUnassignedVisitorIds(new Set(newUnassignedVisitorIdsRef.current));

    newMyChatVisitorIdsRef.current.delete(visitorId);
    setNewMyChatVisitorIds(new Set(newMyChatVisitorIdsRef.current));

    setReconnectedTimestamps(prev => {
      if (!prev[visitorId]) return prev;
      const next = { ...prev };
      delete next[visitorId];
      return next;
    });
  }, []);

  const clearVisitorsNotifications = useCallback(() => {
    newUnassignedVisitorIdsRef.current.clear();
    setNewUnassignedVisitorIds(new Set());
  }, []);

  const clearMyChatsNotifications = useCallback(() => {
    newMyChatVisitorIdsRef.current.clear();
    setNewMyChatVisitorIds(new Set());
  }, []);

  const setActiveVisibleChatIds = useCallback((visitorIds: string[]) => {
    const nextVisible = new Set(visitorIds.filter(Boolean));
    activeVisibleChatIdsRef.current = nextVisible;

    if (typeof document !== "undefined" && !document.hidden && nextVisible.size > 0) {
      setUnreadMessagesByChat(prev => {
        let changed = false;
        const next = { ...prev };
        nextVisible.forEach(id => {
          if (next[id]) {
            delete next[id];
            changed = true;
          }
        });
        return changed ? next : prev;
      });

      let floorChanged = false;
      nextVisible.forEach(id => {
        if (newUnassignedVisitorIdsRef.current.delete(id)) floorChanged = true;
      });
      if (floorChanged) {
        setNewUnassignedVisitorIds(new Set(newUnassignedVisitorIdsRef.current));
      }

      let myChanged = false;
      nextVisible.forEach(id => {
        if (newMyChatVisitorIdsRef.current.delete(id)) myChanged = true;
      });
      if (myChanged) {
        setNewMyChatVisitorIds(new Set(newMyChatVisitorIdsRef.current));
      }
    }
  }, []);

  const notifiedVisitorIds = useMemo(() => {
    const merged = new Set<string>(newUnassignedVisitorIds);
    newMyChatVisitorIds.forEach(id => merged.add(id));
    return merged;
  }, [newUnassignedVisitorIds, newMyChatVisitorIds]);

  return (
    <RadarNotificationContext.Provider
      value={{
        totalNotificationCount,
        myChatsNotificationCount,
        visitorsNotificationCount,
        unreadAppNotificationsCount,
        unreadEmailsCount,
        todayFollowupsCount,
        notifiedVisitorIds,
        visitors,
        activeChatsCount,
        unreadMessagesByChat,
        reconnectedTimestamps,
        isLoadingVisitors,
        visitorsError,
        clearChatNotifications,
        clearVisitorsNotifications,
        clearMyChatsNotifications,
        setActiveVisibleChatIds,
        requestDesktopNotificationPermission,
        refreshVisitors: fetchVisitors,
        refreshAppNotifications,
      }}
    >
      {children}
    </RadarNotificationContext.Provider>
  );
}

export function useRadarNotifications() {
  const context = useContext(RadarNotificationContext);
  if (!context) {
    throw new Error("useRadarNotifications must be used within a RadarNotificationProvider");
  }
  return context;
}
