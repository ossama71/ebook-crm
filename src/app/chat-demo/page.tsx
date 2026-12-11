"use client";

import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  Send,
  Sparkles,
  Paperclip,
  CheckCircle2,
  Clock,
  User,
  Star,
  Mail,
  AlertCircle,
  Shield,
  X,
  Copy,
  Check,
  Headphones,
  Download,
  ExternalLink,
  PhoneCall,
  PhoneOff,
  PhoneIncoming,
  PhoneMissed,
  Mic,
  MicOff,
  Volume2,
} from "lucide-react";
import {
  initAudioUnlock,
  playNewMessageAlert,
  unlockAudioManually,
  startIncomingCallRingtone,
  stopCallTones,
} from "@/utils/audioAlerts";
import {
  fetchIceServers,
  requestMicrophoneStream,
  addBufferedIceCandidate,
  flushIceCandidateQueue,
  createAudioLevelMonitor,
  formatCallDuration,
} from "@/lib/webrtcCall";
import type { ChatFileAttachment } from "@/types/radar";
import { ChatRichCard } from "@/components/radar/ChatRichCard";
import { buildSelectionResponseAttachment, isRichCardAttachment } from "@/lib/chatCards";
import { extractApiErrorMessage, getFriendlyErrorMessage, safeParseResponseJson } from "@/lib/clientError";

interface VisitorVoiceCallState {
  callId: string;
  callerName: string;
  status: "ringing" | "connecting" | "connected";
  isMuted: boolean;
  remoteMuted: boolean;
  durationSeconds: number;
}

interface PublicMessage {
  id: string;
  senderType: "author" | "rep" | "system" | "file_attachment";
  senderName: string;
  content: string;
  timestamp: string;
  fileAttachment?: ChatFileAttachment;
}

interface BrandInfo {
  id: string;
  name: string;
  primaryColor?: string;
  defaultDomain?: string;
  officialSupportEmail?: string;
  officialPhoneDid?: string;
  tagline?: string;
}

function getStoredVisitorId(brandId?: string): string {
  if (typeof window === "undefined") return "";
  try {
    // Strictly isolate visitor IDs per brand so separate brands never share chat history
    if (brandId) {
      const b1 = localStorage.getItem(`customer_chat_visitor_${brandId}`);
      if (b1) return b1;
      const b2 = localStorage.getItem(`demo_visitor_${brandId}`);
      if (b2) return b2;

      const cookies = (document.cookie || "").split(";").map(c => c.trim());
      const bc = cookies.find(c => c.startsWith(`crm_visitor_${brandId}=`));
      if (bc) return decodeURIComponent(bc.split("=")[1] || "");

      const bs = sessionStorage.getItem(`demo_visitor_${brandId}`);
      if (bs) return bs;
      return "";
    }

    // Fallback when no brandId is present
    const g1 = localStorage.getItem("customer_chat_visitor_id");
    if (g1) return g1;
    const g2 = localStorage.getItem("demo_chat_visitor_id");
    if (g2) return g2;
    const g3 = localStorage.getItem("apex_visitor_id");
    if (g3) return g3;

    const cookies = (document.cookie || "").split(";").map(c => c.trim());
    const gc = cookies.find(c => c.startsWith("crm_visitor_id="));
    if (gc) return decodeURIComponent(gc.split("=")[1] || "");

    return sessionStorage.getItem("demo_chat_visitor_id") || "";
  } catch {
    return "";
  }
}

function persistVisitorId(id: string, brandId?: string) {
  if (!id || typeof window === "undefined") return;
  try {
    const maxAge = 365 * 24 * 60 * 60;
    if (brandId) {
      localStorage.setItem(`customer_chat_visitor_${brandId}`, id);
      localStorage.setItem(`demo_visitor_${brandId}`, id);
      document.cookie = `crm_visitor_${brandId}=${encodeURIComponent(id)}; path=/; max-age=${maxAge}; SameSite=Lax`;
      sessionStorage.setItem(`demo_visitor_${brandId}`, id);
      return;
    }

    localStorage.setItem("customer_chat_visitor_id", id);
    localStorage.setItem("demo_chat_visitor_id", id);
    localStorage.setItem("apex_visitor_id", id);
    document.cookie = `crm_visitor_id=${encodeURIComponent(id)}; path=/; max-age=${maxAge}; SameSite=Lax`;
    sessionStorage.setItem("demo_chat_visitor_id", id);
  } catch {}
}

function getStoredContactInfo(brandId?: string) {
  if (typeof window === "undefined") return { name: "", email: "", phone: "" };
  try {
    const suffix = brandId ? `_${brandId}` : "";
    return {
      name: localStorage.getItem(`customer_chat_author_name${suffix}`) || "",
      email: localStorage.getItem(`customer_chat_email${suffix}`) || "",
      phone: localStorage.getItem(`customer_chat_phone${suffix}`) || "",
    };
  } catch {
    return { name: "", email: "", phone: "" };
  }
}

function persistContactInfo(name?: string, email?: string, phone?: string, brandId?: string) {
  if (typeof window === "undefined") return;
  try {
    const suffix = brandId ? `_${brandId}` : "";
    if (name?.trim() && !name.trim().startsWith("Visitor #")) {
      localStorage.setItem(`customer_chat_author_name${suffix}`, name.trim());
    }
    if (email?.trim()) localStorage.setItem(`customer_chat_email${suffix}`, email.trim().toLowerCase());
    if (phone?.trim()) localStorage.setItem(`customer_chat_phone${suffix}`, phone.trim());
  } catch {}
}

