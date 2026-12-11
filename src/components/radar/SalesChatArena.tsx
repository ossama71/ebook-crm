"use client";

import React, { useState, useRef, useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import {
  LiveVisitor,
  ChatMessage,
  CannedScript,
  ChatFileAttachment,
  FollowupReminder,
  LeadRecord,
  PastVisitorSession,
} from "@/types/radar";
import { StaffUser } from "@/types/auth";
import { useAuth } from "@/context/AuthContext";
import { useRealtime } from "@/context/RealtimeContext";
import { useVoiceCall } from "@/context/VoiceCallContext";
import { formatCallDuration } from "@/lib/webrtcCall";
import { WorkSamplesModal } from "@/components/radar/WorkSamplesModal";
import { AddLeadModal } from "@/components/radar/AddLeadModal";
import { SendContractModal, buildLeadContextFromLead } from "@/components/contracts/SendContractModal";
import { SendPaymentLinkModal, buildPaymentContextFromLead } from "@/components/payments/SendPaymentLinkModal";
import { PackagesModal, type PackagePaymentHandoff } from "@/components/packages/PackagesModal";
import { ChatSummaryModal } from "@/components/radar/ChatSummaryModal";
import { ErrorBoundary } from "@/components/common/ErrorBoundary";
import { VisitorDetailsModal } from "@/components/radar/VisitorDetailsModal";
import { ChatRichCard } from "@/components/radar/ChatRichCard";
import { SelectionMenuBuilder } from "@/components/radar/SelectionMenuBuilder";
import {
  parseScriptContent,
  buildSelectionMenuAttachment,
  isRichCardAttachment,
} from "@/lib/chatCards";
import { getVisitorDisplayName, isVisitorLead } from "@/utils/visitorUtils";
import { extractApiErrorMessage, getFriendlyErrorMessage, safeParseResponseJson } from "@/lib/clientError";
import { resolveBrandColor, hexToRgba, getContrastTextColor } from "@/utils/brandColorUtils";
import { formatRepFromStaffList } from "@/utils/repDisplay";
import { ChatMessageSkeleton, ErrorStateCard } from "@/components/common/Skeleton";
import {
  Send,
  Zap,
  Shield,
  Phone,
  Building2,
  Paperclip,
  CheckCircle2,
  Lock,
  Eye,
  ChevronDown,
  ChevronUp,
  History,
  Tag,
  Sparkles,
  ExternalLink,
  Crown,
  Radio,
  Clock,
  MapPin,
  Check,
  MoreHorizontal,
  Info,
  FileText,
  UserCheck,
  UserPlus,
  UserMinus,
  LogOut,
  Download,
  XCircle,
  Users,
  Calendar,
  CalendarClock,
  Compass,
  Minus,
  X,
  Maximize2,
  ArrowRight,
  BookOpen,
  Star,
  Ban,
  Footprints,
  Hash,
  Search,
  Trash2,
  FileSignature,
  CreditCard,
  Package,
  Loader2,
  ListChecks,
  PhoneCall,
  PhoneOff,
  PhoneMissed,
  Mic,
  MicOff,
  Volume2,
  BellRing,
} from "lucide-react";

interface SalesChatArenaProps {
  visitor: LiveVisitor | null;
  messages: ChatMessage[];
  currentUser: StaffUser | null;
  scripts?: CannedScript[];
  floorSettings?: {
    enableChatDispositions?: boolean;
    requireDispositionOnResolve?: boolean;
    customDispositionTags?: string;
    enableRepeatVisitorHistory?: boolean;
    maxPastSessionsDisplay?: number;
    [key: string]: any;
  };
  onSendMessage: (content: string) => void;
  onClaimVisitor: (visitorId: string) => void | Promise<unknown>;
  onReleaseChat?: (visitorId: string) => void | Promise<unknown>;
  onJoinChat?: (visitorId: string) => void | Promise<unknown>;
  onLeaveChat?: (visitorId: string) => void | Promise<unknown>;
  onRepTyping?: (visitorId: string, isTyping: boolean) => void;
  onTransferChat: (visitorId: string, targetMember: StaffUser, note: string) => void | Promise<unknown>;
  onSendAttachment: (attachment: ChatFileAttachment, companionText?: string) => void | Promise<unknown>;
  onSaveFollowup: (visitorId: string, followup: FollowupReminder) => void;
  onOpenScriptsLibrary?: () => void;
  onSaveLead?: (lead: LeadRecord, visitorId?: string, routing?: "myself" | "general_pool") => void | boolean | Promise<unknown>;
  onMinimize?: () => void;
  onCloseChat?: () => void;
  onResolveChat?: (visitorId: string, disposition?: string, notes?: string) => void | Promise<unknown>;
  onDeleteVisitor?: (visitorId: string) => void;
  isCompactMode?: boolean; // For parallel side-by-side view
  firstUnreadMessageId?: string;
  unreadCount?: number;
  returnedAt?: number;
  onMarkChatRead?: (visitorId: string) => void;
  isLoadingMessages?: boolean;
  messagesError?: string | null;
  onRetryMessages?: () => void;
}

export function SalesChatArena({
  visitor,
  messages,
  currentUser,
  scripts,
  floorSettings,
  onSendMessage,
  onClaimVisitor,
  onReleaseChat,
  onJoinChat,
  onLeaveChat,
  onRepTyping,
  onTransferChat,
  onSendAttachment,
  onSaveFollowup,
  onOpenScriptsLibrary,
  onSaveLead,
  onMinimize,
  onCloseChat,
  onResolveChat,
  onDeleteVisitor,
  isCompactMode = false,
  firstUnreadMessageId,
  unreadCount,
  returnedAt,
  onMarkChatRead,
  isLoadingMessages = false,
  messagesError = null,
  onRetryMessages,
}: SalesChatArenaProps) {
  const [inputText, setInputText] = useState("");
  const [isWorkSamplesModalOpen, setIsWorkSamplesModalOpen] = useState(false);
  const [isSendContractModalOpen, setIsSendContractModalOpen] = useState(false);
  const [isSendPaymentModalOpen, setIsSendPaymentModalOpen] = useState(false);
  const [isPackagesModalOpen, setIsPackagesModalOpen] = useState(false);
  const [isSummaryModalOpen, setIsSummaryModalOpen] = useState(false);
  const [paymentPackageHandoff, setPaymentPackageHandoff] = useState<PackagePaymentHandoff | null>(null);
  const [isLeadModalOpen, setIsLeadModalOpen] = useState(false);
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [menuCoords, setMenuCoords] = useState<{
    top?: number;
    bottom?: number;
    right: number;
    maxHeight: number;
  } | null>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const menuDropdownRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const { joinRoom, leaveRoom, emit, on } = useRealtime();
  const { activeCall, startVoiceCall, endVoiceCall, toggleMute } = useVoiceCall();
  const [livePresence, setLivePresence] = useState<{ isOnline?: boolean; isTabFocused?: boolean; tabStatus?: string } | null>(null);
  const [liveTypingText, setLiveTypingText] = useState<string | null>(visitor?.typingText || null);
  const [acknowledgedReturnTs, setAcknowledgedReturnTs] = useState<number>(0);

  // Sync livePresence & sneak peek cleanly when switching visitors or receiving server updates
  useEffect(() => {
    setLivePresence(null);
    setLiveTypingText(visitor?.typingText || null);
  }, [visitor?.id]);

  useEffect(() => {
    setLivePresence(prev => {
      if (!prev) return prev;
      if (
        prev.isOnline === visitor?.isOnline &&
        prev.isTabFocused === visitor?.isTabFocused
      ) {
        return prev;
      }
      return {
        isOnline: visitor?.isOnline,
        isTabFocused: visitor?.isTabFocused,
        tabStatus: visitor?.tabStatus,
      };
    });
  }, [visitor?.isOnline, visitor?.isTabFocused, visitor?.tabStatus]);

  useEffect(() => {
    setLiveTypingText(visitor?.typingText || null);
  }, [visitor?.typingText]);

  useEffect(() => {
    if (!visitor?.id) return;
    const roomName = `visitor_${visitor.id}`;
    joinRoom(roomName);

    const unsubPresence = on("visitor:presence", (payload: any) => {
      if (payload && payload.visitorId === visitor.id) {
        setLivePresence({
          isOnline: payload.isOnline,
          isTabFocused: payload.isTabFocused,
          tabStatus: payload.tabStatus,
        });
        if (payload.isOnline === false) {
          setLiveTypingText(null);
        }
      }
    });

    const unsubTyping = on("chat:typing", (payload: any) => {
      if (!payload) return;
      if (payload.visitorId && payload.visitorId !== visitor.id) return;
      if (payload.senderType === "rep") return;
      const txt = typeof payload.typingText === "string" ? payload.typingText.trim() : "";
      setLiveTypingText(txt || null);
    });

    const unsubAuthorMsg = on("chat:message", (msg: any) => {
      if (msg && msg.chatId === visitor.id && msg.senderType === "author") {
        setLiveTypingText(null);
      }
    });

    return () => {
      leaveRoom(roomName);
      unsubPresence();
      unsubTyping();
      unsubAuthorMsg();
    };
  }, [visitor?.id, joinRoom, leaveRoom, on]);

  const handleToggleMenu = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isMenuOpen) {
      setIsMenuOpen(false);
      return;
    }
    if (menuButtonRef.current) {
      const rect = menuButtonRef.current.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom;
      const spaceAbove = rect.top;
      const right = Math.max(12, window.innerWidth - rect.right);

      if (spaceBelow < 380 && spaceAbove > spaceBelow) {
        setMenuCoords({
          bottom: window.innerHeight - rect.top + 6,
          right,
          maxHeight: Math.min(spaceAbove - 20, 560),
        });
      } else {
        setMenuCoords({
          top: rect.bottom + 6,
          right,
          maxHeight: Math.min(spaceBelow - 20, 560),
        });
      }
      setIsMenuOpen(true);
    }
  };

  // Close floating menu on outside scroll or resize (ignoring scrolls within the dropdown itself)
  useEffect(() => {
    if (!isMenuOpen) return;
    const handleScroll = (e: Event) => {
      if (
        menuDropdownRef.current &&
        (e.target === menuDropdownRef.current || menuDropdownRef.current.contains(e.target as Node))
      ) {
        return;
      }
      setIsMenuOpen(false);
    };
    const handleResize = () => setIsMenuOpen(false);
    window.addEventListener("resize", handleResize);
    window.addEventListener("scroll", handleScroll, true);
    return () => {
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("scroll", handleScroll, true);
    };
  }, [isMenuOpen]);

  // Blacklist & Ban Visitor modal state
  const [isBanModalOpen, setIsBanModalOpen] = useState(false);
  const [isBanning, setIsBanning] = useState(false);
  const [banReason, setBanReason] = useState("Competitor Scout");
  const [banNotes, setBanNotes] = useState("");

  // On-the-spot Selection Menu Builder state
  const [isSelectionMenuBuilderOpen, setIsSelectionMenuBuilderOpen] = useState(false);
  const [menuBuilderQuestion, setMenuBuilderQuestion] = useState("What services are you looking for?");
  const [menuBuilderOptions, setMenuBuilderOptions] = useState<string[]>([
    "Ghostwriting",
    "Publishing",
    "Marketing",
    "Illustration",
  ]);
  const [menuBuilderAllowMultiple, setMenuBuilderAllowMultiple] = useState(true);
  const [isSendingMenu, setIsSendingMenu] = useState(false);

  // Resolution & Disposition Modal State
  const [isResolveModalOpen, setIsResolveModalOpen] = useState(false);
  const [isResolving, setIsResolving] = useState(false);
  const [isJoiningLeaving, setIsJoiningLeaving] = useState(false);
  const [selectedDisposition, setSelectedDisposition] = useState<string>("");
  const [resolutionNotes, setResolutionNotes] = useState<string>("");

  const dispositionTags = (
    floorSettings?.customDispositionTags ||
    "Agreement Reached / Deal Won,Follow-up Scheduled,Price Objection,Out of Scope / Not Fit,Spam / Unresponsive,Competitor Scout,Information Only"
  )
    .split(",")
    .map(t => t.trim())
    .filter(Boolean);

  const handleInitiateResolve = () => {
    setSelectedDisposition(visitor?.resolutionDisposition || "");
    setResolutionNotes(visitor?.resolutionNotes || "");
    setIsResolveModalOpen(true);
  };

  const handleConfirmResolve = async () => {
    if (isResolving) return;
    if (floorSettings?.requireDispositionOnResolve && !selectedDisposition) {
      showNotice("⚠️ Please select an outcome tag before archiving");
      return;
    }
    if (onResolveChat && visitor) {
      setIsResolving(true);
      try {
        await onResolveChat(
          visitor.id,
          selectedDisposition || undefined,
          resolutionNotes.trim() || undefined
        );
        setIsResolveModalOpen(false);
        showNotice("Conversation resolved & archived");
      } finally {
        setIsResolving(false);
      }
    } else {
      setIsResolveModalOpen(false);
    }
  };

  // Repeat Visitor Past Chat History State & Effect
  const [pastVisitorSessions, setPastVisitorSessions] = useState<PastVisitorSession[]>([]);
  const [isLoadingPastSessions, setIsLoadingPastSessions] = useState(false);
  const [isHistoryAccordionOpen, setIsHistoryAccordionOpen] = useState(false);
  const [expandedSessionTranscriptId, setExpandedSessionTranscriptId] = useState<string | null>(null);

  useEffect(() => {
    if (!visitor?.id || floorSettings?.enableRepeatVisitorHistory === false) {
      setPastVisitorSessions([]);
      return;
    }
    let isMounted = true;
    setIsLoadingPastSessions(true);
    fetch(`/api/radar/visitors/${visitor.id}/history`)
      .then(r => safeParseResponseJson(r))
      .then(data => {
        if (isMounted && data?.success && Array.isArray(data.pastSessions)) {
          setPastVisitorSessions(data.pastSessions);
        }
      })
      .catch(err => console.error("Failed to fetch visitor past sessions:", err))
      .finally(() => {
        if (isMounted) setIsLoadingPastSessions(false);
      });

    return () => {
      isMounted = false;
    };
  }, [visitor?.id, floorSettings?.enableRepeatVisitorHistory]);

  const handleBanVisitor = async () => {
    if (!visitor || isBanning) return;
    setIsBanning(true);
    try {
      const res = await fetch("/api/radar/blacklist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          visitorId: visitor.id,
          reason: banReason,
          notes: banNotes.trim() || undefined,
        }),
      });
      if (res.ok) {
        setIsBanModalOpen(false);
        showNotice("Visitor & IP blacklisted from chat floor");
        if (onCloseChat) onCloseChat();
      } else {
        showNotice(await extractApiErrorMessage(res, "Failed to blacklist visitor."));
      }
    } catch (err) {
      showNotice(getFriendlyErrorMessage(err, "Failed to blacklist visitor."));
    } finally {
      setIsBanning(false);
    }
  };

  const displayName = getVisitorDisplayName(visitor);

  // Compile full conversation transcript for lead intake
  const safeMessages = Array.isArray(messages) ? messages : [];
  const compiledTranscript = safeMessages
    .filter(Boolean)
    .map(m => `[${m.timestamp || "Chat"}] ${m.senderName || "User"}: ${m.content || ""}`)
    .join("\n");

  // Slash command `/` state
  const [showSlashPopover, setShowSlashPopover] = useState(false);
  const [selectedScriptIndex, setSelectedScriptIndex] = useState(0);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const { getPersonaForBrand, brands, users } = useAuth();
  const isOwner = currentUser?.role === "owner";
  const isLead = currentUser?.role === "sales_lead";
  const isRep = currentUser?.role === "sales_rep";

  // Dynamic Brand Theming
  const brandColor = resolveBrandColor(visitor, brands);
  const repTextColor = getContrastTextColor(brandColor);

  // Ownership & Concurrency States
  // A chat is only claimed when it is officially recorded as a lead to a rep
  const isLeadRecorded = Boolean(visitor?.leadId || visitor?.leadRecord);
  const isClaimed = Boolean(visitor?.assignedRepId && isLeadRecorded);
  const isClaimedByMe = isClaimed && visitor?.assignedRepId === currentUser?.id;
  const joinedReps = isClaimed
    ? (visitor?.joinedReps || []).filter(r => r?.userId && r.userId !== visitor?.assignedRepId)
    : [];
  const isJoinedByMe = isClaimed && !isClaimedByMe && joinedReps.some(r => r.userId === currentUser?.id);
  const isSpectatingOther = isClaimed && !isClaimedByMe && !isJoinedByMe;
  const canChat = !isSpectatingOther;

  const brandPersona = visitor?.brandId ? getPersonaForBrand(visitor.brandId) : null;
  const currentPersona =
    brandPersona?.pseudonymName ||
    (currentUser?.westernPersonaName && currentUser.westernPersonaName !== "Pending Assignment"
      ? currentUser.westernPersonaName
      : null) ||
    currentUser?.realFullName ||
    "Sales Specialist";
  const currentRepDisplay = formatRepFromStaffList(
    currentPersona,
    users,
    visitor?.brandName || visitor?.brandId,
    currentUser?.id
  );


  const [isReleasingChat, setIsReleasingChat] = useState(false);
  const isTypingActiveRef = useRef(false);
  const repTypingTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const deduplicatedMessages = useMemo(() => {
    const list = Array.isArray(messages) ? messages : [];
    const result: typeof list = [];
    const seenIds = new Set<string>();
    for (let i = 0; i < list.length; i++) {
      const msg = list[i];
      if (msg.id && seenIds.has(msg.id)) continue;
      if (msg.id) seenIds.add(msg.id);
      const prev = result[result.length - 1];
      if (
        prev &&
        (msg.senderType === "system" || prev.senderType === "system") &&
        msg.content?.trim().toLowerCase() === prev.content?.trim().toLowerCase()
      ) {
        continue;
      }
      result.push(msg);
    }
    return result;
  }, [messages]);

  const submittedSelectionByMenuId = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const msg of deduplicatedMessages) {
      const resp = msg.fileAttachment?.selectionResponse;
      if (msg.fileAttachment?.cardType === "selection_response" && resp?.menuId && Array.isArray(resp.selectedOptions)) {
        map.set(resp.menuId, resp.selectedOptions);
      }
    }
    return map;
  }, [deduplicatedMessages]);

  useEffect(() => {
    return () => {
      if (repTypingTimeoutRef.current) {
        clearTimeout(repTypingTimeoutRef.current);
      }
    };
  }, []);

  const allScripts = scripts || [];

  // Filter scripts for slash command
  const matchingScripts = allScripts.filter(s => {
    if (!inputText.startsWith("/")) return false;
    const q = inputText.slice(1).toLowerCase().trim();
    if (!q) return true;
    const parsed = parseScriptContent(s.content);
    const searchable = parsed.isMenu ? parsed.summary.toLowerCase() : parsed.text.toLowerCase();
    return (
      s.shortcut.toLowerCase().includes(q) ||
      s.title.toLowerCase().includes(q) ||
      searchable.includes(q)
    );
  });

  // Auto-scroll messages inside messages container
  useEffect(() => {
    if (messagesContainerRef.current) {
      messagesContainerRef.current.scrollTop = messagesContainerRef.current.scrollHeight;
    }
  }, [messages]);

  // Acknowledge read messages when actively viewing the chat
  useEffect(() => {
    if (!visitor?.id || !firstUnreadMessageId || !onMarkChatRead) return;
    const timer = setTimeout(() => {
      onMarkChatRead(visitor.id);
    }, 3500);
    return () => clearTimeout(timer);
  }, [visitor?.id, firstUnreadMessageId, onMarkChatRead]);

  const showNotice = (msg: string) => {
    setActionNotice(msg);
    setTimeout(() => setActionNotice(null), 3000);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    setInputText(val);

    // Auto-expand textarea height
    e.target.style.height = "auto";
    e.target.style.height = `${Math.min(e.target.scrollHeight, 128)}px`;

    if (val.startsWith("/")) {
      setShowSlashPopover(true);
      setSelectedScriptIndex(0);
    } else {
      setShowSlashPopover(false);
    }

    // Emit live sales rep typing indicator (triggers join announcement if not yet joined)
    if (visitor?.id) {
      if (repTypingTimeoutRef.current) clearTimeout(repTypingTimeoutRef.current);
      if (val.trim().length > 0) {
        if (!isTypingActiveRef.current) {
          isTypingActiveRef.current = true;
          emit("chat:typing", {
            visitorId: visitor.id,
            senderType: "rep",
            senderName: currentUser?.westernPersonaName || currentUser?.realFullName || "Rep",
            isTyping: true,
          }, `visitor_${visitor.id}`);
          if (onRepTyping) onRepTyping(visitor.id, true);
        }
        repTypingTimeoutRef.current = setTimeout(() => {
          isTypingActiveRef.current = false;
          emit("chat:typing", {
            visitorId: visitor.id,
            senderType: "rep",
            senderName: currentUser?.westernPersonaName || currentUser?.realFullName || "Rep",
            isTyping: false,
          }, `visitor_${visitor.id}`);
          if (visitor?.id && onRepTyping) {
            onRepTyping(visitor.id, false);
          }
        }, 3000);
      } else {
        isTypingActiveRef.current = false;
        emit("chat:typing", {
          visitorId: visitor.id,
          senderType: "rep",
          senderName: currentUser?.westernPersonaName || currentUser?.realFullName || "Rep",
          isTyping: false,
        }, `visitor_${visitor.id}`);
        if (onRepTyping) onRepTyping(visitor.id, false);
      }
    }
  };

  const handleSelectScript = (content: string) => {
    const parsed = parseScriptContent(content);
    if (parsed.isMenu) {
      setInputText("");
      setShowSlashPopover(false);
      setMenuBuilderQuestion(parsed.menu.question);
      setMenuBuilderOptions(parsed.menu.options);
      setMenuBuilderAllowMultiple(parsed.menu.allowMultiple);
      setIsSelectionMenuBuilderOpen(true);
      return;
    }

    setInputText(parsed.text);
    setShowSlashPopover(false);
    if (textareaRef.current) {
      textareaRef.current.focus();
      textareaRef.current.style.height = "auto";
      setTimeout(() => {
        if (textareaRef.current) {
          textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 128)}px`;
        }
      }, 0);
    }
  };

  const handleSendSelectionMenu = async () => {
    if (isSendingMenu || !menuBuilderQuestion.trim() || menuBuilderOptions.length === 0) return;
    setIsSendingMenu(true);
    try {
      const { attachment, fallbackText } = buildSelectionMenuAttachment({
        question: menuBuilderQuestion,
        options: menuBuilderOptions,
        allowMultiple: menuBuilderAllowMultiple,
      });
      await onSendAttachment(attachment, fallbackText);
      setIsSelectionMenuBuilderOpen(false);
      showNotice(`Sent clickable menu (${menuBuilderOptions.length} options) to ${displayName}`);
    } finally {
      setIsSendingMenu(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (showSlashPopover && matchingScripts.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedScriptIndex(prev => (prev + 1) % matchingScripts.length);
        return;
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedScriptIndex(
          prev => (prev - 1 + matchingScripts.length) % matchingScripts.length
        );
        return;
      } else if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
        e.preventDefault();
        if (matchingScripts[selectedScriptIndex]) {
          handleSelectScript(matchingScripts[selectedScriptIndex].content);
        }
        return;
      } else if (e.key === "Escape") {
        setShowSlashPopover(false);
        return;
      }
    }

    // Shift + Enter inserts a newline (native multiline behavior).
    // Regular Enter (without Shift) triggers sending the message.
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend(e);
    }
  };

  if (!visitor) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 bg-slate-50 text-slate-400 text-center select-none h-full">
        <div className="w-14 h-14 rounded-3xl bg-white border border-slate-200 shadow-sm flex items-center justify-center text-slate-400 mb-3">
          <Zap className="w-7 h-7 text-indigo-500" />
        </div>
        <h3 className="text-base font-extrabold text-slate-800">No Chat Selected</h3>
        <p className="text-xs text-slate-400 max-w-sm mt-1.5 leading-relaxed">
          Select a visitor from the left sidebar to open a conversation window, or claim a fresh
          inbound visitor from the floor.
        </p>
      </div>
    );
  }

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim()) return;

    if (repTypingTimeoutRef.current) clearTimeout(repTypingTimeoutRef.current);
    isTypingActiveRef.current = false;
    if (visitor?.id && onRepTyping) onRepTyping(visitor.id, false);

    onSendMessage(inputText.trim());
    if (visitor?.id && onMarkChatRead) {
      onMarkChatRead(visitor.id);
    }
    setInputText("");
    setShowSlashPopover(false);
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }
  };

  const handleExportTranscript = () => {
    setIsMenuOpen(false);
    const transcript = messages
      .map(m => `[${m.timestamp}] ${m.senderName}: ${m.content}`)
      .join("\n");
    const blob = new Blob([transcript], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `chat_transcript_${displayName.replace(/\s+/g, "_")}.txt`;
    a.click();
    showNotice("Transcript downloaded successfully");
  };

  return (
    <div className="flex-1 flex flex-col h-full bg-white relative overflow-hidden">
      {/* 1. Sleek Compact Header */}
      <div className="h-12 border-b border-slate-200 px-3 flex items-center justify-between shrink-0 bg-white">
        {/* Left: Author / Lead Identity & Brand */}
        <div className="flex items-center gap-2 min-w-0">
          {/* Avatar with Presence Indicator Dot */}
          <div
            onClick={() => setIsDetailsOpen(true)}
            className="relative w-7.5 h-7.5 rounded-full bg-slate-100 text-slate-800 font-bold text-xs flex items-center justify-center shrink-0 shadow-2xs hover:ring-2 hover:ring-indigo-300 transition cursor-pointer"
            title="Click to view Details"
          >
            <span className="text-[10px] font-bold tracking-tight">
              {displayName.startsWith("Visitor #")
                ? `#${displayName.replace("Visitor #", "").slice(-2)}`
                : displayName.split(" ").map(n => n[0]).join("").slice(0, 2)}
            </span>
            <span
              className={`absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full border-2 border-white ${
                visitor.isOnline ? "bg-emerald-500" : "bg-slate-300"
              }`}
            />
          </div>

          <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
            <strong
              onClick={() => setIsDetailsOpen(true)}
              className="font-bold text-slate-900 text-xs truncate hover:text-indigo-600 transition cursor-pointer"
              title="Click to view Details"
            >
              {displayName}
            </strong>

            {/* Lead Badge (Only if the chat is of a lead) */}
            {isVisitorLead(visitor) && (
              <span
                className="inline-flex items-center gap-1 text-[9px] font-bold px-1.5 py-0.2 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 shadow-2xs shrink-0"
                title="CRM Lead in Pipeline"
              >
                Lead
              </span>
            )}

            {/* Brand Pill */}
            <span
              className="inline-flex items-center gap-1 text-[9px] font-bold px-1.5 py-0.2 rounded border shrink-0 transition"
              style={{
                backgroundColor: hexToRgba(brandColor, 0.1),
                color: brandColor,
                borderColor: hexToRgba(brandColor, 0.25),
              }}
            >
              <span
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{
                  backgroundColor: brandColor,
                }}
              />
              <span>{(visitor.brandName || "Brand").split(" ")[0]}</span>
            </span>

            {/* Online / Switched Tab / Offline Status Pill */}
            {(() => {
              const online = livePresence?.isOnline !== undefined ? livePresence.isOnline : visitor.isOnline;
              const tabFocused = livePresence?.isTabFocused !== undefined ? livePresence.isTabFocused : visitor.isTabFocused;

              if (online && tabFocused !== false) {
                return (
                  <span
                    className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded-full bg-emerald-50 border border-emerald-200 text-[9px] font-semibold text-emerald-700 shrink-0"
                    title="Visitor is actively browsing on the website tab"
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    <span>Active</span>
                  </span>
                );
              }

              if (online && tabFocused === false) {
                return (
                  <span
                    className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded-full bg-amber-50 border border-amber-200 text-[9px] font-semibold text-amber-700 shrink-0"
                    title="Website is still open in browser, but visitor has switched tabs"
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                    <span>Switched Tab</span>
                  </span>
                );
              }

              return (
                <span
                  className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded-full bg-slate-100 border border-slate-200 text-[9px] font-medium text-slate-500 shrink-0"
                  title="Visitor closed the website"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                  <span>Offline</span>
                </span>
              );
            })()}

            {/* Assignment / Coverage Status Badge (single non-duplicated pill) */}
            {visitor?.isCoveringForOfflineRep && visitor.leadOwnerRepName && !isClaimedByMe ? (
              <span
                className="inline-flex items-center gap-1 text-[9px] font-bold px-1.5 py-0.2 rounded-full bg-amber-50 text-amber-800 border border-amber-300 shrink-0"
                title={`Lead owned by ${formatRepFromStaffList(visitor.leadOwnerRepName, users, visitor.brandName || visitor.brandId)} (currently away). Available closers are assisting.`}
              >
                <Shield className="w-2.5 h-2.5 text-amber-600" />
                <span>Covering: {formatRepFromStaffList(visitor.leadOwnerRepName, users, visitor.brandName || visitor.brandId)} (Away)</span>
              </span>
            ) : isClaimed ? (
              isClaimedByMe ? (
                <span
                  className="inline-flex items-center gap-1 text-[9px] font-bold px-1.5 py-0.2 rounded-full border shrink-0"
                  style={{
                    backgroundColor: hexToRgba(brandColor, 0.12),
                    color: brandColor,
                    borderColor: hexToRgba(brandColor, 0.3),
                  }}
                  title={`Assigned to you as ${currentRepDisplay}`}
                >
                  You
                </span>
              ) : (
                <span
                  className="inline-flex items-center gap-1 text-[9px] font-bold px-1.5 py-0.2 rounded-full bg-slate-100 text-slate-700 border border-slate-200 shrink-0"
                  title={`Assigned Lead to ${formatRepFromStaffList(visitor.assignedRepName, users, visitor.brandName || visitor.brandId, visitor.assignedRepId)}`}
                >
                  {formatRepFromStaffList(visitor.assignedRepName, users, visitor.brandName || visitor.brandId, visitor.assignedRepId) || "Assigned"}
                </span>
              )
            ) : null}

            {/* Co-Agents Joined Badge */}
            {joinedReps.length > 0 && (
              <span
                className="inline-flex items-center gap-0.5 text-[9px] font-bold px-1.5 py-0.2 rounded-full bg-sky-50 text-sky-700 border border-sky-200 shrink-0"
                title={`Co-Agents in chat: ${joinedReps.map(r => formatRepFromStaffList(r.repName, users, visitor.brandName || visitor.brandId, r.userId)).join(", ")}`}
              >
                <Users className="w-2.5 h-2.5" />
                <span>+{joinedReps.length} joined</span>
              </span>
            )}
          </div>
        </div>

        {/* Right: Action Notice, Online Voice Call, 3-Dots Menu, Window Controls */}
        <div className="flex items-center gap-1.5 shrink-0 ml-1">
          {actionNotice && (
            <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-lg border border-emerald-200 animate-in fade-in hidden sm:inline-block">
              {actionNotice}
            </span>
          )}

          {/* Direct Poke / Pop Widget Button (Nudge Visitor on Website) */}
          {(() => {
            const isVisOnline = livePresence?.isOnline !== undefined ? livePresence.isOnline : visitor.isOnline;
            const pokeDisabled = !canChat || !isVisOnline;
            return (
              <button
                type="button"
                disabled={pokeDisabled}
                onClick={() => {
                  const latestRepMessage = [...messages]
                    .reverse()
                    .find((m) => m.senderType === "rep" && (m.content || "").trim())?.content;
                  emit(
                    "chat:poke",
                    {
                      senderName: currentPersona || currentUser?.westernPersonaName || "Publishing Specialist",
                      message:
                        latestRepMessage ||
                        "Hi! Just checking in — tap here to chat with me right away.",
                      autoOpen: true,
                    },
                    `visitor_${visitor.id}`
                  );
                  showNotice("Poked visitor widget!");
                }}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-bold transition ${
                  pokeDisabled
                    ? "bg-slate-50 border-slate-200 text-slate-400 cursor-not-allowed"
                    : "bg-amber-50 hover:bg-amber-100 border-amber-200 text-amber-800 cursor-pointer shadow-2xs"
                }`}
                title={
                  pokeDisabled
                    ? !canChat
                      ? "Join chat first to poke visitor"
                      : "Visitor is offline"
                    : `Poke & pop up chat widget for ${displayName}`
                }
              >
                <BellRing className="w-3 h-3" />
                {!isCompactMode && <span>Poke</span>}
              </button>
            );
          })()}

          {/* Direct Online Voice Call Button (WebRTC Browser Call) */}
          {(() => {
            const isVisOnline = livePresence?.isOnline !== undefined ? livePresence.isOnline : visitor.isOnline;
            const isThisOnCall = Boolean(activeCall && activeCall.visitorId === visitor.id);
            const isAnotherOnCall = Boolean(activeCall && activeCall.visitorId !== visitor.id);
            if (isThisOnCall && activeCall) {
              return (
                <button
                  type="button"
                  onClick={() => endVoiceCall()}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-bold transition cursor-pointer shadow-2xs"
                  title="End active voice call"
                >
                  <PhoneOff className="w-3 h-3" />
                  <span>
                    {activeCall.state === "connected"
                      ? formatCallDuration(activeCall.durationSeconds)
                      : "End Call"}
                  </span>
                </button>
              );
            }
            const disabledReason = !canChat
              ? "Join as Co-Agent to call this claimed lead"
              : !isVisOnline
              ? "Visitor is offline — online voice call unavailable"
              : isAnotherOnCall
              ? "Finish your current call before starting another"
              : "";
            return (
              <button
                type="button"
                disabled={Boolean(disabledReason)}
                onClick={() =>
                  startVoiceCall({
                    visitorId: visitor.id,
                    visitorName: displayName,
                    brandName: visitor.brandName || "Publishing Desk",
                    callerPersona: currentPersona,
                    isVisitorOnline: Boolean(isVisOnline),
                  })
                }
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-bold transition ${
                  disabledReason
                    ? "bg-slate-50 border-slate-200 text-slate-400 cursor-not-allowed"
                    : "bg-emerald-50 hover:bg-emerald-100 border-emerald-200 text-emerald-700 cursor-pointer shadow-2xs"
                }`}
                title={disabledReason || `Call ${displayName} online on website`}
              >
                <PhoneCall className="w-3 h-3" />
                {!isCompactMode && <span>Voice Call</span>}
              </button>
            );
          })()}

          {/* 3-Dots Menu Button */}
          <div className="relative">
            <button
              ref={menuButtonRef}
              type="button"
              onClick={handleToggleMenu}
              className="p-1 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-600 transition cursor-pointer"
              title="More options"
            >
              <MoreHorizontal className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Independent Floating 3-Dots Menu (Rendered to Portal) */}
          {isMenuOpen &&
            typeof document !== "undefined" &&
            createPortal(
              <>
                <div
                  className="fixed inset-0 z-[9998]"
                  onClick={() => setIsMenuOpen(false)}
                />
                <div
                  ref={menuDropdownRef}
                  style={{
                    position: "fixed",
                    top: menuCoords?.top !== undefined ? `${menuCoords.top}px` : undefined,
                    bottom: menuCoords?.bottom !== undefined ? `${menuCoords.bottom}px` : undefined,
                    right: menuCoords ? `${menuCoords.right}px` : "16px",
                    maxHeight: menuCoords ? `${menuCoords.maxHeight}px` : "calc(100vh - 120px)",
                  }}
                  className="w-72 rounded-2xl bg-white border border-slate-200 shadow-2xl p-1.5 z-[9999] text-xs animate-in fade-in zoom-in-95 overflow-y-auto chat-scrollbar"
                  onClick={e => e.stopPropagation()}
                >
                  <div className="py-1 space-y-0.5">
                    {/* DETAILS (Lead Details & Visitor Activity Logs) */}
                    <button
                      type="button"
                      onClick={() => {
                        setIsMenuOpen(false);
                        setIsDetailsOpen(prev => !prev);
                      }}
                      className="w-full text-left px-3 py-2 rounded-xl text-indigo-700 hover:bg-indigo-50 flex items-center gap-2 transition cursor-pointer font-semibold"
                    >
                      <Info className="w-4 h-4 text-indigo-600 shrink-0" />
                      <div className="min-w-0">
                        <span className="block font-bold">Details</span>
                        <span className="block text-[10px] text-indigo-500 font-normal truncate">
                          Lead info &amp; visitor arrival / activity logs
                        </span>
                      </div>
                    </button>

                    <div className="h-px bg-slate-100 my-1" />

                    {/* LEAD MANAGEMENT: Add Lead or View/Edit Lead */}
                    {visitor.leadRecord ? (
                      <button
                        type="button"
                        onClick={() => {
                          setIsMenuOpen(false);
                          setIsLeadModalOpen(true);
                        }}
                        className="w-full text-left px-3 py-2 rounded-xl text-emerald-700 hover:bg-emerald-50 flex items-center gap-2 transition cursor-pointer font-semibold"
                      >
                        <UserCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                        <div className="min-w-0">
                          <span className="block font-bold">View / Edit Lead</span>
                          <span className="block text-[10px] text-emerald-600 font-normal truncate">
                            {(visitor.leadRecord.pipelineStage || "Active")} &bull; ${(visitor.leadRecord.dealValue ?? 0).toLocaleString()} &bull; Assigned: {visitor.leadRecord.assignedPersona || "Assigned"}
                          </span>
                        </div>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setIsMenuOpen(false);
                          setIsLeadModalOpen(true);
                        }}
                        className="w-full text-left px-3 py-2 rounded-xl text-indigo-700 hover:bg-indigo-50 flex items-center gap-2 transition cursor-pointer font-semibold"
                      >
                        <UserPlus className="w-4 h-4 text-indigo-600 shrink-0" />
                        <div className="min-w-0">
                          <span className="block font-bold">Add Lead</span>
                          <span className="block text-[10px] text-indigo-500 font-normal truncate">
                            Convert chat into CRM lead &amp; capture conversation history
                          </span>
                        </div>
                      </button>
                    )}


                    {/* JOIN CONVERSATION AS CO-AGENT (When claimed by another agent) */}
                    {isSpectatingOther && onJoinChat && (
                      <button
                        type="button"
                        disabled={isJoiningLeaving}
                        onClick={async () => {
                          if (isJoiningLeaving) return;
                          setIsJoiningLeaving(true);
                          setIsMenuOpen(false);
                          try {
                            await onJoinChat(visitor.id);
                            showNotice(`Joined conversation as ${currentRepDisplay}`);
                          } finally {
                            setIsJoiningLeaving(false);
                          }
                        }}
                        className="w-full text-left px-3 py-2 rounded-xl text-indigo-700 hover:bg-indigo-50 flex items-center gap-2 transition cursor-pointer font-medium disabled:opacity-50"
                      >
                        {isJoiningLeaving ? (
                          <Loader2 className="w-4 h-4 text-indigo-600 animate-spin shrink-0" />
                        ) : (
                          <Users className="w-4 h-4 text-indigo-600 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <span className="block font-bold">
                            {isJoiningLeaving ? "Joining..." : "Join Conversation as Co-Agent"}
                          </span>
                          <span className="block text-[10px] text-indigo-500 font-normal truncate">
                            Participate alongside {formatRepFromStaffList(visitor.assignedRepName, users, visitor.brandName || visitor.brandId, visitor.assignedRepId)}
                          </span>
                        </div>
                      </button>
                    )}

                    {/* LEAVE CHAT (Joined Co-Agent) */}
                    {isJoinedByMe && onLeaveChat && (
                      <button
                        type="button"
                        disabled={isJoiningLeaving}
                        onClick={async () => {
                          if (isJoiningLeaving) return;
                          setIsJoiningLeaving(true);
                          setIsMenuOpen(false);
                          try {
                            await onLeaveChat(visitor.id);
                            showNotice("Left chat session");
                          } finally {
                            setIsJoiningLeaving(false);
                          }
                        }}
                        className="w-full text-left px-3 py-2 rounded-xl text-slate-700 hover:bg-slate-100 flex items-center gap-2 transition cursor-pointer font-medium disabled:opacity-50"
                      >
                        {isJoiningLeaving ? (
                          <Loader2 className="w-4 h-4 text-slate-500 animate-spin shrink-0" />
                        ) : (
                          <LogOut className="w-4 h-4 text-slate-500 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <span className="block font-bold">
                            {isJoiningLeaving ? "Leaving..." : "Leave Co-Agent Chat"}
                          </span>
                        </div>
                      </button>
                    )}

                    {/* RELEASE TO FLOOR QUEUE (Claimed Closer or Owner/Lead) */}
                    {(isClaimedByMe || isOwner || isLead) && onReleaseChat && (
                      <button
                        type="button"
                        disabled={isReleasingChat}
                        onClick={async () => {
                          if (isReleasingChat) return;
                          setIsReleasingChat(true);
                          setIsMenuOpen(false);
                          try {
                            await onReleaseChat(visitor.id);
                            showNotice("Chat released to floor queue");
                          } finally {
                            setTimeout(() => setIsReleasingChat(false), 2000);
                          }
                        }}
                        className={`w-full text-left px-3 py-2 rounded-xl text-amber-700 hover:bg-amber-50 flex items-center gap-2 transition cursor-pointer font-medium ${
                          isReleasingChat ? "opacity-50 pointer-events-none" : ""
                        }`}
                      >
                        <UserMinus className="w-4 h-4 text-amber-600 shrink-0" />
                        <div className="min-w-0">
                          <span className="block font-bold">Release to Floor Queue</span>
                        </div>
                      </button>
                    )}

                    <div className="h-px bg-slate-100 my-1" />

                    {/* SHARE WORK SAMPLES & CASE STUDIES */}
                    <button
                      type="button"
                      onClick={() => {
                        setIsMenuOpen(false);
                        setIsWorkSamplesModalOpen(true);
                      }}
                      className="w-full text-left px-3 py-2 rounded-xl text-slate-700 hover:bg-indigo-50 hover:text-indigo-800 flex items-center gap-2 transition cursor-pointer font-medium"
                    >
                      <Paperclip className="w-4 h-4 text-indigo-600 shrink-0" />
                      <div className="min-w-0">
                        <span className="block font-bold">Share Work Samples &amp; Case Studies</span>
                      </div>
                    </button>

                    {/* SALES SCRIPTS LIBRARY */}
                    <button
                      type="button"
                      onClick={() => {
                        setIsMenuOpen(false);
                        onOpenScriptsLibrary?.();
                      }}
                      className="w-full text-left px-3 py-2 rounded-xl text-slate-700 hover:bg-amber-50 hover:text-amber-800 flex items-center gap-2 transition cursor-pointer font-medium"
                    >
                      <Zap className="w-4 h-4 text-amber-500 shrink-0" />
                      <div className="min-w-0">
                        <span className="block font-bold">Sales Scripts Library</span>
                      </div>
                    </button>

                    {/* PACKAGES LIBRARY & OFFERS */}
                    <button
                      type="button"
                      onClick={() => {
                        setIsMenuOpen(false);
                        setIsPackagesModalOpen(true);
                      }}
                      className="w-full text-left px-3 py-2 rounded-xl text-slate-700 hover:bg-indigo-50 hover:text-indigo-800 flex items-center gap-2 transition cursor-pointer font-medium"
                    >
                      <Package className="w-4 h-4 text-indigo-600 shrink-0" />
                      <div className="min-w-0">
                        <span className="block font-bold">Packages &amp; Pricing Offers</span>
                      </div>
                    </button>

                    {/* CHAT SUMMARY TIMELINE (AUTO-GENERATED ON CHAT END) */}
                    <button
                      type="button"
                      onClick={() => {
                        setIsMenuOpen(false);
                        setIsSummaryModalOpen(true);
                      }}
                      className="w-full text-left px-3 py-2 rounded-xl text-slate-700 hover:bg-indigo-50 hover:text-indigo-800 flex items-center gap-2 transition cursor-pointer font-medium"
                    >
                      <Sparkles className="w-4 h-4 text-indigo-600 shrink-0" />
                      <div className="min-w-0">
                        <span className="block font-bold">Chat Summary</span>
                        <span className="block text-[10px] text-slate-400 font-normal">
                          Auto bullet-point timeline
                        </span>
                      </div>
                    </button>

                    <div className="h-px bg-slate-100 my-1" />

                    {/* ONLINE VOICE CALL (Direct Browser Audio via Website Widget) */}
                    {(() => {
                      const isVisOnline = livePresence?.isOnline !== undefined ? livePresence.isOnline : visitor.isOnline;
                      const isThisOnCall = Boolean(activeCall && activeCall.visitorId === visitor.id);
                      const isAnotherOnCall = Boolean(activeCall && activeCall.visitorId !== visitor.id);
                      const cantCall = !canChat || !isVisOnline || isAnotherOnCall;
                      return (
                        <button
                          type="button"
                          disabled={cantCall && !isThisOnCall}
                          onClick={() => {
                            setIsMenuOpen(false);
                            if (isThisOnCall) {
                              endVoiceCall();
                            } else {
                              startVoiceCall({
                                visitorId: visitor.id,
                                visitorName: displayName,
                                brandName: visitor.brandName || "Publishing Desk",
                                callerPersona: currentPersona,
                                isVisitorOnline: Boolean(isVisOnline),
                              });
                            }
                          }}
                          className={`w-full text-left px-3 py-2 rounded-xl flex items-center gap-2 transition font-medium ${
                            isThisOnCall
                              ? "text-rose-700 hover:bg-rose-50 cursor-pointer"
                              : cantCall
                              ? "text-slate-400 bg-slate-50/50 cursor-not-allowed"
                              : "text-emerald-700 hover:bg-emerald-50 cursor-pointer"
                          }`}
                        >
                          {isThisOnCall ? (
                            <PhoneOff className="w-4 h-4 text-rose-600 shrink-0" />
                          ) : (
                            <PhoneCall className="w-4 h-4 text-emerald-600 shrink-0" />
                          )}
                          <div className="min-w-0">
                            <span className="block font-bold">
                              {isThisOnCall ? "End Active Online Voice Call" : "Start Online Voice Call"}
                            </span>
                            <span className="block text-[10px] font-normal truncate opacity-85">
                              {isThisOnCall
                                ? "Hang up active website audio session"
                                : !isVisOnline
                                ? "Visitor is offline right now"
                                : !canChat
                                ? "Join as Co-Agent first to call"
                                : "Rings visitor directly in website chat"}
                            </span>
                          </div>
                        </button>
                      );
                    })()}

                    {/* CALL AUTHOR PHONE NUMBER */}
                    <button
                      type="button"
                      onClick={() => {
                        setIsMenuOpen(false);
                        if (visitor.phone) {
                          window.open(`tel:${visitor.phone}`);
                          showNotice(`Dialing ${visitor.phone} via system dialer`);
                        } else {
                          showNotice("⚠️ No phone number provided by visitor yet");
                        }
                      }}
                      className="w-full text-left px-3 py-2 rounded-xl text-slate-700 hover:bg-slate-50 hover:text-indigo-600 flex items-center gap-2 transition cursor-pointer font-medium"
                    >
                      <Phone className="w-4 h-4 text-indigo-600 shrink-0" />
                      <div className="min-w-0">
                        <span className="block font-bold">Dial Phone Number</span>
                        {visitor.phone && (
                          <span className="block text-[10px] text-slate-500 font-normal truncate">
                            {visitor.phone}
                          </span>
                        )}
                      </div>
                    </button>

                    {/* DOWNLOAD TRANSCRIPT (.TXT) */}
                    <button
                      type="button"
                      onClick={() => {
                        setIsMenuOpen(false);
                        handleExportTranscript();
                      }}
                      className="w-full text-left px-3 py-2 rounded-xl text-slate-700 hover:bg-slate-50 hover:text-slate-900 flex items-center gap-2 transition cursor-pointer font-medium"
                    >
                      <Download className="w-4 h-4 text-slate-500 shrink-0" />
                      <div className="min-w-0">
                        <span className="block font-bold">Download Transcript (.txt)</span>
                      </div>
                    </button>

                    {/* BLACKLIST & BAN VISITOR */}
                    <button
                      type="button"
                      onClick={() => {
                        setIsMenuOpen(false);
                        setIsBanModalOpen(true);
                      }}
                      className="w-full text-left px-3 py-2 rounded-xl text-rose-700 hover:bg-rose-50 flex items-center gap-2 transition cursor-pointer font-medium"
                    >
                      <Ban className="w-4 h-4 text-rose-600 shrink-0" />
                      <div className="min-w-0">
                        <span className="block font-bold">Blacklist &amp; Ban Visitor / IP</span>
                        <span className="block text-[10px] text-rose-600 font-normal truncate">
                          Block abusive or competitor visitor from future chats
                        </span>
                      </div>
                    </button>

                    {/* DELETE VISITOR SESSION (Owner only) */}
                    {onDeleteVisitor && isOwner && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsMenuOpen(false);
                          if (visitor?.id) onDeleteVisitor(visitor.id);
                        }}
                        className="w-full text-left px-3 py-2 rounded-xl text-rose-700 hover:bg-rose-50 flex items-center gap-2 transition cursor-pointer font-medium"
                      >
                        <Trash2 className="w-4 h-4 text-rose-600 shrink-0" />
                        <div className="min-w-0">
                          <span className="block font-bold">Delete Visitor &amp; Chat Session</span>
                          <span className="block text-[10px] text-rose-600 font-normal truncate">
                            Permanently wipe session from system (Owner only)
                          </span>
                        </div>
                      </button>
                    )}

                    {/* RESOLVE & ARCHIVE CHAT */}
                    {onResolveChat && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsMenuOpen(false);
                          handleInitiateResolve();
                        }}
                        className="w-full text-left px-3 py-2 rounded-xl text-emerald-700 hover:bg-emerald-50 flex items-center gap-2 transition cursor-pointer font-medium"
                      >
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <div className="min-w-0">
                          <span className="block font-bold">Resolve &amp; Archive Chat</span>
                          <span className="block text-[10px] text-emerald-600 font-normal truncate">
                            Tag outcome and conclude live conversation
                          </span>
                        </div>
                      </button>
                    )}
                  </div>
                </div>
              </>,
              document.body
            )}

          {/* Window Controls: Minimize and Close */}
          {onMinimize && (
            <button
              type="button"
              onClick={onMinimize}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
              title="Minimize to bottom dock"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
          )}

          {onCloseChat && (
            <button
              type="button"
              onClick={onCloseChat}
              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
              title="Close chat window"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* 2B. Live In-Chat Online Voice Call Bar */}
      {activeCall && activeCall.visitorId === visitor.id && (
        <div className="px-3.5 py-2 bg-slate-900 text-white border-b border-slate-800 flex items-center justify-between gap-2.5 shrink-0 animate-in fade-in">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`w-7 h-7 rounded-xl flex items-center justify-center shrink-0 ${
                activeCall.state === "connected"
                  ? "bg-emerald-500/20 text-emerald-400 border border-emerald-400/30"
                  : "bg-indigo-500/20 text-indigo-300 border border-indigo-400/30"
              }`}
            >
              <PhoneCall className={`w-3.5 h-3.5 ${activeCall.state === "ringing" ? "animate-bounce" : ""}`} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-xs font-extrabold tracking-tight">
                  {activeCall.state === "requesting_mic"
                    ? "Requesting Microphone Access..."
                    : activeCall.state === "ringing"
                    ? "Ringing Visitor on Website..."
                    : activeCall.state === "connecting"
                    ? "Connecting Voice Audio..."
                    : `Voice Call Connected • ${formatCallDuration(activeCall.durationSeconds)}`}
                </span>
                {activeCall.isRemoteMuted && activeCall.state === "connected" && (
                  <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-300 border border-amber-400/30">
                    Visitor Muted
                  </span>
                )}
              </div>
              {activeCall.state === "connected" && (
                <div className="flex items-center gap-2 text-[10px] text-slate-300 mt-0.5">
                  <span className="inline-flex items-center gap-1">
                    <Mic className="w-2.5 h-2.5 text-emerald-400" />
                    <span>Mic</span>
                    <span className="w-10 h-1 rounded-full bg-slate-700 overflow-hidden inline-block">
                      <span
                        className="block h-full bg-emerald-400 transition-all"
                        style={{ width: `${Math.max(8, activeCall.localAudioLevel)}%` }}
                      />
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Volume2 className="w-2.5 h-2.5 text-sky-400" />
                    <span>Visitor</span>
                    <span className="w-10 h-1 rounded-full bg-slate-700 overflow-hidden inline-block">
                      <span
                        className="block h-full bg-sky-400 transition-all"
                        style={{ width: `${Math.max(8, activeCall.remoteAudioLevel)}%` }}
                      />
                    </span>
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={toggleMute}
              className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold flex items-center gap-1 cursor-pointer transition ${
                activeCall.isMuted
                  ? "bg-amber-500/20 border-amber-400/40 text-amber-200"
                  : "bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200"
              }`}
              title={activeCall.isMuted ? "Unmute your mic" : "Mute your mic"}
            >
              {activeCall.isMuted ? <MicOff className="w-3 h-3" /> : <Mic className="w-3 h-3" />}
              <span>{activeCall.isMuted ? "Unmute" : "Mute"}</span>
            </button>
            <button
              type="button"
              onClick={() => endVoiceCall()}
              className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-extrabold flex items-center gap-1 cursor-pointer transition"
              title="Hang up voice call"
            >
              <PhoneOff className="w-3 h-3" />
              <span>End</span>
            </button>
          </div>
        </div>
      )}

      {/* 2C. Repeat Visitor Past Chat History Accordion */}
      {floorSettings?.enableRepeatVisitorHistory !== false && pastVisitorSessions.length > 0 && (
        <div className="bg-amber-50/80 border-b border-amber-200/70 text-[11px] text-amber-900 shrink-0">
          <div
            onClick={() => setIsHistoryAccordionOpen(!isHistoryAccordionOpen)}
            className="px-3.5 py-1.5 flex items-center justify-between cursor-pointer hover:bg-amber-100/70 transition select-none"
          >
            <div className="flex items-center gap-2">
              <History className="w-3.5 h-3.5 text-amber-700 shrink-0" />
              <span className="font-bold text-amber-950">
                Returning Visitor ({pastVisitorSessions.length} Past Conversation{pastVisitorSessions.length > 1 ? "s" : ""})
              </span>
              <span className="text-[10px] bg-amber-200/80 text-amber-800 font-extrabold px-1.5 py-0.5 rounded-full uppercase tracking-wider">
                Cross-Session History
              </span>
            </div>
            <div className="flex items-center gap-1 text-[11px] font-semibold text-amber-800">
              <span>{isHistoryAccordionOpen ? "Hide History" : "View Past Chats"}</span>
              {isHistoryAccordionOpen ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </div>
          </div>

          {isHistoryAccordionOpen && (
            <div className="p-3 bg-amber-50/50 space-y-2 border-t border-amber-200/60 max-h-56 overflow-y-auto chat-scrollbar">
              {pastVisitorSessions.map((session, idx) => {
                const isTranscriptOpen = expandedSessionTranscriptId === session.id;
                return (
                  <div
                    key={session.id || idx}
                    className="bg-white rounded-xl border border-amber-200/80 p-2.5 shadow-2xs space-y-1.5 text-slate-800"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-xs text-slate-900">
                          {new Date(session.createdAt).toLocaleDateString([], {
                            month: "short",
                            day: "numeric",
                            year: "numeric",
                          })}
                        </span>
                        <span className="text-[10px] text-slate-400 font-mono">
                          {new Date(session.createdAt).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                        <span className="text-[10px] bg-slate-100 text-slate-600 px-1.5 py-0.2 rounded font-medium">
                          {session.brandName}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {session.csatRating && (
                          <span className="text-[10px] font-bold text-amber-600 flex items-center gap-0.5 bg-amber-50 px-1.5 py-0.2 rounded">
                            <Star className="w-3 h-3 fill-amber-400 text-amber-500" />
                            {session.csatRating}★
                          </span>
                        )}
                        {session.resolutionDisposition && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                            {session.resolutionDisposition}
                          </span>
                        )}
                      </div>
                    </div>

                    {session.assignedRepName && (
                      <div className="text-[10px] text-slate-500">
                        Handled by:{" "}
                        <strong className="text-slate-700">
                          {formatRepFromStaffList(session.assignedRepName, users, session.brandName || visitor.brandName)}
                        </strong>
                      </div>
                    )}

                    {session.resolutionNotes && (
                      <div className="text-[11px] text-slate-600 bg-slate-50 p-1.5 rounded-lg border border-slate-100 italic">
                        &ldquo;{session.resolutionNotes}&rdquo;
                      </div>
                    )}

                    {/* Transcript Preview Toggle */}
                    {session.previewMessages && session.previewMessages.length > 0 && (
                      <div>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedSessionTranscriptId(
                              isTranscriptOpen ? null : session.id
                            )
                          }
                          className="text-[10px] font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1 cursor-pointer"
                        >
                          <BookOpen className="w-3 h-3" />
                          <span>
                            {isTranscriptOpen
                              ? "Hide Past Transcript"
                              : `Show Past Transcript (${session.previewMessages.length} msgs)`}
                          </span>
                        </button>

                        {isTranscriptOpen && (
                          <div className="mt-1.5 p-2 bg-slate-900 text-slate-200 rounded-lg text-[10px] space-y-1 max-h-36 overflow-y-auto font-mono">
                            {session.previewMessages.map((m: any, mIdx: number) => (
                              <div key={m.id || mIdx} className="leading-tight">
                                <span
                                  className={
                                    m.senderType === "author"
                                      ? "text-emerald-400 font-bold"
                                      : "text-sky-300 font-bold"
                                  }
                                >
                                  [{m.timestamp}]{" "}
                                  {m.senderType === "author"
                                    ? m.senderName
                                    : formatRepFromStaffList(m.senderName, users, session.brandName || visitor.brandName)}
                                  :
                                </span>{" "}
                                <span>{m.content}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 3. Message Stream (Strictly Scrollable Area) */}
      <div ref={messagesContainerRef} className="flex-1 overflow-y-auto p-3.5 space-y-3 bg-slate-50/40 chat-scrollbar">
        {isLoadingMessages && messages.length === 0 ? (
          <ChatMessageSkeleton />
        ) : messagesError && messages.length === 0 ? (
          <div className="max-w-sm mx-auto my-8">
            <ErrorStateCard
              title="Chat History Paused"
              message={messagesError}
              onRetry={onRetryMessages}
            />
          </div>
        ) : messages.length === 0 ? (
          /* Clean Modern Author Card / Suggested Starters */
          (() => {
            const visitorGenre =
              visitor.manuscript?.genre ||
              visitor.books?.[0]?.genre ||
              visitor.leadRecord?.genre ||
              "";
            const starterLabel = displayName || visitor.authorName || "Visitor";
            const initials = starterLabel
              .split(" ")
              .filter(Boolean)
              .map(n => n[0])
              .join("")
              .slice(0, 2)
              .toUpperCase() || "V";
            return (
              <div className="mx-auto max-w-sm my-6 p-5 rounded-3xl bg-white border border-slate-200/80 shadow-xs text-center animate-in fade-in">
                <div
                  className="w-10 h-10 rounded-2xl mx-auto flex items-center justify-center font-bold text-xs mb-2 border shadow-2xs"
                  style={{
                    backgroundColor: hexToRgba(brandColor, 0.1),
                    color: brandColor,
                    borderColor: hexToRgba(brandColor, 0.25),
                  }}
                >
                  {initials}
                </div>
                <h4 className="font-extrabold text-slate-900 text-xs">{starterLabel}</h4>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Browsing <strong>{visitor.brandName || "Website"}</strong>
                  {visitorGenre ? <> &bull; {visitorGenre}</> : null}
                </p>

                <div className="mt-3 pt-3 border-t border-slate-100 text-left">
                  <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider block mb-1.5">
                    Quick Pitch Starters
                  </span>
                  <div className="space-y-1">
                    <button
                      type="button"
                      onClick={() =>
                        setInputText(
                          visitorGenre
                            ? `Hello! Welcome to ${visitor.brandName}. Are you planning to release your ${visitorGenre} manuscript this year?`
                            : `Hello! Welcome to ${visitor.brandName}. Are you planning to publish your manuscript this year?`
                        )
                      }
                      className="w-full text-left p-2 rounded-xl bg-slate-50 hover:bg-slate-100/90 text-slate-700 text-[11px] transition cursor-pointer border border-slate-200/60"
                    >
                      &ldquo;Hello! Welcome to {visitor.brandName}. Are you releasing this year?&rdquo;
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setInputText(
                          visitorGenre
                            ? `Hi there, I see you're checking our ${visitorGenre} packages. Do you have a completed draft ready?`
                            : `Hi there, welcome to ${visitor.brandName}. Do you have a manuscript or publishing project you're currently working on?`
                        )
                      }
                      className="w-full text-left p-2 rounded-xl bg-slate-50 hover:bg-slate-100/90 text-slate-700 text-[11px] transition cursor-pointer border border-slate-200/60"
                    >
                      {visitorGenre
                        ? `“Hi there, I see you're checking our ${visitorGenre} packages...”`
                        : `“Hi there, welcome to ${visitor.brandName}. Do you have a manuscript ready...”`}
                    </button>
                  </div>
                </div>
              </div>
            );
          })()
        ) : (
          deduplicatedMessages.map(msg => {
            const isRepSender = msg.senderType === "rep";
            const isAuthorSender = msg.senderType === "author";
            const isFirstUnread = firstUnreadMessageId ? msg.id === firstUnreadMessageId : false;

            const unreadDivider = isFirstUnread ? (
              <div key={`unread-divider-${msg.id}`} className="relative flex py-2 items-center justify-center my-3 select-none">
                <div className="flex-grow border-t" style={{ borderColor: hexToRgba(brandColor, 0.3) }}></div>
                <span
                  className="flex-shrink mx-3 px-3 py-1 bg-white text-[10px] font-black uppercase tracking-wider rounded-full shadow-2xs flex items-center gap-1.5 border"
                  style={{
                    borderColor: hexToRgba(brandColor, 0.35),
                    color: brandColor,
                    boxShadow: `0 0 0 2px ${hexToRgba(brandColor, 0.1)}`,
                  }}
                >
                  <span className="w-1.5 h-1.5 rounded-full animate-ping" style={{ backgroundColor: brandColor }}></span>
                  <span>{unreadCount && unreadCount > 1 ? `${unreadCount} Unread Messages` : "New Messages"}</span>
                </span>
                <div className="flex-grow border-t" style={{ borderColor: hexToRgba(brandColor, 0.3) }}></div>
              </div>
            ) : null;

            const isSystemSender =
              msg.senderType === "system" ||
              msg.content?.startsWith("[Staff Joined]") ||
              msg.content?.startsWith("[Chat Released]") ||
              msg.content?.startsWith("[Staff Left]") ||
              msg.content?.startsWith("[Chat Transferred]") ||
              msg.content?.startsWith("[Auto-Reroute]") ||
              msg.content?.startsWith("[Chat Resolved]") ||
              msg.content?.startsWith("[Floor Coverage Required]") ||
              msg.content?.startsWith("[Lead Created]") ||
              msg.content?.startsWith("[Auto-Transcript Dispatched]") ||
              msg.content?.includes("[Voice Call]") ||
              msg.content?.includes("joined the chat") ||
              msg.content?.includes("joined the conversation");

            // 4B. Zendesk-Style System Events (Joined, Left, Released, Transferred, Coverage, Closed)
            if (isSystemSender) {
              let displayContent = msg.content
                .replace(/^\[Staff Joined\]:\s*/i, "")
                .replace(/^\[Chat Released\]:\s*/i, "")
                .replace(/^\[Staff Left\]:\s*/i, "")
                .replace(/^\[Chat Transferred\]:\s*/i, "")
                .replace(/^\[Auto-Reroute\]:\s*/i, "")
                .replace(/^\[Chat Resolved\]:\s*/i, "")
                .replace(/^\[Floor Coverage Required\]:\s*/i, "Floor coverage: ")
                .replace(/^\[Lead Created\]:\s*/i, "")
                .replace(/^\[Auto-Transcript Dispatched\]:\s*/i, "")
                .replace(/^📞\s*\[Voice Call\]:\s*/i, "")
                .replace(/\s*Available closers please assist\.?/i, "")
                .replace(/\s+has joined the conversation as co-agent\.?/i, " joined the chat")
                .replace(/\s+(?:has\s+)?left the chat session\.?/i, " left the chat")
                .replace(/Available for any closer to claim\.?/i, "")
                .trim();

              let EventIcon = Info;
              let iconColor = "text-slate-400";
              let badgeBorder = "border-slate-200/90";
              let badgeBg = "bg-slate-100/90";

              if (/visited again|returned online|returned to tab/i.test(msg.content)) {
                EventIcon = Radio;
                iconColor = "text-emerald-600";
                badgeBorder = "border-emerald-200/90";
                badgeBg = "bg-emerald-50/90";
              } else if (/switched tab/i.test(msg.content)) {
                EventIcon = Clock;
                iconColor = "text-amber-600";
                badgeBorder = "border-amber-200/90";
                badgeBg = "bg-amber-50/90";
              } else if (/joined/i.test(msg.content)) {
                EventIcon = UserPlus;
                iconColor = "text-indigo-600";
                badgeBorder = "border-indigo-200/80";
                badgeBg = "bg-indigo-50/80";
              } else if (/released/i.test(msg.content)) {
                EventIcon = UserMinus;
                iconColor = "text-amber-600";
                badgeBorder = "border-amber-200/80";
                badgeBg = "bg-amber-50/80";
              } else if (/left/i.test(msg.content)) {
                EventIcon = LogOut;
                iconColor = "text-slate-500";
                badgeBorder = "border-slate-200/90";
                badgeBg = "bg-slate-100/90";
              } else if (/transfer/i.test(msg.content)) {
                EventIcon = ArrowRight;
                iconColor = "text-sky-600";
                badgeBorder = "border-sky-200/80";
                badgeBg = "bg-sky-50/80";
              } else if (/declined.*voice call|missed.*voice call|could not connect|cancelled.*voice call/i.test(msg.content)) {
                EventIcon = PhoneMissed;
                iconColor = "text-rose-600";
                badgeBorder = "border-rose-200/90";
                badgeBg = "bg-rose-50/90";
              } else if (/voice call/i.test(msg.content)) {
                EventIcon = PhoneCall;
                iconColor = "text-emerald-600";
                badgeBorder = "border-emerald-200/90";
                badgeBg = "bg-emerald-50/90";
              } else if (/resolved|closed/i.test(msg.content)) {
                EventIcon = CheckCircle2;
                iconColor = "text-emerald-600";
                badgeBorder = "border-emerald-200/80";
                badgeBg = "bg-emerald-50/80";
              }

              return (
                <React.Fragment key={msg.id}>
                  {unreadDivider}
                  <div className="flex items-center justify-center my-2.5 select-none animate-in fade-in">
                    <div className="flex-grow border-t border-slate-200/80"></div>
                    <div className={`mx-3 px-3 py-1 rounded-full border ${badgeBorder} ${badgeBg} flex items-center gap-1.5 text-[11px] font-medium text-slate-700 shadow-2xs`}>
                      <EventIcon className={`w-3.5 h-3.5 ${iconColor} shrink-0`} />
                      <span className="font-semibold">{displayContent}</span>
                      <span className="text-[10px] text-slate-400 font-mono ml-1">• {msg.timestamp}</span>
                    </div>
                    <div className="flex-grow border-t border-slate-200/80"></div>
                  </div>
                </React.Fragment>
              );
            }

          // 4C. Visitor / Customer Message (Left)
          if (isAuthorSender) {
            const rawVisitorLabel = isVisitorLead(visitor)
              ? displayName
              : msg.senderName.startsWith("Visitor")
              ? msg.senderName
              : displayName;
            const visitorLabel = /^Author$/i.test((rawVisitorLabel || "").trim()) ? "Visitor" : rawVisitorLabel;
            return (
              <React.Fragment key={msg.id}>
                {unreadDivider}
                <div className="flex items-start gap-2 max-w-md">
                  <div className="w-6 h-6 rounded-full bg-slate-200 text-slate-700 font-bold text-[9px] flex items-center justify-center shrink-0">
                    {visitorLabel
                      .split(" ")
                      .map(n => n[0])
                      .join("")
                      .slice(0, 2)}
                  </div>
                  <div>
                    <div className="bg-white border border-slate-200/90 rounded-2xl rounded-tl-xs p-2.5 text-xs text-slate-800 shadow-2xs leading-relaxed">
                      {msg.fileAttachment && isRichCardAttachment(msg.fileAttachment) ? (
                        <ChatRichCard
                          attachment={msg.fileAttachment}
                          viewerRole="rep"
                          brandColor={brandColor}
                        />
                      ) : (
                        msg.content
                      )}
                    </div>
                    <span className="text-[9px] text-slate-400 block mt-0.5 ml-1 font-mono">
                      {visitorLabel} &bull; {msg.timestamp}
                    </span>
                  </div>
                </div>
              </React.Fragment>
            );
          }

          // 4D. Rep Message (Right) with Optional Rich Card or File Attachment Card
          const isRichRepCard = Boolean(msg.fileAttachment && isRichCardAttachment(msg.fileAttachment));
          return (
            <React.Fragment key={msg.id}>
              {unreadDivider}
              <div className="flex items-start justify-end gap-2 max-w-md ml-auto">
                <div className="space-y-1">
                  {isRichRepCard && msg.fileAttachment ? (
                    <ChatRichCard
                      attachment={msg.fileAttachment}
                      viewerRole="rep"
                      brandColor={brandColor}
                      alreadySubmittedOptions={
                        msg.fileAttachment.selectionMenu?.menuId
                          ? submittedSelectionByMenuId.get(msg.fileAttachment.selectionMenu.menuId)
                          : undefined
                      }
                    />
                  ) : (
                    <div
                      className="rounded-2xl rounded-tr-xs p-2.5 text-xs shadow-xs leading-relaxed whitespace-pre-wrap"
                      style={{ backgroundColor: brandColor, color: repTextColor }}
                    >
                      {msg.content && <p>{msg.content}</p>}

                      {/* Attached File Preview & Download Card */}
                      {msg.fileAttachment && (() => {
                        const att = msg.fileAttachment;
                        const fileUrl = att.previewUrl || "";
                        const isImage = /\.(png|jpg|jpeg|gif|webp|svg)$/i.test(att.fileName || "") ||
                          ["png", "jpg", "jpeg", "gif", "webp", "svg"].includes((att.fileType || "").toLowerCase());
                        const downloadHref = fileUrl
                          ? `${fileUrl}${fileUrl.includes("?") ? "&" : "?"}download=1&name=${encodeURIComponent(att.fileName)}`
                          : "";
                        return (
                          <div className={`${msg.content ? "mt-2" : ""} p-2 rounded-xl bg-white/10 border border-white/20 space-y-2 text-left`}>
                            {isImage && fileUrl && (
                              <a href={fileUrl} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg border border-white/20 bg-black/10">
                                <img
                                  src={fileUrl}
                                  alt={att.fileName}
                                  className="max-h-40 w-full object-contain"
                                />
                              </a>
                            )}
                            <div className="flex items-center justify-between gap-2.5">
                              <div className="flex items-center gap-2 min-w-0">
                                <div className="w-7 h-7 rounded-lg bg-white/20 flex items-center justify-center text-white shrink-0">
                                  <FileText className="w-3.5 h-3.5" />
                                </div>
                                <div className="min-w-0">
                                  <p className="font-bold text-white text-[10px] truncate">
                                    {att.fileName}
                                  </p>
                                  <span className="text-[9px] opacity-80 font-mono">
                                    {att.fileSize}{att.category ? ` • ${att.category}` : ""}
                                  </span>
                                </div>
                              </div>
                              {fileUrl && (
                                <div className="flex items-center gap-1 shrink-0">
                                  <a
                                    href={fileUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="px-2 py-0.5 rounded-lg bg-white/20 hover:bg-white/30 text-white font-bold text-[9px] shrink-0 transition flex items-center gap-1"
                                    title="Open file"
                                  >
                                    <ExternalLink className="w-2.5 h-2.5" />
                                    <span>Open</span>
                                  </a>
                                  <a
                                    href={downloadHref}
                                    download={att.fileName}
                                    onClick={() => showNotice(`Downloading: ${att.fileName}`)}
                                    className="px-2 py-0.5 rounded-lg bg-white hover:bg-slate-50 font-bold text-[9px] shrink-0 transition flex items-center gap-1 shadow-xs"
                                    style={{ color: brandColor }}
                                    title="Download file"
                                  >
                                    <Download className="w-2.5 h-2.5" />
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
                  <span className="text-[9px] text-slate-400 block text-right mt-0.5 mr-1 font-mono">
                    {formatRepFromStaffList(msg.senderName, users, visitor?.brandName || visitor?.brandId)} &bull; {msg.timestamp}
                  </span>
                </div>
                <div
                  className="w-6 h-6 rounded-full font-bold text-[9px] flex items-center justify-center shrink-0 shadow-2xs"
                  style={{ backgroundColor: brandColor, color: repTextColor }}
                >
                  {msg.senderName
                    .split(" ")
                    .map(n => n[0])
                    .join("")
                    .slice(0, 2)}
                </div>
              </div>
            </React.Fragment>
          );
          })
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* 5. Docked Chat Composer (Single-Line Unified Bar with Auto-Expanding Multiline) */}
      <div className="p-2.5 bg-white border-t border-slate-200 shrink-0 relative">
        {/* Slash Command `/` Autocomplete Popover */}
        {showSlashPopover && matchingScripts.length > 0 && (
          <div className="absolute left-2.5 right-2.5 bottom-full mb-2 bg-white rounded-2xl border border-slate-200 shadow-xl overflow-hidden z-40 animate-in fade-in slide-in-from-bottom-2">
            <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-100 flex items-center justify-between text-[10px] text-slate-600 font-semibold">
              <span className="flex items-center gap-1 font-bold" style={{ color: brandColor }}>
                <Zap className="w-3 h-3 text-amber-500" />
                Sales Scripts (Type shortcut or arrows)
              </span>
              <span className="text-[9px] text-slate-400 font-mono">
                &uarr; &darr; navigate &bull; Enter insert &bull; Esc dismiss
              </span>
            </div>
            <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 chat-scrollbar">
              {matchingScripts.map((script, idx) => {
                const parsed = parseScriptContent(script.content);
                return (
                  <button
                    key={script.id}
                    type="button"
                    onClick={() => handleSelectScript(script.content)}
                    onMouseEnter={() => setSelectedScriptIndex(idx)}
                    className="w-full text-left p-2.5 transition flex items-start gap-2 cursor-pointer hover:bg-slate-50"
                    style={selectedScriptIndex === idx ? { backgroundColor: hexToRgba(brandColor, 0.08) } : undefined}
                  >
                    <code
                      className="text-[10px] font-mono font-bold px-1.5 py-0.2 rounded shrink-0 border"
                      style={{
                        backgroundColor: hexToRgba(brandColor, 0.12),
                        color: brandColor,
                        borderColor: hexToRgba(brandColor, 0.25),
                      }}
                    >
                      {script.shortcut}
                    </code>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-800 truncate">
                          {script.title}
                        </span>
                        {parsed.isMenu && (
                          <span className="inline-flex items-center gap-1 text-[9px] font-bold px-1.5 py-0.2 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 shrink-0">
                            <ListChecks className="w-2.5 h-2.5" />
                            <span>Menu</span>
                          </span>
                        )}
                      </div>
                      <p className="text-[10px] text-slate-500 line-clamp-1 mt-0.5">
                        {parsed.isMenu ? parsed.summary : parsed.text}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* On-the-spot Clickable Selection Menu Builder Popover */}
        {isSelectionMenuBuilderOpen && (
          <div className="absolute left-2.5 right-2.5 bottom-full mb-2 bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden z-40 animate-in fade-in slide-in-from-bottom-2">
            <div className="px-3.5 py-2.5 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-extrabold">
                <ListChecks className="w-4 h-4 text-emerald-400" />
                <span>Send Interactive Selection Menu</span>
              </div>
              <button
                type="button"
                disabled={isSendingMenu}
                onClick={() => setIsSelectionMenuBuilderOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3.5 space-y-3 max-h-80 overflow-y-auto chat-scrollbar">
              <SelectionMenuBuilder
                question={menuBuilderQuestion}
                onQuestionChange={setMenuBuilderQuestion}
                options={menuBuilderOptions}
                onOptionsChange={setMenuBuilderOptions}
                allowMultiple={menuBuilderAllowMultiple}
                onAllowMultipleChange={setMenuBuilderAllowMultiple}
                compact
              />
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={isSendingMenu}
                  onClick={() => setIsSelectionMenuBuilderOpen(false)}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isSendingMenu || !menuBuilderQuestion.trim() || menuBuilderOptions.length === 0}
                  onClick={handleSendSelectionMenu}
                  className="px-3.5 py-1.5 rounded-xl text-white text-xs font-extrabold flex items-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  style={{ backgroundColor: brandColor }}
                >
                  {isSendingMenu ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  <span>{isSendingMenu ? "Sending..." : "Send Menu to Visitor"}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Live Typing Sneak Peek Preview */}
        {liveTypingText && (
          <div className="mb-2 px-3 py-1.5 rounded-xl bg-amber-50/90 border border-amber-200/90 text-amber-900 text-xs flex items-center justify-between gap-2 animate-in fade-in slide-in-from-bottom-1 shadow-2xs">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="flex items-center gap-1 shrink-0 text-amber-700 font-extrabold text-[10px] uppercase tracking-wider">
                <span className="w-2 h-2 rounded-full bg-amber-500 animate-ping" />
                <span>Live Sneak Peek:</span>
              </span>
              <span className="text-slate-800 font-medium italic truncate">
                &ldquo;{liveTypingText}&rdquo;
              </span>
            </div>
            <span className="text-[9px] font-bold text-amber-600 shrink-0">Visitor typing in real time</span>
          </div>
        )}

        {/* Live Reconnected Status while Chatting */}
        {(() => {
          const isVisOnline = livePresence?.isOnline !== undefined ? livePresence.isOnline : visitor.isOnline;
          const isVisTabFocused = livePresence?.isTabFocused !== undefined ? livePresence.isTabFocused : visitor.isTabFocused;
          if (!isVisOnline || isVisTabFocused === false) {
            return null;
          }
          if (returnedAt && returnedAt > acknowledgedReturnTs && Date.now() - returnedAt < 20000) {
            return (
              <div className="mb-2 px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-[11px] flex items-center justify-between gap-2 animate-in fade-in slide-in-from-bottom-1">
                <span className="flex items-center gap-1.5 truncate font-semibold">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping shrink-0" />
                  <span className="truncate">
                    <strong>{displayName}</strong> is back online on the website
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => setAcknowledgedReturnTs(returnedAt)}
                  className="p-0.5 rounded-md text-emerald-700 hover:bg-emerald-100 shrink-0 cursor-pointer transition"
                  title="Dismiss"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          }
          return null;
        })()}

        {isSpectatingOther && (
          <div className="mb-2 px-3 py-1.5 rounded-xl bg-slate-100 border border-slate-200 text-slate-600 text-[11px] flex items-center justify-between gap-2 animate-in fade-in">
            <div className="flex items-center gap-1.5 min-w-0">
              <Eye className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <span>
                Spectating chat of{" "}
                <strong>
                  {visitor.assignedRepName
                    ? formatRepFromStaffList(visitor.assignedRepName, users, visitor.brandName || visitor.brandId, visitor.assignedRepId)
                    : "Assigned Closer"}
                </strong>{" "}
                • Click Join as Co-Agent to participate
              </span>
            </div>
            {onJoinChat && (
              <button
                type="button"
                disabled={isJoiningLeaving}
                onClick={async () => {
                  if (isJoiningLeaving) return;
                  setIsJoiningLeaving(true);
                  try {
                    await onJoinChat(visitor.id);
                    showNotice(`Joined conversation as ${currentRepDisplay}`);
                  } finally {
                    setIsJoiningLeaving(false);
                  }
                }}
                className="inline-flex items-center gap-1 text-[10px] font-bold text-indigo-600 hover:text-indigo-800 bg-white px-2 py-0.5 rounded-lg border border-slate-200 shadow-2xs hover:bg-slate-50 transition cursor-pointer disabled:opacity-60 disabled:cursor-wait"
              >
                {isJoiningLeaving && <Loader2 className="w-3 h-3 animate-spin" />}
                <span>{isJoiningLeaving ? "Joining..." : "Join as Co-Agent"}</span>
              </button>
            )}
          </div>
        )}

        <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-1.5 focus-within:bg-white focus-within:border-slate-300 transition">
          <form onSubmit={handleSend} className="flex items-end gap-1.5">
            {/* Attachment & Contract Buttons on the left */}
            <button
              type="button"
              onClick={() => setIsWorkSamplesModalOpen(true)}
              className="p-2 rounded-xl hover:bg-slate-200/70 text-slate-500 hover:text-slate-700 transition cursor-pointer shrink-0 mb-0.5"
              title="Attach work sample or upload file"
            >
              <Paperclip className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setIsSendContractModalOpen(true)}
              className="p-2 rounded-xl hover:bg-emerald-100/80 text-emerald-700 hover:text-emerald-900 transition cursor-pointer shrink-0 mb-0.5"
              title="Prepare & Send Contract PDF"
            >
              <FileSignature className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setIsSendPaymentModalOpen(true)}
              className="p-2 rounded-xl hover:bg-amber-100/80 text-amber-700 hover:text-amber-900 transition cursor-pointer shrink-0 mb-0.5"
              title="Create & Send Payment Link"
            >
              <CreditCard className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setIsPackagesModalOpen(true)}
              className="p-2 rounded-xl hover:bg-indigo-100/80 text-indigo-700 hover:text-indigo-900 transition cursor-pointer shrink-0 mb-0.5"
              title="Packages Library & Custom Offers"
            >
              <Package className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setIsSelectionMenuBuilderOpen((prev) => !prev)}
              className={`p-2 rounded-xl transition cursor-pointer shrink-0 mb-0.5 ${
                isSelectionMenuBuilderOpen
                  ? "bg-violet-100 text-violet-900"
                  : "hover:bg-violet-100/80 text-violet-700 hover:text-violet-900"
              }`}
              title="Send Interactive Selection Menu (Clickable Options)"
            >
              <ListChecks className="w-4 h-4" />
            </button>

            {/* Auto-expanding Multiline Textarea */}
            <div className="flex-1 min-w-0 py-1">
              <textarea
                ref={textareaRef}
                rows={1}
                value={inputText}
                onChange={handleInputChange}
                onKeyDown={handleKeyDown}
                placeholder={isSpectatingOther ? `Type to join & message ${displayName}...` : `Type / for scripts, or message ${displayName}...`}
                className="w-full bg-transparent text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none resize-none max-h-32 leading-relaxed chat-scrollbar"
                style={{ minHeight: "22px" }}
              />
            </div>

            {/* Send Button on the right in the same line (Icon only) */}
            <button
              type="submit"
              disabled={!inputText.trim()}
              title="Send message (Enter)"
              className={`w-8 h-8 rounded-xl transition flex items-center justify-center cursor-pointer shrink-0 mb-0.5 ${
                !inputText.trim()
                  ? "bg-slate-200 text-slate-400 cursor-not-allowed"
                  : "shadow-xs"
              }`}
              style={{
                backgroundColor: inputText.trim() ? brandColor : undefined,
                color: inputText.trim() ? repTextColor : undefined,
              }}
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      </div>

      {/* Modal for Work Samples & Private Files */}
      <WorkSamplesModal
        isOpen={isWorkSamplesModalOpen}
        onClose={() => setIsWorkSamplesModalOpen(false)}
        authorName={displayName}
        brandName={visitor.brandName}
        onSendAttachment={(attachment, companionText) => {
          onSendAttachment(attachment, companionText);
          showNotice(`Sent '${attachment.fileName}' to ${displayName}`);
        }}
      />

      {/* Modal for Sending Customized Contract PDF in Chat */}
      <SendContractModal
        isOpen={isSendContractModalOpen}
        onClose={() => setIsSendContractModalOpen(false)}
        mode="chat"
        leadContext={
          visitor.leadRecord
            ? buildLeadContextFromLead({
                ...visitor.leadRecord,
                visitorId: visitor.id,
                brandId: visitor.brandId,
                brandName: visitor.brandName,
              })
            : {
                visitorId: visitor.id,
                clientName: displayName,
                clientEmail: visitor.email || null,
                clientPhone: visitor.phone || null,
                clientAddress:
                  [visitor.locationCity, visitor.locationStateOrCountry].filter(Boolean).join(", ") || null,
                bookTitle: visitor.books?.[0]?.title || null,
                genre: visitor.manuscript?.genre || visitor.books?.[0]?.genre || null,
                brandId: visitor.brandId || null,
                brandName: visitor.brandName || null,
              }
        }
        onSentToChat={(attachment, companionText) => {
          onSendAttachment(attachment, companionText);
          showNotice(`Sent contract '${attachment.fileName}' to ${displayName}`);
        }}
      />

      {/* Modal for Generating & Sending Payment Link in Chat */}
      <SendPaymentLinkModal
        isOpen={isSendPaymentModalOpen}
        onClose={() => {
          setIsSendPaymentModalOpen(false);
          setPaymentPackageHandoff(null);
        }}
        mode="chat"
        initialPackage={paymentPackageHandoff}
        leadContext={
          visitor.leadRecord
            ? buildPaymentContextFromLead({
                ...visitor.leadRecord,
                visitorId: visitor.id,
                brandId: visitor.brandId,
                brandName: visitor.brandName,
              })
            : {
                visitorId: visitor.id,
                clientName: displayName,
                clientEmail: visitor.email || null,
                clientPhone: visitor.phone || null,
                bookTitle: visitor.books?.[0]?.title || null,
                brandId: visitor.brandId || null,
                brandName: visitor.brandName || null,
              }
        }
        onSentToChat={(messageText, pl) => {
          onSendMessage(messageText);
          setPaymentPackageHandoff(null);
          showNotice(`Sent payment link (${pl.referenceCode}) to ${displayName}`);
        }}
      />

      {/* Modal for Packages Library, On-The-Spot Custom Packages & Offers */}
      <PackagesModal
        isOpen={isPackagesModalOpen}
        onClose={() => setIsPackagesModalOpen(false)}
        mode="chat"
        leadContext={{
          leadId: visitor.leadRecord?.id || null,
          visitorId: visitor.id,
          clientName: displayName,
          clientEmail: visitor.email || null,
          clientPhone: visitor.phone || null,
          bookTitle: visitor.books?.[0]?.title || null,
          brandId: visitor.brandId || null,
          brandName: visitor.brandName || null,
        }}
        onSentToChat={(messageText, pkgSummary, richAttachment) => {
          if (richAttachment) {
            onSendAttachment(richAttachment, messageText);
          } else {
            onSendMessage(messageText);
          }
          showNotice(`Sent package '${pkgSummary.packageName}' to ${displayName}`);
        }}
        onCreatePaymentLink={(handoff) => {
          setPaymentPackageHandoff(handoff);
          setIsSendPaymentModalOpen(true);
        }}
      />

      {/* Modal for Automatic End-of-Conversation Chat Summary Timeline */}
      <ChatSummaryModal
        isOpen={isSummaryModalOpen}
        onClose={() => setIsSummaryModalOpen(false)}
        visitorId={visitor.id}
        visitorName={displayName}
        brandName={visitor.brandName || "Publishing Agency"}
      />

      {/* Modal for Add Lead / View Lead Details with Chat Transcript */}
      <ErrorBoundary fallbackTitle="Lead Intake Modal" onReset={() => setIsLeadModalOpen(false)}>
        <AddLeadModal
          isOpen={isLeadModalOpen}
          onClose={() => setIsLeadModalOpen(false)}
          visitor={visitor}
          currentUser={currentUser}
          chatTranscript={compiledTranscript}
          onSaveLead={async (leadRecord, vId, routing) => {
            const savedResult = await onSaveLead?.(leadRecord, vId, routing);
            if (savedResult !== false) {
              setIsLeadModalOpen(false);
              showNotice(`Lead "${leadRecord.fullName}" saved & transcript recorded`);
            }
          }}
        />
      </ErrorBoundary>

      {/* Modal for Blacklisting & Banning Visitor / IP */}
      {isBanModalOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-in fade-in">
          <div className="bg-white rounded-3xl max-w-sm w-full p-6 shadow-2xl border border-slate-200 space-y-4 animate-in zoom-in-95 text-slate-900">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                <Ban className="w-4 h-4" />
              </div>
              <div>
                <h3 className="font-extrabold text-sm text-slate-900">Blacklist &amp; Ban Visitor</h3>
              </div>
            </div>

            <p className="text-xs text-slate-600">
              Are you sure you want to blacklist <strong>{displayName}</strong> ({visitor?.locationCity}, {visitor?.locationStateOrCountry})? Their connection will be terminated and prevented from ringing the sales radar.
            </p>

            <div className="space-y-2">
              <label className="text-[11px] font-bold text-slate-700 block">Ban Reason</label>
              <select
                value={banReason}
                onChange={e => setBanReason(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold"
              >
                <option value="Competitor Scout">Competitor Scout</option>
                <option value="Troll / Abusive">Troll / Abusive</option>
                <option value="Spam Bot">Spam Bot</option>
                <option value="Prankster">Prankster</option>
                <option value="Other">Other</option>
              </select>

              <label className="text-[11px] font-bold text-slate-700 block pt-1">Security Notes (Optional)</label>
              <input
                type="text"
                value={banNotes}
                onChange={e => setBanNotes(e.target.value)}
                placeholder="Audit notes for agency owner..."
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs"
              />
            </div>

            <div className="flex items-center gap-2 pt-2">
              <button
                type="button"
                disabled={isBanning}
                onClick={() => setIsBanModalOpen(false)}
                className="flex-1 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isBanning}
                onClick={handleBanVisitor}
                className="flex-1 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-extrabold transition shadow-md cursor-pointer inline-flex items-center justify-center gap-1.5 disabled:opacity-75 disabled:cursor-wait"
              >
                {isBanning && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{isBanning ? "Banning..." : "Confirm Ban"}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Resolve Conversation & Disposition Modal */}
      {isResolveModalOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-in fade-in">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4 animate-in zoom-in-95 text-slate-900">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0 border border-emerald-100">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-extrabold text-sm text-slate-900">Resolve &amp; Archive Conversation</h3>
              </div>
            </div>

            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 text-xs text-slate-700">
              Visitor: <strong className="text-slate-900">{displayName}</strong> &bull; Brand: <strong>{visitor?.brandName}</strong>
            </div>

            <div className="space-y-2">
              <label className="text-[11px] font-bold text-slate-700 flex items-center justify-between">
                <span>Resolution Outcome Disposition</span>
                {floorSettings?.requireDispositionOnResolve && (
                  <span className="text-rose-600 text-[10px] font-black uppercase tracking-wider">Required</span>
                )}
              </label>
              <div className="flex flex-wrap gap-1.5">
                {dispositionTags.map(tag => {
                  const isSelected = selectedDisposition === tag;
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => setSelectedDisposition(tag)}
                      className={`px-2.5 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer border ${
                        isSelected
                          ? "bg-indigo-600 text-white border-indigo-600 shadow-xs"
                          : "bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200"
                      }`}
                    >
                      {tag}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-bold text-slate-700 block">Resolution &amp; Next Steps Notes</label>
              <textarea
                value={resolutionNotes}
                onChange={e => setResolutionNotes(e.target.value)}
                placeholder="e.g., Client wants 50k fantasy edit, proposal reviewed, scheduled call for Friday..."
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs focus:bg-white transition resize-none h-20"
              />
            </div>

            <div className="flex items-center gap-2 pt-2">
              <button
                type="button"
                disabled={isResolving}
                onClick={() => setIsResolveModalOpen(false)}
                className="flex-1 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmResolve}
                disabled={isResolving || (floorSettings?.requireDispositionOnResolve && !selectedDisposition)}
                className={`flex-1 py-2 rounded-xl text-white text-xs font-extrabold transition shadow-md cursor-pointer inline-flex items-center justify-center gap-1.5 ${
                  floorSettings?.requireDispositionOnResolve && !selectedDisposition
                    ? "bg-slate-300 text-slate-500 cursor-not-allowed"
                    : "bg-emerald-600 hover:bg-emerald-500 disabled:opacity-75 disabled:cursor-wait"
                }`}
              >
                {isResolving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{isResolving ? "Archiving..." : "Complete & Archive"}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Details Modal (Lead Details & Visitor Activity Logs) */}
      <VisitorDetailsModal
        isOpen={isDetailsOpen}
        onClose={() => setIsDetailsOpen(false)}
        visitor={visitor}
        messages={messages}
        onOpenLeadModal={() => setIsLeadModalOpen(true)}
        onExportTranscript={handleExportTranscript}
      />
    </div>
  );
}