function getOrCreateClientVisitorToken(brandKey?: string): string {
  if (typeof window === "undefined") return "";
  const storageKey = `crm_client_token_${brandKey || "default"}`;
  try {
    const existing = localStorage.getItem(storageKey) || sessionStorage.getItem(storageKey);
    if (existing) return existing;
    const generated =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `tok-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(storageKey, generated);
    sessionStorage.setItem(storageKey, generated);
    return generated;
  } catch {
    return "";
  }
}

export default function ChatDemoPage() {
  const [tenantSlug] = useState<string>(() => {
    if (typeof window !== "undefined") {
      const urlParams = new URLSearchParams(window.location.search || "");
      return urlParams.get("tenant") || urlParams.get("t") || "";
    }
    return "";
  });

  // Brand selection automatically derived from URL query parameters (?brandId=...)
  const [selectedBrandId, setSelectedBrandId] = useState<string>(() => {
    if (typeof window !== "undefined") {
      const urlParams = new URLSearchParams(window.location.search || "");
      return urlParams.get("brandId") || "";
    }
    return "";
  });

  const [isEmbedded, setIsEmbedded] = useState<boolean>(() => {
    if (typeof window !== "undefined") {
      const urlParams = new URLSearchParams(window.location.search || "");
      return urlParams.get("embedded") === "true";
    }
    return false;
  });

  const [visitorId, setVisitorId] = useState<string>(() => {
    if (typeof window !== "undefined") {
      const urlParams = new URLSearchParams(window.location.search || "");
      const b = urlParams.get("brandId") || "";
      return getStoredVisitorId(b);
    }
    return "";
  });

  const [activeBrand, setActiveBrand] = useState<BrandInfo>({
    id: selectedBrandId || "brand-default",
    name: "Publishing & Editorial Desk",
    primaryColor: "#4f46e5",
    defaultDomain: "",
    officialSupportEmail: "",
  });

  const [messages, setMessages] = useState<PublicMessage[]>([]);
  const [inputText, setInputText] = useState<string>("");
  const [isSending, setIsSending] = useState<boolean>(false);
  const [assignedRep, setAssignedRep] = useState<string | null>(null);
  const [referenceNumber, setReferenceNumber] = useState<string | null>(null);
  const [copiedRef, setCopiedRef] = useState<boolean>(false);
  const [repTyping, setRepTyping] = useState<{ isTyping: boolean; repName?: string }>({ isTyping: false });

  // Security & Blacklist State
  const [isBlocked, setIsBlocked] = useState<boolean>(false);
  const [blockedMessage, setBlockedMessage] = useState<string | null>(null);

  // Operating Hours & Offline Form
  const [isOffline, setIsOffline] = useState<boolean>(false);
  const [offlineHeadline, setOfflineHeadline] = useState<string>(
    "Editorial & Acquisitions Desk is Currently Offline"
  );
  const [offlineSubheadline, setOfflineSubheadline] = useState<string>(
    "Leave your manuscript synopsis or inquiry below, and a senior publishing specialist will review it first thing in the morning."
  );
  const [offlineName, setOfflineName] = useState<string>("");
  const [offlineEmail, setOfflineEmail] = useState<string>("");
  const [offlineInquiryText, setOfflineInquiryText] = useState<string>("");
  const [offlineSubmitted, setOfflineSubmitted] = useState<boolean>(false);

  // CSAT Rating
  const [showCsatModal, setShowCsatModal] = useState<boolean>(false);
  const [csatRating, setCsatRating] = useState<number>(5);
  const [csatComment, setCsatComment] = useState<string>("");
  const [csatSubmitted, setCsatSubmitted] = useState<boolean>(false);

  // Email Transcript Modal
  const [showEmailModal, setShowEmailModal] = useState<boolean>(false);
  const [transcriptEmail, setTranscriptEmail] = useState<string>("");
  const [isEmailingTranscript, setIsEmailingTranscript] = useState<boolean>(false);
  const [emailTranscriptSuccess, setEmailTranscriptSuccess] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const typingTimerRef = useRef<NodeJS.Timeout | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const isRegisteringRef = useRef<boolean>(false);
  const landingInflightRef = useRef<Promise<void> | null>(null);
  const registeredBrandRef = useRef<string>("");
  const brandsFetchedRef = useRef<boolean>(false);
  const [isBrandResolved, setIsBrandResolved] = useState<boolean>(false);
  const [isLandingComplete, setIsLandingComplete] = useState<boolean>(false);
  const visitorIdRef = useRef<string>(visitorId);
  visitorIdRef.current = visitorId;
  const notifiedMsgIdsRef = useRef<Set<string>>(new Set());
  const seenMsgIdsRef = useRef<Set<string>>(new Set());
  const isWidgetOpenRef = useRef<boolean>(!isEmbedded);
  const [pokeNotice, setPokeNotice] = useState<string | null>(null);

  // Online Voice Call (WebRTC) State & Refs
  const [visitorCall, setVisitorCall] = useState<VisitorVoiceCallState | null>(null);
  const [callStatusError, setCallStatusError] = useState<string | null>(null);
  const [visitorMicLevel, setVisitorMicLevel] = useState<number>(0);
  const [visitorRemoteLevel, setVisitorRemoteLevel] = useState<number>(0);
  const visitorCallRef = useRef<VisitorVoiceCallState | null>(null);
  visitorCallRef.current = visitorCall;
  const activeBrandNameRef = useRef<string>(activeBrand.name);
  activeBrandNameRef.current = activeBrand.name;
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const durationTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const stopRingtoneRef = useRef<(() => void) | null>(null);
  const stopLocalMeterRef = useRef<(() => void) | null>(null);
  const stopRemoteMeterRef = useRef<(() => void) | null>(null);
  const handleCallSignalRef = useRef<(data: any) => void>(() => {});

  const notifyParentOfRepMessage = (msg: PublicMessage) => {
    if (!msg?.id || notifiedMsgIdsRef.current.has(msg.id)) return;
    notifiedMsgIdsRef.current.add(msg.id);

    playNewMessageAlert();
    try {
      if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
        navigator.vibrate([180, 70, 180]);
      }
    } catch {}

    if (typeof window !== "undefined" && window.parent !== window) {
      const preview =
        (msg.content || "").trim() ||
        msg.fileAttachment?.selectionMenu?.question ||
        (msg.fileAttachment?.fileName ? `Attachment: ${msg.fileAttachment.fileName}` : "") ||
        "Sent you a message";
      try {
        window.parent.postMessage(
          {
            type: "omniflow:rep_message",
            messageId: msg.id,
            senderName: msg.senderName || activeBrandNameRef.current || "Publishing Specialist",
            content: preview,
          },
          "*"
        );
      } catch {}
    }
  };

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleParentMsg = (event: MessageEvent) => {
      if (event.data?.type === "omniflow:widget_state") {
        isWidgetOpenRef.current = Boolean(event.data.isOpen);
        if (event.data.isOpen) {
          setTimeout(() => {
            messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
          }, 80);
        }
      }
    };
    window.addEventListener("message", handleParentMsg);
    return () => window.removeEventListener("message", handleParentMsg);
  }, []);

  // Auto-scroll on new message
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  // 1. Fetch Brand Details from Database (using lightweight endpoint and guarded against re-fetches)
  useEffect(() => {
    if (brandsFetchedRef.current) return;
    brandsFetchedRef.current = true;

    const tenantQ = tenantSlug ? `&tenant=${encodeURIComponent(tenantSlug)}` : "";
    fetch(`/api/brands?light=true${tenantQ}`)
      .then((res) => res.json())
      .then((data) => {
        if (data?.success && Array.isArray(data.brands) && data.brands.length > 0) {
          const match =
            data.brands.find(
              (b: any) =>
                b.id === selectedBrandId ||
                b.name.toLowerCase() === selectedBrandId.toLowerCase()
            ) || data.brands[0];

          if (match) {
            setActiveBrand({
              id: match.id,
              name: match.name,
              primaryColor: match.primaryColor || "#4f46e5",
              defaultDomain: match.defaultDomain || "",
              officialSupportEmail: match.officialSupportEmail || "",
              officialPhoneDid: match.officialPhoneDid || "",
              tagline: match.tagline || "",
            });
            setSelectedBrandId((prev) => (!prev || prev !== match.id ? match.id : prev));
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        setIsBrandResolved(true);
      });
  }, [selectedBrandId, tenantSlug]);

  // Update document title with brand name
  useEffect(() => {
    if (activeBrand.name && typeof document !== "undefined") {
      document.title = `${activeBrand.name} | Live Publishing Consultation`;
    }
  }, [activeBrand.name]);

  // 2. Register Visitor Landing Immediately (strictly once per resolved brand)
  useEffect(() => {
    if (!isBrandResolved) return;

    const registerLanding = async () => {
      if (landingInflightRef.current) {
        await landingInflightRef.current;
        return;
      }

      const urlParams = new URLSearchParams(
        typeof window !== "undefined" ? window.location.search : ""
      );
      const queryBrandId = urlParams.get("brandId");
      const effectiveBrandId = selectedBrandId || activeBrand.id || queryBrandId || "";
      if (!effectiveBrandId || effectiveBrandId === "brand-default") return;

      const storedContact = getStoredContactInfo(effectiveBrandId);
      const currentSavedId =
        visitorIdRef.current ||
        getStoredVisitorId(effectiveBrandId) ||
        (queryBrandId && queryBrandId !== effectiveBrandId ? getStoredVisitorId(queryBrandId) : "");

      // Deduplication guard
      if (isRegisteringRef.current) return;
      if (registeredBrandRef.current === effectiveBrandId && currentSavedId) {
        const isVisibleNow = typeof document === "undefined" || !document.hidden;
        // Touch presence on the server cleanly respecting tab visibility
        fetch(
          `/api/public/chat?visitorId=${encodeURIComponent(currentSavedId)}&brandId=${encodeURIComponent(effectiveBrandId)}&tabFocused=${isVisibleNow ? "1" : "0"}${tenantSlug ? `&tenant=${encodeURIComponent(tenantSlug)}` : ""}`
        ).catch(() => {});
        return;
      }

      const runRegistration = async () => {
        try {
          isRegisteringRef.current = true;
          registeredBrandRef.current = effectiveBrandId;
          const clientVisitorToken = getOrCreateClientVisitorToken(effectiveBrandId);

          const res = await fetch(
            `/api/public/chat${tenantSlug ? `?tenant=${encodeURIComponent(tenantSlug)}` : ""}`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                visitorId: currentSavedId || undefined,
                clientVisitorToken: clientVisitorToken || undefined,
                brandId: effectiveBrandId,
                authorName: storedContact.name || undefined,
                email: storedContact.email || undefined,
                phone: storedContact.phone || undefined,
                currentUrl: "/chat",
                currentSection: "Direct Live Consultation",
                referralSource: "Brand Chat Portal",
              }),
            }
          );

          const data = await res.json();
          if (data.isBlocked) {
            setIsBlocked(true);
            if (data.blockedMessage) setBlockedMessage(data.blockedMessage);
            return;
          }
          if (data.isOffline) {
            setIsOffline(true);
            if (data.offlineFormHeadline) setOfflineHeadline(data.offlineFormHeadline);
            if (data.offlineFormSubheadline) setOfflineSubheadline(data.offlineFormSubheadline);
          }
          if (data.success && data.visitorId) {
            setVisitorId(data.visitorId);
            visitorIdRef.current = data.visitorId;
            persistVisitorId(data.visitorId, effectiveBrandId);
            if (queryBrandId && queryBrandId !== effectiveBrandId) {
              persistVisitorId(data.visitorId, queryBrandId);
            }

            if (data.visitor?.authorName && !data.visitor.authorName.startsWith("Visitor #")) {
              persistContactInfo(
                data.visitor.authorName,
                data.visitor.email,
                data.visitor.phone,
                effectiveBrandId
              );
            }
            if (Array.isArray(data.messages)) {
              data.messages.forEach((m: PublicMessage) => {
                if (m.id) {
                  seenMsgIdsRef.current.add(m.id);
                  notifiedMsgIdsRef.current.add(m.id);
                }
              });
              setMessages(data.messages);
            }
            setReferenceNumber(data.visitor?.referenceNumber || data.referenceNumber || null);
            setAssignedRep(data.visitor?.assignedRepName || null);
          }
        } catch (err) {
          console.error("Visitor landing failed:", err);
        } finally {
          isRegisteringRef.current = false;
          setIsLandingComplete(true);
        }
      };

      const promise = runRegistration().finally(() => {
        if (landingInflightRef.current === promise) {
          landingInflightRef.current = null;
        }
      });
      landingInflightRef.current = promise;
      await promise;
    };

    registerLanding();
  }, [isBrandResolved, selectedBrandId, activeBrand.id, tenantSlug]);

  // 3. Poll for bidirectional messages (respects tab visibility to prevent background lag)
  useEffect(() => {
    if (!visitorId || isBlocked || !isLandingComplete) return;

    // Unlock customer browser audio on first gesture so incoming rep messages chime cleanly
    initAudioUnlock();

    let isPolling = false;
    const knownMsgIds = new Set<string>();
    let isFirstPoll = true;

    const fetchMessages = async () => {
      if (isPolling) return;
      isPolling = true;
      try {
        const pollBrand = selectedBrandId || activeBrand.id;
        const isVisibleNow = typeof document === "undefined" || !document.hidden;
        const res = await fetch(`/api/public/chat?visitorId=${encodeURIComponent(visitorId)}${pollBrand && pollBrand !== "brand-default" ? `&brandId=${encodeURIComponent(pollBrand)}` : ""}&tabFocused=${isVisibleNow ? "1" : "0"}${tenantSlug ? `&tenant=${encodeURIComponent(tenantSlug)}` : ""}`);
        if (!res.ok) return;
        const data = await res.json();
        if (data.isBlocked) {
          setIsBlocked(true);
          if (data.blockedMessage) setBlockedMessage(data.blockedMessage);
          return;
        }
        if (data.success) {
          const msgs: PublicMessage[] = data.messages || [];
          if (isFirstPoll) {
            msgs.forEach((m) => {
              if (m.id) {
                knownMsgIds.add(m.id);
                seenMsgIdsRef.current.add(m.id);
                notifiedMsgIdsRef.current.add(m.id);
              }
            });
            isFirstPoll = false;
          } else {
            msgs.forEach((m) => {
              if (m.id && !knownMsgIds.has(m.id)) {
                knownMsgIds.add(m.id);
                seenMsgIdsRef.current.add(m.id);
                if (m.senderType !== "author" && m.senderType !== "system") {
                  notifyParentOfRepMessage(m);
                }
              }
            });
          }
          setMessages(msgs);
          if (data.visitor?.referenceNumber) {
            setReferenceNumber(data.visitor.referenceNumber);
          }
          if (data.visitor?.assignedRepName) {
            setAssignedRep(data.visitor.assignedRepName);
          } else {
            setAssignedRep(null);
          }
          if (data.repTyping) {
            setRepTyping(data.repTyping);
          }
          if (data.visitor?.csatRating) {
            setCsatSubmitted(true);
          }
        }
      } catch (err) {
        console.error("Failed to poll chat messages:", err);
      } finally {
        isPolling = false;
      }
    };

    fetchMessages();

    const interval = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      fetchMessages();
    }, 30000);

    let lastReportedVisible: boolean | null =
      typeof document !== "undefined" ? !document.hidden : true;

    const sendTabState = (isVisible: boolean) => {
      const vId = visitorIdRef.current;
      if (!vId) return;

      // 1. Emit instant WebSocket tab state event to sales reps
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        try {
          wsRef.current.send(
            JSON.stringify({
              type: "visitor:tab_state",
              room: `visitor_${vId}`,
              payload: {
                visitorId: vId,
                isTabFocused: isVisible,
              },
            })
          );
        } catch {}
      }

      // 2. Persist presence & log clean tab switch/return event when visibility changed
      fetch(`/api/public/chat${tenantSlug ? `?tenant=${encodeURIComponent(tenantSlug)}` : ""}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "tab_state",
          visitorId: vId,
          isTabFocused: isVisible,
        }),
      }).catch(() => {});

      if (isVisible) {
        fetchMessages();
      }
    };

    const handleVisibility = () => {
      const isVisible = typeof document !== "undefined" && !document.hidden;
      if (lastReportedVisible === isVisible) return;
      lastReportedVisible = isVisible;
      sendTabState(isVisible);
    };

    const handleFocus = () => {
      if (typeof document !== "undefined" && document.hidden) return;
      if (lastReportedVisible === false) {
        lastReportedVisible = true;
        sendTabState(true);
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("focus", handleFocus);

    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("focus", handleFocus);
    };
  }, [visitorId, isBlocked, isLandingComplete]);

  // Real-time WebSocket connection for instant visitor chat delivery
  useEffect(() => {
    if (!visitorId || isBlocked || !isLandingComplete) return;

    let ws: WebSocket | null = null;
    let reconnectTimer: NodeJS.Timeout | null = null;
    let isDisposed = false;

    const connectWs = () => {
      if (typeof window === "undefined" || isDisposed) return;
      try {
        const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
        const isVisible = typeof document !== "undefined" && !document.hidden;
        const tenantParam = tenantSlug ? `&tenant=${encodeURIComponent(tenantSlug)}` : "";
        const wsUrl = `${protocol}//${window.location.host}/api/ws?role=visitor&visitorId=${encodeURIComponent(visitorId)}&room=visitor_${encodeURIComponent(visitorId)}&tabFocused=${isVisible ? "1" : "0"}${tenantParam}`;
        ws = new WebSocket(wsUrl);
        wsRef.current = ws;

        ws.onopen = () => {
          ws?.send(JSON.stringify({ type: "join_room", room: `visitor_${visitorId}` }));
          const isVisible = typeof document !== "undefined" && !document.hidden;
          ws?.send(
            JSON.stringify({
              type: "visitor:tab_state",
              room: `visitor_${visitorId}`,
              payload: {
                visitorId,
                isTabFocused: isVisible,
              },
            })
          );
        };

        ws.onmessage = (event) => {
          try {
            const data = JSON.parse(event.data);
            if (!data) return;

            // 1. Instant incoming chat message from sales rep
            if (data.type === "chat:message" && data.payload) {
              const newMsg = data.payload;
              const formattedNew: PublicMessage = {
                id: newMsg.id,
                senderType: newMsg.senderType,
                senderName: newMsg.senderName,
                content: newMsg.content,
                timestamp: newMsg.timestamp || "Just now",
                fileAttachment: newMsg.fileAttachment,
              };
              const isNewMessage = !newMsg.id || !seenMsgIdsRef.current.has(newMsg.id);
              if (newMsg.id) {
                seenMsgIdsRef.current.add(newMsg.id);
              }
              setMessages((prev) =>
                prev.some((m) => m.id === newMsg.id) ? prev : [...prev, formattedNew]
              );
              if (
                isNewMessage &&
                newMsg.senderType !== "author" &&
                newMsg.senderType !== "system"
              ) {
                notifyParentOfRepMessage(formattedNew);
              }
              setRepTyping({ isTyping: false });
            }

            // 1b. Proactive Rep Poke / Attention Nudge
            if (data.type === "chat:poke" && data.payload) {
              const senderName =
                data.payload.senderName || activeBrandNameRef.current || "Publishing Specialist";
              const pokeText =
                data.payload.message || "Your publishing consultant is online and ready to assist you.";
              playNewMessageAlert();
              try {
                if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
                  navigator.vibrate([220, 80, 220, 80, 220]);
                }
              } catch {}
              setPokeNotice(`${senderName}: ${pokeText}`);
              setTimeout(() => setPokeNotice(null), 5000);
              if (typeof window !== "undefined" && window.parent !== window) {
                try {
                  window.parent.postMessage(
                    {
                      type: "omniflow:poke_visitor",
                      senderName,
                      content: pokeText,
                      autoOpen: data.payload.autoOpen !== false,
                    },
                    "*"
                  );
                } catch {}
              }
            }

            // 2. Real-time typing status from sales rep
            if (data.type === "chat:typing" && data.payload) {
              if (data.payload.senderType === "rep") {
                setRepTyping({
                  isTyping: Boolean(data.payload.isTyping),
                  repName: data.payload.senderName || "Specialist",
                });
              }
            }

            // 3. WebRTC Online Voice Call Signaling
            if (typeof data.type === "string" && data.type.startsWith("call:")) {
              handleCallSignalRef.current(data);
            }
          } catch {}
        };

        ws.onclose = () => {
          if (wsRef.current === ws) wsRef.current = null;
          if (!isDisposed) {
            reconnectTimer = setTimeout(connectWs, 3000);
          }
        };
      } catch (err) {
        console.error("Visitor WebSocket connection error:", err);
      }
    };

    connectWs();

    return () => {
      isDisposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [visitorId, isBlocked, isLandingComplete]);

  // 3b. Immediate page exit beacon + active voice call teardown
  useEffect(() => {
    const handleLeave = () => {
      const vId = visitorIdRef.current;
      const active = visitorCallRef.current;
      if (active && wsRef.current && wsRef.current.readyState === WebSocket.OPEN && vId) {
        try {
          wsRef.current.send(
            JSON.stringify({
              type: "call:end",
              room: `visitor_${vId}`,
              payload: {
                callId: active.callId,
                visitorId: vId,
                senderType: "visitor",
                reason: "visitor_disconnected",
              },
            })
          );
        } catch {}
      }
      if (!vId) return;
      const payload = JSON.stringify({ action: "leave_page", visitorId: vId });
      const leaveUrl = `/api/public/chat${tenantSlug ? `?tenant=${encodeURIComponent(tenantSlug)}` : ""}`;
      if (typeof navigator !== "undefined" && navigator.sendBeacon) {
        const blob = new Blob([payload], { type: "application/json" });
        navigator.sendBeacon(leaveUrl, blob);
      } else {
        fetch(leaveUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: payload,
          keepalive: true,
        }).catch(() => {});
      }
    };

    window.addEventListener("pagehide", handleLeave);
    window.addEventListener("beforeunload", handleLeave);
    return () => {
      window.removeEventListener("pagehide", handleLeave);
      window.removeEventListener("beforeunload", handleLeave);
    };
  }, []);

  // 3c. WebRTC Voice Call Handlers & Hardware Cleanup
  const stopCallAudioTimersAndStreams = (clearState = true) => {
    try {
      stopRingtoneRef.current?.();
    } catch {}
    stopRingtoneRef.current = null;
    stopCallTones();

    if (durationTimerRef.current) {
      clearInterval(durationTimerRef.current);
      durationTimerRef.current = null;
    }

    try {
      stopLocalMeterRef.current?.();
    } catch {}
    stopLocalMeterRef.current = null;

    try {
      stopRemoteMeterRef.current?.();
    } catch {}
    stopRemoteMeterRef.current = null;

    setVisitorMicLevel(0);
    setVisitorRemoteLevel(0);

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {}
      });
      localStreamRef.current = null;
    }

    if (remoteStreamRef.current) {
      remoteStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {}
      });
      remoteStreamRef.current = null;
    }

    if (remoteAudioRef.current) {
      try {
        remoteAudioRef.current.pause();
        remoteAudioRef.current.srcObject = null;
      } catch {}
    }

    if (pcRef.current) {
      try {
        pcRef.current.onicecandidate = null;
        pcRef.current.ontrack = null;
        pcRef.current.onconnectionstatechange = null;
        pcRef.current.close();
      } catch {}
      pcRef.current = null;
    }

    pendingIceRef.current = [];

    if (typeof document !== "undefined") {
      document.title = `${activeBrandNameRef.current} | Live Publishing Consultation`;
    }

    if (clearState) {
      visitorCallRef.current = null;
      setVisitorCall(null);
    }
  };

  useEffect(() => {
    return () => {
      stopCallAudioTimersAndStreams(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sendVisitorCallSignal = (type: string, payload: Record<string, any>) => {
    const vId = visitorIdRef.current;
    if (!vId || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return false;
    try {
      wsRef.current.send(
        JSON.stringify({
          type,
          room: `visitor_${vId}`,
          payload: {
            ...payload,
            visitorId: vId,
          },
        })
      );
      return true;
    } catch {
      return false;
    }
  };

  const startCallDurationCounter = (callId: string) => {
    if (durationTimerRef.current) return;
    durationTimerRef.current = setInterval(() => {
      setVisitorCall((prev) =>
        prev && prev.callId === callId
          ? { ...prev, status: "connected", durationSeconds: prev.durationSeconds + 1 }
          : prev
      );
    }, 1000);
  };

  handleCallSignalRef.current = async (data: any) => {
    const payload = data?.payload || {};
    const incomingCallId = payload.callId as string | undefined;
    if (!incomingCallId) return;

    if (data.type === "call:invite") {
      if (visitorCallRef.current && visitorCallRef.current.callId !== incomingCallId) {
        return;
      }
      stopCallAudioTimersAndStreams(false);
      setCallStatusError(null);
      const nextCall: VisitorVoiceCallState = {
        callId: incomingCallId,
        callerName: payload.callerPersona || payload.callerName || assignedRep || "Publishing Specialist",
        status: "ringing",
        isMuted: false,
        remoteMuted: false,
        durationSeconds: 0,
      };
      visitorCallRef.current = nextCall;
      setVisitorCall(nextCall);
      stopRingtoneRef.current = startIncomingCallRingtone();

      if (typeof document !== "undefined") {
        document.title = `📞 Incoming Voice Call — ${activeBrandNameRef.current}`;
      }
      if (typeof window !== "undefined" && window.parent !== window) {
        try {
          window.parent.postMessage({ type: "omniflow:incoming_call", callId: incomingCallId }, "*");
        } catch {}
      }
      return;
    }

    const active = visitorCallRef.current;
    if (!active || active.callId !== incomingCallId) return;

    if (data.type === "call:offer" && payload.sdp && pcRef.current) {
      try {
        await pcRef.current.setRemoteDescription(new RTCSessionDescription(payload.sdp));
        await flushIceCandidateQueue(pcRef.current, pendingIceRef.current);
        const answer = await pcRef.current.createAnswer();
        await pcRef.current.setLocalDescription(answer);
        sendVisitorCallSignal("call:answer", {
          callId: incomingCallId,
          sdp: pcRef.current.localDescription,
        });
      } catch (err) {
        console.error("Failed handling voice call offer:", err);
        sendVisitorCallSignal("call:end", {
          callId: incomingCallId,
          senderType: "visitor",
          reason: "sdp_error",
        });
        stopCallAudioTimersAndStreams(true);
        setCallStatusError("Unable to establish voice audio link. Please try again.");
      }
      return;
    }

    if (data.type === "call:ice" && (!payload.senderType || payload.senderType === "rep") && payload.candidate) {
      await addBufferedIceCandidate(pcRef.current, pendingIceRef.current, payload.candidate);
      return;
    }

    if (data.type === "call:mute_state" && (!payload.senderType || payload.senderType === "rep")) {
      const mutedFlag = payload.muted ?? payload.isMuted;
      setVisitorCall((prev) =>
        prev && prev.callId === incomingCallId
          ? { ...prev, remoteMuted: Boolean(mutedFlag) }
          : prev
      );
      return;
    }

    if (data.type === "call:taken") {
      stopCallAudioTimersAndStreams(true);
      setCallStatusError("Voice call was answered in another open tab.");
      return;
    }

    if (data.type === "call:end") {
      const reason = payload.reason as string | undefined;
      stopCallAudioTimersAndStreams(true);
      if (reason === "rep_disconnected") {
        setCallStatusError("Call ended because the specialist disconnected.");
      } else if (reason === "no_answer") {
        setCallStatusError("Missed voice call from specialist.");
      } else if (reason === "connection_failed") {
        setCallStatusError("Voice connection dropped. Please check your network.");
      }
    }
  };

  const handleAcceptVoiceCall = async () => {
    const active = visitorCallRef.current;
    if (!active) return;

    try {
      stopRingtoneRef.current?.();
    } catch {}
    stopRingtoneRef.current = null;
    stopCallTones();
    unlockAudioManually();
    setCallStatusError(null);

    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      stopCallAudioTimersAndStreams(true);
      setCallStatusError("Connection to chat server was lost. Refresh and try again.");
      return;
    }

    const callId = active.callId;
    const micResult = await requestMicrophoneStream();
    if (!micResult.stream) {
      sendVisitorCallSignal("call:decline", {
        callId,
        reason: micResult.errorCode === "not_found" ? "no_microphone" : "mic_denied",
      });
      stopCallAudioTimersAndStreams(true);
      setCallStatusError(micResult.error || "Microphone permission is required to answer.");
      return;
    }

    // Abort cleanly if the call was cancelled while waiting on the browser mic prompt
    if (!visitorCallRef.current || visitorCallRef.current.callId !== callId) {
      micResult.stream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {}
      });
      return;
    }

    localStreamRef.current = micResult.stream;
    stopLocalMeterRef.current = createAudioLevelMonitor(micResult.stream, setVisitorMicLevel);

    setVisitorCall((prev) =>
      prev && prev.callId === callId ? { ...prev, status: "connecting" } : prev
    );

    try {
      const iceServers = await fetchIceServers(visitorIdRef.current || undefined, tenantSlug || undefined);
      if (!visitorCallRef.current || visitorCallRef.current.callId !== callId) {
        stopCallAudioTimersAndStreams(true);
        return;
      }

      const pc = new RTCPeerConnection({ iceServers });
      pcRef.current = pc;

      micResult.stream.getAudioTracks().forEach((track) => {
        pc.addTrack(track, micResult.stream!);
      });

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          sendVisitorCallSignal("call:ice", {
            callId,
            senderType: "visitor",
            candidate: event.candidate.toJSON ? event.candidate.toJSON() : event.candidate,
          });
        }
      };

      pc.ontrack = (event) => {
        const stream = event.streams?.[0] || new MediaStream([event.track]);
        remoteStreamRef.current = stream;
        if (remoteAudioRef.current) {
          remoteAudioRef.current.srcObject = stream;
          remoteAudioRef.current.play().catch(() => {});
        }
        try {
          stopRemoteMeterRef.current?.();
        } catch {}
        stopRemoteMeterRef.current = createAudioLevelMonitor(stream, setVisitorRemoteLevel);
        setVisitorCall((prev) =>
          prev && prev.callId === callId ? { ...prev, status: "connected" } : prev
        );
        startCallDurationCounter(callId);
      };

      pc.onconnectionstatechange = () => {
        const st = pc.connectionState;
        if (st === "connected") {
          setVisitorCall((prev) =>
            prev && prev.callId === callId ? { ...prev, status: "connected" } : prev
          );
          startCallDurationCounter(callId);
        } else if (st === "failed") {
          sendVisitorCallSignal("call:end", {
            callId,
            senderType: "visitor",
            reason: "connection_failed",
          });
          stopCallAudioTimersAndStreams(true);
          setCallStatusError("Voice connection failed. Check network or firewall.");
        }
      };

      const sent = sendVisitorCallSignal("call:accept", { callId });
      if (!sent) {
        stopCallAudioTimersAndStreams(true);
        setCallStatusError("Could not confirm call acceptance with server.");
      }
    } catch (err) {
      console.error("Error accepting voice call:", err);
      sendVisitorCallSignal("call:end", {
        callId,
        senderType: "visitor",
        reason: "webrtc_init_failed",
      });
      stopCallAudioTimersAndStreams(true);
      setCallStatusError("Failed to initialize voice call audio.");
    }
  };

  const handleDeclineVoiceCall = () => {
    const active = visitorCallRef.current;
    if (!active) return;
    sendVisitorCallSignal("call:decline", {
      callId: active.callId,
      reason: "declined",
    });
    stopCallAudioTimersAndStreams(true);
  };

  const handleToggleVisitorMute = () => {
    const active = visitorCallRef.current;
    if (!active || !localStreamRef.current) return;
    const nextMuted = !active.isMuted;
    localStreamRef.current.getAudioTracks().forEach((track) => {
      track.enabled = !nextMuted;
    });
    setVisitorCall((prev) =>
      prev && prev.callId === active.callId ? { ...prev, isMuted: nextMuted } : prev
    );
    sendVisitorCallSignal("call:mute_state", {
      callId: active.callId,
      senderType: "visitor",
      muted: nextMuted,
      isMuted: nextMuted,
    });
  };

  const handleEndVisitorCall = () => {
    const active = visitorCallRef.current;
    if (!active) return;
    sendVisitorCallSignal("call:end", {
      callId: active.callId,
      senderType: "visitor",
      reason: "hangup",
    });
    stopCallAudioTimersAndStreams(true);
  };

  // 4. Live Debounced + WebSocket Sneak Peek Emitting
  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setInputText(val);

    if (typingTimerRef.current) {
      clearTimeout(typingTimerRef.current);
    }

    if (visitorId) {
      const trimmed = val.trim();
      // Instant WebSocket sneak peek broadcast when socket is connected
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        try {
          wsRef.current.send(JSON.stringify({
            type: "chat:typing",
            room: `visitor_${visitorId}`,
            payload: {
              visitorId,
              senderType: "author",
              typingText: trimmed || null,
              isTyping: Boolean(trimmed),
            },
          }));
        } catch {}
      }

      typingTimerRef.current = setTimeout(async () => {
        try {
          await fetch(`/api/public/chat${tenantSlug ? `?tenant=${encodeURIComponent(tenantSlug)}` : ""}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "typing",
              visitorId,
              typingText: trimmed || null,
            }),
          });
        } catch {}
      }, 220);
    }
  };

  // 5. Send Message to Sales Desk
  const sendMessageContent = async (text: string, attachment?: ChatFileAttachment) => {
    if (!text.trim() || !visitorId || isSending) return;

    setIsSending(true);

    // Reset typing sneak peek
    try {
      fetch(`/api/public/chat${tenantSlug ? `?tenant=${encodeURIComponent(tenantSlug)}` : ""}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "typing", visitorId, typingText: null }),
      }).catch(() => {});
    } catch {}

    try {
      const res = await fetch(`/api/public/chat${tenantSlug ? `?tenant=${encodeURIComponent(tenantSlug)}` : ""}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          visitorId,
          brandId: selectedBrandId || activeBrand.id,
          message: text.trim(),
          fileAttachment: attachment,
          currentUrl: "/chat",
          currentSection: "Direct Live Consultation",
        }),
      });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        setCallStatusError(await extractApiErrorMessage(res, "Message could not be delivered. Please try again.", data));
        return;
      }
      if (data.message) {
        setMessages((prev) => {
          if (prev.some((m) => m.id === data.message.id)) return prev;
          return [...prev, data.message];
        });
        if (data.visitor?.assignedRepName) {
          setAssignedRep(data.visitor.assignedRepName);
        }
      }
    } catch (err) {
      console.error("Failed to send message:", err);
      setCallStatusError(getFriendlyErrorMessage(err, "Unable to send your message. Please check your connection."));
    } finally {
      setIsSending(false);
    }
  };

  const handleSendMessage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim()) return;
    const text = inputText;
    setInputText("");
    sendMessageContent(text);
  };

  // Quick conversation starter chips
  const handleQuickPrompt = (promptText: string) => {
    sendMessageContent(promptText);
  };

  // 6. Handle Offline Inquiry Submission
  const handleSubmitOfflineInquiry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!offlineInquiryText.trim()) return;

    try {
      const targetBrand = selectedBrandId || activeBrand.id;
      if (offlineName.trim() || offlineEmail.trim()) {
        persistContactInfo(offlineName, offlineEmail, undefined, targetBrand);
      }
      const res = await fetch(`/api/public/chat${tenantSlug ? `?tenant=${encodeURIComponent(tenantSlug)}` : ""}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "offline_inquiry",
          brandId: selectedBrandId || activeBrand.id,
          authorName: offlineName.trim() || "Visitor",
          email: offlineEmail.trim(),
          message: offlineInquiryText.trim(),
          currentUrl: "/chat",
        }),
      });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        setCallStatusError(await extractApiErrorMessage(res, "Unable to submit your inquiry. Please try again.", data));
        return;
      }
      setOfflineSubmitted(true);
    } catch (err) {
      console.error("Offline inquiry failed:", err);
      setCallStatusError(getFriendlyErrorMessage(err, "Unable to submit your inquiry right now."));
    }
  };

  // 7. Handle CSAT Feedback
  const handleSubmitCsat = async () => {
    if (!visitorId) return;
    try {
      const res = await fetch(`/api/public/chat${tenantSlug ? `?tenant=${encodeURIComponent(tenantSlug)}` : ""}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "csat",
          visitorId,
          csatRating,
          csatComment,
        }),
      });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        setCallStatusError(await extractApiErrorMessage(res, "Could not save your rating. Please try again.", data));
        return;
      }
      setCsatSubmitted(true);
      setShowCsatModal(false);
    } catch (err) {
      console.error("CSAT submission failed:", err);
      setCallStatusError(getFriendlyErrorMessage(err, "Could not save your rating right now."));
    }
  };

  // 8. Handle Email Transcript
  const handleEmailTranscript = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!visitorId || !transcriptEmail.trim()) return;

    persistContactInfo(undefined, transcriptEmail, undefined, selectedBrandId || activeBrand.id);
    setIsEmailingTranscript(true);
    try {
      const res = await fetch(`/api/public/chat${tenantSlug ? `?tenant=${encodeURIComponent(tenantSlug)}` : ""}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "email_transcript",
          visitorId,
          email: transcriptEmail.trim(),
        }),
      });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        setCallStatusError(await extractApiErrorMessage(res, "Could not email transcript. Please verify your email and try again.", data));
        return;
      }
      setEmailTranscriptSuccess(data.emailedTo || transcriptEmail);
      setShowEmailModal(false);
      setTimeout(() => setEmailTranscriptSuccess(null), 6000);
    } catch (err) {
      console.error("Failed to email transcript:", err);
      setCallStatusError(getFriendlyErrorMessage(err, "Unable to email transcript right now."));
    } finally {
      setIsEmailingTranscript(false);
    }
  };

  const brandThemeColor = activeBrand.primaryColor || "#4f46e5";

  // Prompt suggestions for authors
  const quickPrompts = [
    "📚 I have a completed manuscript ready to publish",
    "✍️ Tell me about ghostwriting packages",
    "💰 What are your publishing royalties & distribution costs?",
    "🚀 How do you get books into Amazon and Barnes & Noble?",
  ];

  // Bulletproof deduplication for rendered messages
  const deduplicatedMessages = useMemo(() => {
    const list = Array.isArray(messages) ? messages : [];
    const seen = new Set<string>();
    const result: PublicMessage[] = [];
    for (const m of list) {
      if (m.id) {
        if (seen.has(m.id)) continue;
        seen.add(m.id);
      }
      const prev = result[result.length - 1];
      if (
        prev &&
        m.senderType === "system" &&
        prev.senderType === "system" &&
        m.content?.trim().toLowerCase() === prev.content?.trim().toLowerCase()
      ) {
        continue;
      }
      result.push(m);
    }
    return result;
  }, [messages]);

  const submittedSelectionByMenuId = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const m of deduplicatedMessages) {
      const resp = m.fileAttachment?.selectionResponse;
      if (m.fileAttachment?.cardType === "selection_response" && resp?.menuId && Array.isArray(resp.selectedOptions)) {
        map.set(resp.menuId, resp.selectedOptions);
      }
    }
    return map;
  }, [deduplicatedMessages]);

  const handleSubmitSelectionResponse = async (params: {
    menuId: string;
    question: string;
    selectedOptions: string[];
  }) => {
    const { attachment, fallbackText } = buildSelectionResponseAttachment(params);
    await sendMessageContent(fallbackText, attachment);
  };

  return (
    <div
      className={
        isEmbedded
          ? "h-[100dvh] w-full bg-white text-slate-900 flex flex-col overflow-hidden p-0 m-0"
          : "h-[100dvh] w-full bg-gradient-to-br from-slate-950 via-slate-900 to-slate-950 text-slate-100 flex flex-col items-center justify-center p-0 sm:p-4 md:p-6 overflow-hidden relative"
      }
    >
      {/* Decorative ambient lighting (standalone mode only) */}
      {!isEmbedded && (
        <>
          <div
            className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[650px] h-[350px] blur-[140px] rounded-full pointer-events-none opacity-20"
            style={{ backgroundColor: brandThemeColor }}
          />
          <div className="absolute bottom-10 left-10 w-72 h-72 bg-sky-500/10 blur-[100px] rounded-full pointer-events-none" />
        </>
      )}

      {/* Main Chat Portal Container */}
      <div
        className={
          isEmbedded
            ? "flex-1 flex flex-col h-full w-full min-h-0 overflow-hidden"
            : "relative z-10 w-full max-w-2xl h-full sm:h-[90dvh] sm:max-h-[760px] bg-white text-slate-900 sm:rounded-3xl shadow-2xl border border-slate-800/30 sm:border-slate-800/50 flex flex-col min-h-0 overflow-hidden"
        }
      >
        {/* Sleek Branded Header */}
        <div
          className="px-3 sm:px-5 py-2.5 sm:py-3.5 flex items-center justify-between gap-2 shrink-0 shadow-xs border-b border-white/10"
          style={{
            background: `linear-gradient(135deg, #0f172a 0%, #1e293b 100%)`,
          }}
        >
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            {/* Brand Logo / Initial Emblem */}
            <div className="relative shrink-0">
              <div
                className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl flex items-center justify-center text-white font-black text-xs sm:text-sm shadow-md ring-2 ring-white/10"
                style={{ backgroundColor: brandThemeColor }}
              >
                {activeBrand.name ? activeBrand.name.slice(0, 1).toUpperCase() : "P"}
              </div>
              <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-emerald-500 ring-2 ring-slate-900" />
            </div>

            {/* Brand Title & Desk Status */}
            <div className="min-w-0">
              <div className="flex items-center gap-1">
                <h2 className="font-extrabold text-xs sm:text-base text-white tracking-tight truncate">
                  {activeBrand.name}
                </h2>
                <CheckCircle2 className="w-3.5 h-3.5 text-sky-400 fill-sky-400/20 shrink-0" />
              </div>
              <p className="text-[10px] sm:text-[11px] text-slate-300 flex items-center gap-1.5 truncate mt-0.5">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                <span className="truncate">
                  {assignedRep
                    ? `With ${assignedRep}`
                    : "Publishing Desk"}
                </span>
                <span className="hidden sm:inline text-slate-500">•</span>
                <span className="hidden sm:inline text-slate-400 text-[10px]">Online</span>
              </p>
            </div>
          </div>

          {/* Header Action Tools */}
          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            {/* Reference Ticket Badge */}
            {referenceNumber && (
              <button
                type="button"
                onClick={() => {
                  if (navigator.clipboard) {
                    navigator.clipboard.writeText(referenceNumber);
                    setCopiedRef(true);
                    setTimeout(() => setCopiedRef(false), 2000);
                  }
                }}
                title="Click to copy your Consultation Ticket Reference"
                className="hidden sm:flex px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-slate-200 border border-white/15 text-xs font-mono font-bold transition items-center gap-1 cursor-pointer"
              >
                <span>{referenceNumber}</span>
                {copiedRef ? (
                  <Check className="w-3 h-3 text-emerald-400" />
                ) : (
                  <Copy className="w-3 h-3 text-slate-400" />
                )}
              </button>
            )}

            {/* Email Transcript Action */}
            <button
              type="button"
              onClick={() => setShowEmailModal(true)}
              title="Email me this consultation transcript"
              className="p-1.5 sm:p-2 rounded-lg sm:rounded-xl bg-white/10 hover:bg-white/15 text-slate-300 hover:text-white transition cursor-pointer"
            >
              <Mail className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </button>

            {/* CSAT Survey Action */}
            <button
              type="button"
              onClick={() => setShowCsatModal(true)}
              title="Rate this consultation"
              className="p-1.5 sm:p-2 rounded-lg sm:rounded-xl bg-white/10 hover:bg-white/15 text-yellow-400 transition cursor-pointer"
            >
              <Star className="w-3.5 h-3.5 sm:w-4 sm:h-4 fill-yellow-400/30 text-yellow-400" />
            </button>

            {/* Embedded Close Action (Always visible in top-right) */}
            {isEmbedded && (
              <button
                type="button"
                aria-label="Close chat"
                title="Close chat"
                onClick={() => {
                  try {
                    window.parent.postMessage({ type: "omniflow:close_widget" }, "*");
                  } catch {}
                }}
                className="p-1.5 sm:p-2 rounded-lg sm:rounded-xl bg-white/15 hover:bg-rose-500/80 text-white transition cursor-pointer ml-0.5"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Status Alerts: Transcript Emailed Toast */}
        {emailTranscriptSuccess && (
          <div className="bg-emerald-50 border-b border-emerald-200 px-4 py-2 text-xs font-semibold text-emerald-900 flex items-center justify-between animate-in fade-in">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>Full chat transcript dispatched to {emailTranscriptSuccess}</span>
            </span>
            <button
              type="button"
              onClick={() => setEmailTranscriptSuccess(null)}
              className="text-emerald-700 hover:text-emerald-900"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Rep Attention Poke Banner */}
        {pokeNotice && (
          <div className="bg-indigo-600 text-white px-3.5 py-2 text-xs font-semibold flex items-center justify-between gap-2 animate-pulse shrink-0">
            <span className="flex items-center gap-2 truncate">
              <Sparkles className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              <span className="truncate">{pokeNotice}</span>
            </span>
            <button
              type="button"
              onClick={() => setPokeNotice(null)}
              className="text-white/80 hover:text-white shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Voice Call Notice / Error Banner */}
        {callStatusError && !visitorCall && (
          <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 text-xs font-semibold text-amber-900 flex items-center justify-between animate-in fade-in">
            <span className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>{callStatusError}</span>
            </span>
            <button
              type="button"
              onClick={() => setCallStatusError(null)}
              className="text-amber-700 hover:text-amber-900 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* INCOMING ONLINE VOICE CALL POPUP */}
        {visitorCall && visitorCall.status === "ringing" && (
          <div className="bg-gradient-to-r from-emerald-600 via-teal-600 to-emerald-700 text-white px-4 py-3.5 border-b border-emerald-500 shadow-lg animate-in fade-in">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-full bg-white/20 flex items-center justify-center shrink-0 animate-pulse">
                  <PhoneIncoming className="w-5 h-5 text-white" />
                </div>
                <div className="min-w-0">
                  <div className="text-[10px] font-black uppercase tracking-wider text-emerald-100">
                    Incoming Online Voice Call
                  </div>
                  <div className="text-sm font-extrabold truncate">
                    {visitorCall.callerName} is calling you
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleDeclineVoiceCall}
                  className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition shadow-sm flex items-center gap-1.5 cursor-pointer"
                >
                  <PhoneOff className="w-3.5 h-3.5" />
                  Decline
                </button>
                <button
                  type="button"
                  onClick={handleAcceptVoiceCall}
                  className="px-3.5 py-1.5 rounded-xl bg-white hover:bg-emerald-50 text-emerald-800 text-xs font-extrabold transition shadow-md flex items-center gap-1.5 cursor-pointer"
                >
                  <PhoneCall className="w-3.5 h-3.5" />
                  Answer Call
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ACTIVE / CONNECTING ONLINE VOICE CALL BAR */}
        {visitorCall && visitorCall.status !== "ringing" && (
          <div className="bg-slate-900 text-white px-4 py-2.5 border-b border-slate-700 flex flex-wrap items-center justify-between gap-2 animate-in fade-in">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 flex items-center justify-center shrink-0">
                <PhoneCall className={`w-4 h-4 ${visitorCall.status === "connecting" ? "animate-pulse" : ""}`} />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-extrabold truncate">
                    {visitorCall.callerName}
                  </span>
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                    {visitorCall.status === "connecting"
                      ? "Connecting..."
                      : formatCallDuration(visitorCall.durationSeconds)}
                  </span>
                  {visitorCall.remoteMuted && (
                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
                      Specialist muted
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-3 mt-1 text-[10px] text-slate-300">
                  <span className="flex items-center gap-1">
                    <Mic className="w-3 h-3 text-emerald-400" />
                    <span className="w-14 h-1.5 bg-slate-700 rounded-full overflow-hidden inline-block">
                      <span
                        className="block h-full bg-emerald-400 transition-all duration-75"
                        style={{ width: `${visitorCall.isMuted ? 0 : Math.min(100, Math.round(visitorMicLevel * 100))}%` }}
                      />
                    </span>
                  </span>
                  <span className="flex items-center gap-1">
                    <Volume2 className="w-3 h-3 text-sky-400" />
                    <span className="w-14 h-1.5 bg-slate-700 rounded-full overflow-hidden inline-block">
                      <span
                        className="block h-full bg-sky-400 transition-all duration-75"
                        style={{ width: `${Math.min(100, Math.round(visitorRemoteLevel * 100))}%` }}
                      />
                    </span>
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleToggleVisitorMute}
                className={`px-2.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                  visitorCall.isMuted
                    ? "bg-amber-500 hover:bg-amber-600 text-slate-950"
                    : "bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700"
                }`}
              >
                {visitorCall.isMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                {visitorCall.isMuted ? "Unmute" : "Mute"}
              </button>
              <button
                type="button"
                onClick={handleEndVisitorCall}
                className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
              >
                <PhoneOff className="w-3.5 h-3.5" />
                End Call
              </button>
            </div>
          </div>
        )}

        {/* RESTRICTED / BLACKLISTED STATE */}
        {isBlocked ? (
          <div className="flex-1 p-8 bg-slate-50 flex flex-col items-center justify-center text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center shadow-xs">
              <Shield className="w-7 h-7" />
            </div>
            <div className="space-y-1.5 max-w-sm">
              <h3 className="text-base font-black text-rose-900">Access Restricted</h3>
              <p className="text-xs text-rose-700 leading-relaxed font-medium">
                {blockedMessage ||
                  "Access to this chat desk is temporarily restricted by the editorial firewall."}
              </p>
            </div>
            <div className="text-[11px] font-mono text-rose-600 bg-rose-50 border border-rose-200 px-3 py-1.5 rounded-lg font-bold">
              Session Ref: {referenceNumber || "BANNED-SESSION"}
            </div>
          </div>
        ) : isOffline && !offlineSubmitted ? (
          /* OFFLINE DESK INQUIRY FORM */
          <div className="flex-1 p-6 bg-slate-50 overflow-y-auto flex flex-col justify-center max-w-md mx-auto text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-slate-200 text-slate-700 mx-auto flex items-center justify-center">
              <Clock className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h3 className="text-base font-black text-slate-900">{offlineHeadline}</h3>
              <p className="text-xs text-slate-600 leading-relaxed max-w-xs mx-auto">
                {offlineSubheadline}
              </p>
            </div>

            <form onSubmit={handleSubmitOfflineInquiry} className="space-y-3 text-left">
              <div>
                <label className="text-[11px] font-bold text-slate-700 block mb-1">
                  Your Full Name
                </label>
                <input
                  type="text"
                  required
                  value={offlineName}
                  onChange={(e) => setOfflineName(e.target.value)}
                  placeholder="e.g. Stephen King"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-base sm:text-xs focus:outline-none focus:ring-2 focus:ring-slate-500"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-700 block mb-1">
                  Email Address
                </label>
                <input
                  type="email"
                  required
                  value={offlineEmail}
                  onChange={(e) => setOfflineEmail(e.target.value)}
                  placeholder="author@example.com"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-base sm:text-xs focus:outline-none focus:ring-2 focus:ring-slate-500"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-700 block mb-1">
                  Manuscript / Project Synopsis
                </label>
                <textarea
                  required
                  rows={3}
                  value={offlineInquiryText}
                  onChange={(e) => setOfflineInquiryText(e.target.value)}
                  placeholder="Tell us about your genre, target word count, and publishing timeline..."
                  className="w-full p-2.5 rounded-xl border border-slate-300 text-base sm:text-xs focus:outline-none focus:ring-2 focus:ring-slate-500"
                />
              </div>

              <button
                type="submit"
                style={{ backgroundColor: brandThemeColor }}
                className="w-full py-2.5 rounded-xl text-white font-extrabold text-xs transition shadow-md cursor-pointer hover:opacity-95"
              >
                Submit Manuscript to Senior Editor
              </button>
            </form>
          </div>
        ) : isOffline && offlineSubmitted ? (
          /* OFFLINE SUCCESS STATE */
          <div className="flex-1 p-8 bg-slate-50 flex flex-col items-center justify-center text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <h3 className="text-base font-black text-slate-900">Inquiry Received!</h3>
            <p className="text-xs text-slate-600 max-w-sm leading-relaxed">
              Our Senior Acquisitions Editor will review your project details first thing in the
              morning and dispatch your tailored publishing roadmap.
            </p>
          </div>
        ) : (
          /* LIVE ACTIVE CHAT VIEW */
          <>
            {/* Scrollable Conversation Stream */}
            <div className="flex-1 min-h-0 p-3 sm:p-5 overflow-y-auto bg-slate-50 space-y-3 sm:space-y-3.5 chat-scrollbar">
              {/* Branded Welcome Card */}
              {deduplicatedMessages.length === 0 ? (
                <div className="py-4 sm:py-8 px-3 sm:px-4 text-center space-y-3 animate-in fade-in">
                  <div
                    className="w-10 h-10 sm:w-12 sm:h-12 rounded-2xl mx-auto flex items-center justify-center text-white shadow-lg font-black text-base sm:text-lg"
                    style={{ backgroundColor: brandThemeColor }}
                  >
                    {activeBrand.name.slice(0, 1).toUpperCase()}
                  </div>
                  <div className="space-y-1">
                    <h3 className="font-extrabold text-slate-900 text-sm sm:text-base">
                      Welcome to {activeBrand.name}
                    </h3>
                    <p className="text-xs text-slate-500 max-w-sm mx-auto leading-relaxed">
                      Our publishing consultants and editorial team are online. Send us a message
                      below to discuss your project.
                    </p>
                  </div>

                  {/* Interactive Quick-Start Chips */}
                  <div className="pt-1 sm:pt-2 flex flex-wrap items-center justify-center gap-1.5 sm:gap-2 max-w-md mx-auto">
                    {quickPrompts.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => handleQuickPrompt(prompt)}
                        className="text-[11px] px-3 py-1.5 rounded-full bg-white hover:bg-slate-100 text-slate-700 font-semibold transition border border-slate-200 cursor-pointer shadow-2xs hover:border-slate-300"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                deduplicatedMessages.map((m) => {
                  const isRep = m.senderType === "rep";
                  const isAuthor = m.senderType === "author";
                  const isSystem = m.senderType === "system";

                  if (isSystem) {
                    const isVoiceCallEvent = m.content.includes("[Voice Call]");
                    const isMissedOrDeclined =
                      isVoiceCallEvent &&
                      (m.content.toLowerCase().includes("declined") ||
                        m.content.toLowerCase().includes("missed") ||
                        m.content.toLowerCase().includes("no answer"));
                    return (
                      <div key={m.id} className="flex items-center justify-center my-3 select-none">
                        <div className="flex-grow border-t border-slate-200/80"></div>
                        <span
                          className={`mx-3 text-[11px] font-medium px-3 py-1 rounded-full border flex items-center gap-1.5 shadow-2xs ${
                            isVoiceCallEvent
                              ? isMissedOrDeclined
                                ? "bg-rose-50 text-rose-700 border-rose-200"
                                : "bg-emerald-50 text-emerald-800 border-emerald-200"
                              : "text-slate-500 bg-white/90 border-slate-200/80"
                          }`}
                        >
                          {isVoiceCallEvent ? (
                            isMissedOrDeclined ? (
                              <PhoneMissed className="w-3 h-3 text-rose-500" />
                            ) : (
                              <PhoneCall className="w-3 h-3 text-emerald-600" />
                            )
                          ) : (
                            <CheckCircle2 className="w-3 h-3 text-slate-400" />
                          )}
                          <span>{m.content.replace(/^📞\s*/, "")}</span>
                        </span>
                        <div className="flex-grow border-t border-slate-200/80"></div>
                      </div>
                    );
                  }

                  if (isAuthor) {
                    const isRichAuthorCard = Boolean(m.fileAttachment && isRichCardAttachment(m.fileAttachment));
                    return (
                      <div key={m.id} className="flex flex-col items-end animate-in fade-in-50">
                        <div
                          style={{ backgroundColor: brandThemeColor }}
                          className="max-w-[82%] rounded-2xl rounded-br-xs px-4 py-2.5 text-xs text-white leading-relaxed shadow-xs font-medium"
                        >
                          {isRichAuthorCard && m.fileAttachment ? (
                            <ChatRichCard
                              attachment={m.fileAttachment}
                              viewerRole="visitor"
                              brandColor={brandThemeColor}
                            />
                          ) : (
                            <p className="whitespace-pre-wrap">{m.content}</p>
                          )}
                        </div>
                        <span className="text-[9px] text-slate-400 mt-1 px-1 font-mono flex items-center gap-1">
                          {m.timestamp}
                          <CheckCircle2 className="w-2.5 h-2.5 text-slate-400" />
                        </span>
                      </div>
                    );
                  }

                  // Representative / Editorial Desk Message
                  const isRichRepCard = Boolean(m.fileAttachment && isRichCardAttachment(m.fileAttachment));
                  return (
                    <div
                      key={m.id}
                      className="flex items-start gap-2.5 max-w-[90%] animate-in fade-in-50"
                    >
                      <div
                        className="w-7 h-7 rounded-full text-white font-bold text-[10px] flex items-center justify-center shrink-0 mt-0.5 shadow-2xs"
                        style={{ backgroundColor: brandThemeColor }}
                      >
                        {m.senderName
                          ? m.senderName
                              .split(" ")
                              .map((n) => n[0])
                              .join("")
                              .slice(0, 2)
                          : "ED"}
                      </div>
                      <div className="flex flex-col items-start">
                        <span className="text-[10px] font-bold text-slate-600 mb-0.5 px-0.5">
                          {m.senderName || "Publishing Specialist"}
                        </span>
                        {isRichRepCard && m.fileAttachment ? (
                          <ChatRichCard
                            attachment={m.fileAttachment}
                            viewerRole="visitor"
                            brandColor={brandThemeColor}
                            alreadySubmittedOptions={
                              m.fileAttachment.selectionMenu?.menuId
                                ? submittedSelectionByMenuId.get(m.fileAttachment.selectionMenu.menuId)
                                : undefined
                            }
                            onSubmitSelection={handleSubmitSelectionResponse}
                            onPackageAction={(msg) => sendMessageContent(msg)}
                          />
                        ) : (
                          <div className="bg-white border border-slate-200/90 text-slate-800 rounded-2xl rounded-bl-xs px-4 py-2.5 text-xs leading-relaxed shadow-2xs font-normal">
                            {m.content && <p className="whitespace-pre-wrap">{m.content}</p>}

                            {/* File Attachment Card (Open & Downloadable) */}
                            {m.fileAttachment && (() => {
                              const att = m.fileAttachment;
                              const rawUrl = att.previewUrl || "";
                              const fileUrl = rawUrl && visitorId && rawUrl.includes("/api/uploads/") && !rawUrl.includes("visitorId=")
                                ? `${rawUrl}${rawUrl.includes("?") ? "&" : "?"}visitorId=${encodeURIComponent(visitorId)}`
                                : rawUrl;
                              const isImage = /\.(png|jpg|jpeg|gif|webp|svg)$/i.test(att.fileName || "") ||
                                ["png", "jpg", "jpeg", "gif", "webp", "svg"].includes((att.fileType || "").toLowerCase());
                              const downloadHref = fileUrl
                                ? `${fileUrl}${fileUrl.includes("?") ? "&" : "?"}download=1&name=${encodeURIComponent(att.fileName)}`
                                : "";
                              return (
                                <div className={`${m.content ? "mt-2.5" : ""} p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs`}>
                                  {isImage && fileUrl && (
                                    <a href={fileUrl} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg border border-slate-200 bg-white">
                                      <img
                                        src={fileUrl}
                                        alt={att.fileName}
                                        className="max-h-48 w-full object-contain bg-slate-50"
                                      />
                                    </a>
                                  )}
                                  <div className="flex items-center justify-between gap-2.5">
                                    <div className="flex items-center gap-2 min-w-0">
                                      <Paperclip className="w-4 h-4 text-indigo-500 shrink-0" />
                                      <div className="min-w-0">
                                        <p className="font-bold text-slate-800 truncate">
                                          {att.fileName}
                                        </p>
                                        <p className="text-[10px] text-slate-400">
                                          {att.fileSize}
                                          {att.category ? ` • ${att.category}` : ""}
                                        </p>
                                      </div>
                                    </div>
                                    {fileUrl && (
                                      <div className="flex items-center gap-1.5 shrink-0">
                                        <a
                                          href={fileUrl}
                                          target="_blank"
                                          rel="noreferrer"
                                          className="px-2 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 font-semibold text-[10px] flex items-center gap-1 transition"
                                          title="Open file"
                                        >
                                          <ExternalLink className="w-3 h-3" />
                                          <span>Open</span>
                                        </a>
                                        <a
                                          href={downloadHref}
                                          download={att.fileName}
                                          className="px-2 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-[10px] flex items-center gap-1 transition"
                                          title="Download file"
                                        >
                                          <Download className="w-3 h-3" />
                                          <span>Download</span>
                                        </a>
                                      </div>
                                    )}
                                  </div>
                                </div>
                              );
                            })()}
                          </div>
                        )}
                        <span className="text-[9px] text-slate-400 mt-1 px-1 font-mono">
                          {m.timestamp}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
              {repTyping.isTyping && (
                <div className="flex items-center gap-2 text-xs text-slate-500 italic bg-white border border-slate-200/90 px-3.5 py-1.5 rounded-2xl w-fit shadow-2xs animate-pulse">
                  <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 animate-ping shrink-0" />
                  <span className="font-semibold text-slate-700">{repTyping.repName || "Publishing Specialist"}</span>
                  <span>is typing...</span>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Bottom Message Input Box */}
            <div className="p-2.5 sm:p-3.5 bg-white border-t border-slate-200 shrink-0">
              <form onSubmit={handleSendMessage} className="flex items-center gap-2">
                <input
                  type="text"
                  value={inputText}
                  onChange={handleInputChange}
                  placeholder={`Message ${activeBrand.name}...`}
                  className="flex-1 min-w-0 px-3.5 py-2 sm:py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-base sm:text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-300 focus:bg-white transition"
                />

                <button
                  type="submit"
                  disabled={!inputText.trim() || isSending}
                  style={{
                    backgroundColor: inputText.trim() ? brandThemeColor : "#94a3b8",
                  }}
                  className="p-2.5 rounded-xl text-white transition disabled:opacity-40 cursor-pointer shadow-xs shrink-0 hover:opacity-95"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>

              {/* Discreet Trust Footer */}
              <div className="mt-1.5 sm:mt-2 text-center text-[10px] text-slate-400 font-medium flex items-center justify-center gap-1.5">
                <Shield className="w-3 h-3 text-slate-400 shrink-0" />
                <span className="truncate">
                  {`256-bit SSL Encrypted • ${activeBrand.name}`}
                </span>
              </div>
            </div>
          </>
        )}
      </div>

      {/* CSAT Survey Modal */}
      {showCsatModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-in fade-in">
          <div className="bg-white text-slate-900 rounded-3xl max-w-sm w-full p-6 shadow-2xl border border-slate-200 space-y-4 animate-in zoom-in-95">
            <div className="text-center space-y-1">
              <div className="w-12 h-12 rounded-2xl bg-yellow-50 text-yellow-500 border border-yellow-200 mx-auto flex items-center justify-center">
                <Star className="w-6 h-6 fill-yellow-500 text-yellow-500" />
              </div>
              <h3 className="font-extrabold text-slate-900 text-base">Rate Your Consultation</h3>
              <p className="text-xs text-slate-500">
                {`How was your experience with the ${activeBrand.name} publishing desk today?`}
              </p>
            </div>

            {/* 5-Star Rating Selector */}
            <div className="flex items-center justify-center gap-2 py-2">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={() => setCsatRating(star)}
                  className="p-1 cursor-pointer transition hover:scale-115"
                >
                  <Star
                    className={`w-7 h-7 ${
                      star <= csatRating
                        ? "fill-yellow-400 text-yellow-400"
                        : "text-slate-200"
                    }`}
                  />
                </button>
              ))}
            </div>

            <textarea
              rows={2}
              value={csatComment}
              onChange={(e) => setCsatComment(e.target.value)}
              placeholder="Optional: How can our editorial team assist you better?"
              className="w-full p-3 rounded-xl border border-slate-200 bg-slate-50 text-base sm:text-xs focus:outline-none focus:ring-2 focus:ring-yellow-500"
            />

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowCsatModal(false)}
                className="flex-1 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={handleSubmitCsat}
                style={{ backgroundColor: brandThemeColor }}
                className="flex-1 py-2 rounded-xl text-white text-xs font-extrabold transition shadow-md cursor-pointer hover:opacity-95"
              >
                Submit Feedback
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Email Transcript Modal */}
      {showEmailModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-in fade-in">
          <div className="bg-white text-slate-900 rounded-3xl max-w-sm w-full p-6 shadow-2xl border border-slate-200 space-y-4 animate-in zoom-in-95">
            <div className="text-center space-y-1">
              <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 border border-indigo-200 mx-auto flex items-center justify-center">
                <Mail className="w-6 h-6" />
              </div>
              <h3 className="font-extrabold text-slate-900 text-base">Email Chat Transcript</h3>
              <p className="text-xs text-slate-500">
                Receive an official copy of this consultation and project details in your inbox.
              </p>
            </div>

            <form onSubmit={handleEmailTranscript} className="space-y-3">
              <div>
                <label className="text-[11px] font-bold text-slate-700 block mb-1">
                  Your Email Address
                </label>
                <input
                  type="email"
                  required
                  value={transcriptEmail}
                  onChange={(e) => setTranscriptEmail(e.target.value)}
                  placeholder="author@example.com"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-base sm:text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowEmailModal(false)}
                  className="flex-1 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isEmailingTranscript || !transcriptEmail.trim()}
                  style={{ backgroundColor: brandThemeColor }}
                  className="flex-1 py-2 rounded-xl text-white text-xs font-extrabold transition shadow-md cursor-pointer hover:opacity-95 disabled:opacity-50"
                >
                  {isEmailingTranscript ? "Sending..." : "Send Transcript"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Hidden audio element for incoming WebRTC voice stream */}
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />
    </div>
  );
}
