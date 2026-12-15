"use client";

import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import { useRealtime } from "@/context/RealtimeContext";
import { useRadarNotifications } from "@/context/RadarNotificationContext";
import { useToast } from "@/context/ToastContext";
import { NegotiationLead } from "@/types/radar";
import {
  getStoredNegotiationLeads,
  saveStoredNegotiationLeads,
  subscribeToLeadUpdates,
  mapDbLeadToNegotiationLead,
} from "@/utils/leadStorage";
import { formatRepFromStaffList } from "@/utils/repDisplay";
import TipTapEmailEditor from "@/components/emails/TipTapEmailEditor";
import { AiEmailAssistantPanel } from "@/components/emails/AiEmailAssistantPanel";
import { ConfirmModal } from "@/components/common/ConfirmModal";
import { ExpandableLeadCardDetails } from "@/components/radar/ExpandableLeadCardDetails";
import { LeadTranscriptModal } from "@/components/radar/LeadTranscriptModal";
import { AddLeadModal } from "@/components/radar/AddLeadModal";
import { Portal } from "@/components/common/Portal";
import { extractApiErrorMessage, getFriendlyErrorMessage, safeParseResponseJson } from "@/lib/clientError";
import { stripHtmlToText as stripHtml, stripTrackingPixels } from "@/lib/emailHtml";
import { SendContractModal, buildLeadContextFromLead } from "@/components/contracts/SendContractModal";
import { SendPaymentLinkModal, buildPaymentContextFromLead } from "@/components/payments/SendPaymentLinkModal";
import { PackagesModal, type PackagePaymentHandoff } from "@/components/packages/PackagesModal";
import {
  Mail,
  Search,
  Plus,
  Send,
  Paperclip,
  Download,
  CheckCircle2,
  Inbox,
  SendHorizontal,
  FileText,
  Trash2,
  X,
  AlertCircle,
  Loader2,
  Reply,
  ReplyAll,
  Forward,
  Flag,
  Archive,
  RefreshCw,
  CheckSquare,
  Square,
  ChevronRight,
  Users,
  Clock,
  Edit3,
  Settings,
  UserPlus,
  Eye,
  EyeOff,
  Maximize2,
  Minimize2,
  FileSignature,
  CreditCard,
  Package,
  Sparkles,
} from "lucide-react";

interface EmailAttachment {
  name: string;
  size: string;
  type?: string;
  dataUrl?: string;
  fileUrl?: string;
  isOfficial?: boolean;
}

interface EmailTemplateOption {
  id: string;
  category: string;
  title: string;
  subject: string;
  bodyHtml: string;
  isSystem?: boolean;
}

interface CannedScriptOption {
  id: string;
  title: string;
  shortcut: string;
  content: string;
}

interface WorkSampleOption {
  id: string;
  title: string;
  sampleType: string;
  fileName: string;
  fileSize: string;
  fileType: string;
  fileUrl: string;
  textContent?: string | null;
}

interface EmailMessage {
  id: string;
  threadId: string;
  senderType: string;
  senderName: string;
  senderEmail: string;
  recipientName: string;
  recipientEmail: string;
  subject: string;
  bodyHtml: string;
  status: string;
  openCount: number;
  scheduledFor?: string | null;
  scheduledMetaJson?: string | null;
  attachmentsJson?: string | null;
  sentAt: string;
}

interface EmailThread {
  id: string;
  leadId?: string | null;
  brandId?: string | null;
  brandName: string;
  closerPersona: string;
  authorName: string;
  authorEmail: string;
  authorPhone?: string | null;
  genre?: string | null;
  wordCount: number;
  subject: string;
  snippet: string;
  unread: boolean;
  isFlagged: boolean;
  dealValue: number;
  depositAmount: number;
  folder: "inbox" | "sent" | "drafts" | "scheduled" | "archive" | "trash" | "junk";
  lastMessageAt: string;
  messages: EmailMessage[];
}

function getStageBadgeStyle(stage?: string): string {
  const s = (stage || "").toLowerCase();
  if (s.includes("won")) return "bg-emerald-50 text-emerald-700 border-emerald-200";
  if (s.includes("snooze")) return "bg-indigo-50 text-indigo-700 border-indigo-200";
  if (s.includes("pool")) return "bg-sky-50 text-sky-700 border-sky-200";
  if (s.includes("campaign") || s.includes("claimed")) return "bg-purple-50 text-purple-700 border-purple-200";
  return "bg-amber-50 text-amber-800 border-amber-200";
}

function getInitials(name?: string): string {
  const cleaned = (name || "").trim();
  if (!cleaned) return "U";
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ""}${parts[parts.length - 1][0] || ""}`.toUpperCase();
}

function formatEmailListTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const isToday =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (isToday) {
    return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }
  return d.toLocaleDateString([], { month: "short", day: "numeric" });
}

export default function EmailsPage() {
  const { currentUser, users, brands, getPersonaForBrand, refreshCurrentUser } = useAuth();
  const { on } = useRealtime();
  const { refreshAppNotifications } = useRadarNotifications();
  const toast = useToast();

  const currentPersona =
    (currentUser?.westernPersonaName && currentUser.westernPersonaName !== "Pending Assignment"
      ? currentUser.westernPersonaName
      : null) ||
    currentUser?.realFullName ||
    "Closer";

  const isSuperUser = currentUser?.role === "owner" || currentUser?.role === "sales_lead";

  // Workspace View Mode: Lead Cards directory vs Mailbox Threads
  const [viewMode, setViewMode] = useState<"leads" | "mailbox">("leads");

  // CRM Leads State
  const [leads, setLeads] = useState<NegotiationLead[]>([]);
  const [isLoadingLeads, setIsLoadingLeads] = useState(true);
  const [leadSearch, setLeadSearch] = useState("");
  const [leadBrandFilter, setLeadBrandFilter] = useState("all");
  const [leadStageFilter, setLeadStageFilter] = useState<"all" | "followups" | "campaigns" | "pool">("all");
  const [expandedLeadIds, setExpandedLeadIds] = useState<Set<string>>(new Set());
  const [isThreadLeadExpanded, setIsThreadLeadExpanded] = useState(false);

  // Mailbox Navigation & Filter State
  const [selectedFolder, setSelectedFolder] = useState<"inbox" | "sent" | "drafts" | "scheduled" | "archive" | "trash" | "junk">("inbox");
  const [selectedBrand, setSelectedBrand] = useState("all");
  const [listFilter, setListFilter] = useState<"all" | "unread" | "flagged">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [sortOrder, setSortOrder] = useState<"newest" | "oldest">("newest");

  // Threads State
  const [threads, setThreads] = useState<EmailThread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [selectedThreadIds, setSelectedThreadIds] = useState<string[]>([]);
  const [isLoadingThreads, setIsLoadingThreads] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showEmptyTrashModal, setShowEmptyTrashModal] = useState(false);
  const [mutatingEmailAction, setMutatingEmailAction] = useState<string | null>(null);

  const [folderCounts, setFolderCounts] = useState({
    inbox: 0,
    sent: 0,
    drafts: 0,
    scheduled: 0,
    archive: 0,
    junk: 0,
    trash: 0,
    unreadInbox: 0,
  });

  // Inline Reply State
  const [isReplyOpen, setIsReplyOpen] = useState(false);
  const [replyMode, setReplyMode] = useState<"reply" | "replyAll" | "forward">("reply");
  const [replyForwardTo, setReplyForwardTo] = useState("");
  const [replyCc, setReplyCc] = useState("");
  const [replyText, setReplyText] = useState("<p></p>");
  const [replyAttachments, setReplyAttachments] = useState<EmailAttachment[]>([]);
  const [isSendingReply, setIsSendingReply] = useState(false);

  // Compose Modal State
  const [isComposeOpen, setIsComposeOpen] = useState(false);
  const [isComposeMaximized, setIsComposeMaximized] = useState(false);
  const [showCc, setShowCc] = useState(false);
  const [showBcc, setShowBcc] = useState(false);
  const [composeDraftThreadId, setComposeDraftThreadId] = useState<string | null>(null);
  const [composeTo, setComposeTo] = useState("");
  const [composeCc, setComposeCc] = useState("");
  const [composeBcc, setComposeBcc] = useState("");
  const [composeSubject, setComposeSubject] = useState("");
  const [composeBody, setComposeBody] = useState("<p></p>");
  const [composeAttachments, setComposeAttachments] = useState<EmailAttachment[]>([]);
  const [composeBrandId, setComposeBrandId] = useState("");
  const [composeLeadId, setComposeLeadId] = useState<string | null>(null);
  const [composeRecipientName, setComposeRecipientName] = useState<string>("");
  const [isSendingCompose, setIsSendingCompose] = useState(false);
  const [emailTemplates, setEmailTemplates] = useState<EmailTemplateOption[]>([]);
  const [cannedScripts, setCannedScripts] = useState<CannedScriptOption[]>([]);
  const [workSamples, setWorkSamples] = useState<WorkSampleOption[]>([]);
  const [showSaveTemplateBox, setShowSaveTemplateBox] = useState(false);
  const [newTemplateTitle, setNewTemplateTitle] = useState("");
  const [isSavingTemplate, setIsSavingTemplate] = useState(false);
  const [composeScheduleMode, setComposeScheduleMode] = useState(false);
  const [composeScheduledAt, setComposeScheduledAt] = useState("");

  // CRM Modals for Leads inside Emails tab
  const [transcriptModalLead, setTranscriptModalLead] = useState<NegotiationLead | null>(null);
  const [editingLead, setEditingLead] = useState<NegotiationLead | null>(null);
  const [createLeadPrefill, setCreateLeadPrefill] = useState<{ name: string; email: string; brandName: string } | null>(null);
  const [contractModalTarget, setContractModalTarget] = useState<"reply" | "compose" | null>(null);
  const [paymentModalTarget, setPaymentModalTarget] = useState<"reply" | "compose" | null>(null);
  const [packageModalTarget, setPackageModalTarget] = useState<"reply" | "compose" | null>(null);
  const [composeAiPersonalize, setComposeAiPersonalize] = useState(true);
  const [replyAiPersonalize, setReplyAiPersonalize] = useState(true);
  const [composeWriteMode, setComposeWriteMode] = useState<"template" | "ai">("template");
  const [replyWriteMode, setReplyWriteMode] = useState<"template" | "ai">("template");
  const [paymentPackageHandoff, setPaymentPackageHandoff] = useState<PackagePaymentHandoff | null>(null);

  // Load CRM Leads
  const loadLeadsFromApi = useCallback(async () => {
    try {
      const res = await fetch("/api/leads");
      if (!res.ok) return;
      const data = await safeParseResponseJson(res);
      if (data?.success && Array.isArray(data.leads)) {
        const mapped = data.leads.map(mapDbLeadToNegotiationLead);
        saveStoredNegotiationLeads(mapped);
        setLeads(mapped);
      }
    } catch (err) {
      console.error("Failed loading CRM leads in Emails workspace:", err);
    } finally {
      setIsLoadingLeads(false);
    }
  }, []);

  // Load Email Threads
  const fetchThreads = useCallback(
    async (isSilent = false) => {
      try {
        if (!isSilent) setIsLoadingThreads(true);
        else setIsRefreshing(true);

        const params = new URLSearchParams();
        params.set("folder", selectedFolder);
        if (selectedBrand !== "all") params.set("brand", selectedBrand);
        if (listFilter !== "all") params.set("filter", listFilter);
        if (searchQuery.trim()) params.set("q", searchQuery.trim());

        const res = await fetch(`/api/emails/threads?${params.toString()}`);
        const data = await safeParseResponseJson(res);
        if (!res.ok) {
          throw new Error(await extractApiErrorMessage(res, "Failed to load email threads.", data));
        }
        if (data?.success) {
          let fetched: EmailThread[] = data.threads || [];
          if (sortOrder === "oldest") {
            fetched = [...fetched].sort(
              (a, b) => new Date(a.lastMessageAt).getTime() - new Date(b.lastMessageAt).getTime()
            );
          }
          setThreads(fetched);
          if (data.folderCounts) setFolderCounts(data.folderCounts);
          if (fetched.length > 0 && !fetched.some((t) => t.id === activeThreadId)) {
            setActiveThreadId(fetched[0].id);
          } else if (fetched.length === 0) {
            setActiveThreadId(null);
          }
        }
      } catch (err) {
        console.error("Error fetching email threads:", err);
        if (!isSilent) {
          toast.error(getFriendlyErrorMessage(err, "Unable to load email threads. Please retry."));
        }
      } finally {
        setIsLoadingThreads(false);
        setIsRefreshing(false);
      }
    },
    [selectedFolder, selectedBrand, listFilter, searchQuery, sortOrder, activeThreadId, toast]
  );

  const fetchThreadsRef = useRef(fetchThreads);
  fetchThreadsRef.current = fetchThreads;

  useEffect(() => {
    refreshCurrentUser().catch(() => {});
    setLeads(getStoredNegotiationLeads());
    loadLeadsFromApi();
    fetch("/api/emails/templates")
      .then((r) => r.json())
      .then((d) => {
        if (d.success && Array.isArray(d.templates)) setEmailTemplates(d.templates);
      })
      .catch(() => {});
    fetch("/api/scripts")
      .then((r) => r.json())
      .then((d) => {
        if (d.success && Array.isArray(d.scripts)) setCannedScripts(d.scripts);
      })
      .catch(() => {});
    fetch("/api/work-samples")
      .then((r) => r.json())
      .then((d) => {
        if (d.success && Array.isArray(d.categories)) {
          const flat = d.categories.flatMap((c: any) => c.samples || []);
          setWorkSamples(flat);
        }
      })
      .catch(() => {});

    const unsubStorage = subscribeToLeadUpdates((nextLeads) => setLeads(nextLeads));
    const unsubWs = on("lead:updated", () => loadLeadsFromApi());
    const unsubInboundEmail = on<any>("email:inbound", (payload) => {
      fetchThreadsRef.current(true);
      refreshAppNotifications();
      if (payload?.authorName || payload?.authorEmail) {
        toast.info(
          `New email from ${payload.authorName || payload.authorEmail}${payload.subject ? `: "${payload.subject}"` : ""}`
        );
      }
    });

    // Trigger background IMAP inbox poll when opening the Emails workspace
    fetch("/api/emails/inbound/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ force: false }),
    })
      .then((r) => r.json())
      .then((d) => {
        if (d?.imported > 0) {
          fetchThreadsRef.current(true);
          refreshAppNotifications();
        }
      })
      .catch(() => {});

    return () => {
      unsubStorage();
      unsubWs();
      unsubInboundEmail();
    };
  }, [loadLeadsFromApi, on, refreshAppNotifications, toast]);

  useEffect(() => {
    fetchThreads();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedFolder, selectedBrand, listFilter, searchQuery, sortOrder]);

  // Available brands for composer (strictly restricted to brands with an assigned email for the current user)
  const availableComposeBrands = useMemo(() => {
    if (!brands.length) return [];
    if (currentUser?.role === "owner") return brands;
    const allowed = currentUser?.assignedBrandIds || [];
    const filtered = brands.filter(
      (b) => allowed.includes(b.id) || b.id === currentUser?.assignedBrandId
    );
    return filtered.length > 0 ? filtered : brands;
  }, [brands, currentUser]);

  const assignedComposeBrands = useMemo(() => {
    return availableComposeBrands.filter((b) => {
      const bp = getPersonaForBrand(b.id);
      return Boolean(bp?.brandEmail && bp.brandEmail.trim());
    });
  }, [availableComposeBrands, getPersonaForBrand]);

  useEffect(() => {
    if (assignedComposeBrands.length === 0) return;
    if (!composeBrandId || !assignedComposeBrands.some((b) => b.id === composeBrandId)) {
      const preferred =
        assignedComposeBrands.find((b) => b.id === currentUser?.assignedBrandId) ||
        assignedComposeBrands[0];
      setComposeBrandId(preferred.id);
    }
  }, [composeBrandId, assignedComposeBrands, currentUser?.assignedBrandId]);

  const activeComposeBrand = useMemo(() => {
    return (
      assignedComposeBrands.find((b) => b.id === composeBrandId) ||
      assignedComposeBrands[0] ||
      null
    );
  }, [assignedComposeBrands, composeBrandId]);

  const activeComposePersona = useMemo(() => {
    if (!activeComposeBrand) return null;
    return getPersonaForBrand(activeComposeBrand.id);
  }, [activeComposeBrand, getPersonaForBrand]);

  // URL query param auto-compose
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const params = new URLSearchParams(window.location.search);
      const toParam = params.get("composeTo");
      const subjParam = params.get("subject");
      const brandParam = params.get("brandId");
      const leadParam = params.get("leadId");
      if (brandParam) setComposeBrandId(brandParam);
      if (leadParam) {
        setComposeLeadId(leadParam);
        const matched = leads.find((l) => l.id === leadParam);
        if (matched?.authorName) setComposeRecipientName(matched.authorName);
      }
      if (toParam) {
        setComposeTo(toParam);
        if (subjParam) setComposeSubject(subjParam);
        setIsComposeOpen(true);
      }
    } catch {}
  }, [leads]);

  // Visible CRM leads filtered for this rep & search filters
  const repVisibleLeads = useMemo(() => {
    const allowedBrandIds = new Set(availableComposeBrands.map((b) => b.id));
    return leads.filter((l) => {
      if (!isSuperUser) {
        const brandMatchPersona = l.brandId ? getPersonaForBrand(l.brandId)?.pseudonymName : null;
        const ownsLead =
          l.closerId === currentUser?.id ||
          l.closerPersona === currentPersona ||
          Boolean(brandMatchPersona && l.closerPersona === brandMatchPersona);
        const isPoolInBrand =
          (l.pipelineStage || "").toLowerCase().includes("pool") &&
          (!l.brandId || allowedBrandIds.has(l.brandId));
        if (!ownsLead && !isPoolInBrand) return false;
      }
      if (leadBrandFilter !== "all" && l.brandName.toLowerCase() !== leadBrandFilter.toLowerCase()) {
        return false;
      }
      const st = (l.pipelineStage || "").toLowerCase();
      if (leadStageFilter === "followups" && (st.includes("pool") || st.includes("campaign") || st.includes("claimed"))) {
        return false;
      }
      if (leadStageFilter === "campaigns" && !st.includes("campaign") && !st.includes("claimed")) {
        return false;
      }
      if (leadStageFilter === "pool" && !st.includes("pool")) {
        return false;
      }
      if (leadSearch.trim()) {
        const q = leadSearch.toLowerCase();
        const hit =
          l.authorName.toLowerCase().includes(q) ||
          (l.emailAddress || "").toLowerCase().includes(q) ||
          (l.phoneNumber || "").toLowerCase().includes(q) ||
          (l.genre || "").toLowerCase().includes(q) ||
          (l.brandName || "").toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [leads, isSuperUser, currentUser?.id, currentPersona, availableComposeBrands, getPersonaForBrand, leadBrandFilter, leadStageFilter, leadSearch]);

  // Active Thread & Linked CRM Lead lookup
  const activeThread = useMemo(() => {
    return threads.find((t) => t.id === activeThreadId) || threads[0] || null;
  }, [threads, activeThreadId]);

  const activeThreadLead = useMemo(() => {
    if (!activeThread) return null;
    if (activeThread.leadId) {
      const byId = leads.find((l) => l.id === activeThread.leadId);
      if (byId) return byId;
    }
    const cleanEmail = (activeThread.authorEmail || "").trim().toLowerCase();
    if (!cleanEmail) return null;
    return (
      leads.find(
        (l) =>
          (l.emailAddress || "").trim().toLowerCase() === cleanEmail &&
          (!activeThread.brandId || !l.brandId || l.brandId === activeThread.brandId)
      ) ||
      leads.find((l) => (l.emailAddress || "").trim().toLowerCase() === cleanEmail) ||
      null
    );
  }, [activeThread, leads]);

  // Count threads per email for quick Lead Card badge
  const emailCountByLeadId = useMemo(() => {
    const map = new Map<string, number>();
    leads.forEach((l) => {
      const sentCount = (l.interactions || []).filter(
        (i) => i.type === "email_sent" || i.type === "email_received"
      ).length;
      map.set(l.id, sentCount);
    });
    return map;
  }, [leads]);

  const resolvedActiveThreadBrandId = useMemo(() => {
    if (!activeThread) return undefined;
    if (activeThread.brandId) return activeThread.brandId;
    return brands.find((b) => b.name.toLowerCase() === activeThread.brandName.toLowerCase())?.id;
  }, [activeThread, brands]);

  const activeReplyPersona = useMemo(() => {
    if (!resolvedActiveThreadBrandId) return null;
    return getPersonaForBrand(resolvedActiveThreadBrandId);
  }, [resolvedActiveThreadBrandId, getPersonaForBrand]);

  // Helper: Open Compose pre-filled directly from any Lead Card
  const openComposeForLead = (lead: NegotiationLead) => {
    refreshCurrentUser().catch(() => {});
    const targetBrand =
      assignedComposeBrands.find((b) => b.id === lead.brandId) ||
      assignedComposeBrands.find((b) => b.name.toLowerCase() === lead.brandName.toLowerCase()) ||
      assignedComposeBrands[0];

    const bookTitle = lead.books?.[0]?.title || `${lead.genre || "Publishing"} Manuscript`;
    setComposeDraftThreadId(null);
    setComposeLeadId(lead.id);
    setComposeTo(lead.emailAddress || "");
    setComposeRecipientName(lead.authorName);
    setComposeBrandId(targetBrand?.id || "");
    setComposeSubject(`Following up on '${bookTitle}' — ${lead.brandName}`);
    setComposeBody(
      `<p>Hi ${(lead.authorName || "Author").split(" ")[0]},</p><p>Checking in regarding <strong>${bookTitle}</strong>.</p><p></p>`
    );
    setComposeAttachments([]);
    setShowSaveTemplateBox(false);
    setIsComposeOpen(true);
  };

  // Helper: Resume a saved draft back into the Compose modal
  const handleResumeDraft = (draftThread: EmailThread) => {
    const draftMsg =
      [...(draftThread.messages || [])].reverse().find((m) => m.status === "draft") ||
      draftThread.messages?.[draftThread.messages.length - 1];
    const targetBrand =
      brands.find((b) => b.id === draftThread.brandId) ||
      brands.find((b) => b.name.toLowerCase() === draftThread.brandName.toLowerCase()) ||
      availableComposeBrands[0];

    let parsedAttachments: EmailAttachment[] = [];
    if (draftMsg?.attachmentsJson) {
      try {
        parsedAttachments = JSON.parse(draftMsg.attachmentsJson);
      } catch {}
    }

    setComposeDraftThreadId(draftThread.id);
    setComposeLeadId(draftThread.leadId || null);
    setComposeTo(draftMsg?.recipientEmail || draftThread.authorEmail || "");
    setComposeRecipientName(draftThread.authorName || "");
    setComposeBrandId(targetBrand?.id || "");
    setComposeSubject(draftMsg?.subject || draftThread.subject || "");
    setComposeBody(draftMsg?.bodyHtml || "<p></p>");
    setComposeAttachments(parsedAttachments);
    setShowSaveTemplateBox(false);
    setIsComposeOpen(true);
  };

  // File upload helper for Attachments
  const readFilesAsAttachments = async (files: FileList | null): Promise<EmailAttachment[]> => {
    if (!files || files.length === 0) return [];
    const out: EmailAttachment[] = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      if (f.size > 8 * 1024 * 1024) {
        toast.error(`${f.name} exceeds 8 MB limit.`);
        continue;
      }
      const dataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.readAsDataURL(f);
      });
      const sizeStr =
        f.size >= 1024 * 1024
          ? `${(f.size / (1024 * 1024)).toFixed(1)} MB`
          : `${Math.max(1, Math.round(f.size / 1024))} KB`;
      out.push({ name: f.name, size: sizeStr, type: f.type, dataUrl });
    }
    return out;
  };

  const buildPersonaSignatureHtml = (brandName: string, persona?: any) => {
    const pName = persona?.pseudonymName || currentPersona;
    const pTitle = persona?.pseudonymTitle || "Senior Publishing Consultant";
    const pDid = persona?.virtualPhoneDid || currentUser?.virtualPhoneDid || "";
    const pEmail = persona?.brandEmail || "";
    return `<br/><div style="margin-top:14px;padding-top:10px;border-top:1px solid #cbd5e1;font-size:12px;color:#334155;"><strong>${pName}</strong><br/><span>${pTitle} &bull; ${brandName}</span>${pDid ? `<br/>Direct Line: ${pDid}` : ""}${pEmail ? `<br/>Email: ${pEmail}` : ""}</div>`;
  };

  const applyTemplateToCompose = (templateId: string) => {
    const tpl = emailTemplates.find((t) => t.id === templateId);
    if (!tpl) return;
    const matchedLead = composeLeadId ? leads.find((l) => l.id === composeLeadId) : null;
    const bName = matchedLead?.brandName || activeComposeBrand?.name || brands[0]?.name || "Sales Desk";
    const pName = activeComposePersona?.pseudonymName || currentPersona;
    const pDid = activeComposePersona?.virtualPhoneDid || "";
    const firstName = matchedLead
      ? matchedLead.authorName.split(" ")[0]
      : composeTo
      ? composeTo.split("@")[0].split(".")[0]
      : "there";
    const bookTitle = matchedLead?.books?.[0]?.title || `${matchedLead?.genre || "Project"} Scope`;
    const dealVal = matchedLead?.dealValue ? `$${Number(matchedLead.dealValue).toLocaleString()}` : "$2,500";
    const depVal = matchedLead?.depositRequirement ? `$${Number(matchedLead.depositRequirement).toLocaleString()}` : "$500";
    const authorPhoneVal = matchedLead?.phoneNumber || "your phone";

    const replaceTokens = (s: string) =>
      s
        .replace(/\{\{\s*publishing_brand\s*\}\}|\{\{\s*brand_name\s*\}\}/gi, bName)
        .replace(/\{\{\s*closer_persona_name\s*\}\}|\{\{\s*closer_persona\s*\}\}/gi, pName)
        .replace(/\{\{\s*closer_did_phone\s*\}\}|\{\{\s*closer_did\s*\}\}/gi, pDid || "our direct line")
        .replace(/\{\{\s*author_first_name\s*\}\}/gi, firstName)
        .replace(/\{\{\s*author_phone\s*\}\}/gi, authorPhoneVal)
        .replace(/\{\{\s*book_title\s*\}\}/gi, bookTitle)
        .replace(/\{\{\s*genre\s*\}\}/gi, matchedLead?.genre || "Publishing")
        .replace(/\{\{\s*deal_value\s*\}\}/gi, dealVal)
        .replace(/\{\{\s*deposit_amount\s*\}\}/gi, depVal);

    setComposeSubject(replaceTokens(tpl.subject));
    setComposeBody(replaceTokens(tpl.bodyHtml));
  };

  // Thread actions
  const handleSelectThread = async (thread: EmailThread) => {
    setActiveThreadId(thread.id);
    setIsThreadLeadExpanded(false);
    setIsReplyOpen(false);
    setReplyText("<p></p>");
    setReplyAttachments([]);
    setReplyForwardTo("");
    setReplyCc("");
    if (thread.unread) {
      setThreads((prev) => prev.map((t) => (t.id === thread.id ? { ...t, unread: false } : t)));
      if (thread.folder === "inbox") {
        setFolderCounts((prev) => ({ ...prev, unreadInbox: Math.max(0, prev.unreadInbox - 1) }));
      }
      fetch(`/api/emails/threads/${thread.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ unread: false }),
      })
        .then(() => refreshAppNotifications())
        .catch(() => {});
    }
  };

  const handleToggleFlag = async (threadId: string, currentFlag: boolean, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const nextFlag = !currentFlag;
    setThreads((prev) => prev.map((t) => (t.id === threadId ? { ...t, isFlagged: nextFlag } : t)));
    await fetch(`/api/emails/threads/${threadId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isFlagged: nextFlag }),
    }).catch(() => fetchThreads(true));
  };

  const handleToggleUnread = async (targetId?: string) => {
    const ids = targetId ? [targetId] : selectedThreadIds.length > 0 ? selectedThreadIds : activeThreadId ? [activeThreadId] : [];
    if (ids.length === 0 || mutatingEmailAction) return;
    const targetThread = threads.find((t) => t.id === ids[0]);
    const nextUnread = targetThread ? !targetThread.unread : true;
    setMutatingEmailAction(targetId ? `unread:${targetId}` : "unread:bulk");
    try {
      const res = await fetch("/api/emails/threads/batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ threadIds: ids, action: nextUnread ? "mark_unread" : "mark_read" }),
      });
      if (!res.ok) {
        throw new Error(await extractApiErrorMessage(res, "Failed to update read status."));
      }
      setSelectedThreadIds([]);
      toast.success(nextUnread ? "Marked unread" : "Marked read");
      await fetchThreads(true);
      refreshAppNotifications();
    } catch (err) {
      toast.error(getFriendlyErrorMessage(err, "Failed to update read status."));
    } finally {
      setMutatingEmailAction(null);
    }
  };

  const handleMoveToFolder = async (folder: string, targetId?: string) => {
    const ids = targetId ? [targetId] : selectedThreadIds.length > 0 ? selectedThreadIds : activeThreadId ? [activeThreadId] : [];
    if (ids.length === 0 || mutatingEmailAction) return;
    setMutatingEmailAction(targetId ? `${folder}:${targetId}` : `${folder}:bulk`);
    try {
      const res = await fetch("/api/emails/threads/batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ threadIds: ids, action: "move_folder", folder }),
      });
      if (!res.ok) {
        throw new Error(await extractApiErrorMessage(res, `Failed to move email to ${folder}.`));
      }
      setSelectedThreadIds([]);
      toast.success(`Moved ${ids.length} email(s) to ${folder}`);
      await fetchThreads();
      refreshAppNotifications();
    } catch (err) {
      toast.error(getFriendlyErrorMessage(err, `Failed to move email to ${folder}.`));
    } finally {
      setMutatingEmailAction(null);
    }
  };

  const handleDelete = async (targetId?: string) => {
    const ids = targetId ? [targetId] : selectedThreadIds.length > 0 ? selectedThreadIds : activeThreadId ? [activeThreadId] : [];
    if (ids.length === 0 || mutatingEmailAction) return;
    const isPermanent = selectedFolder === "trash";
    if (isPermanent && currentUser?.role !== "owner") {
      toast.error("Only the Company Owner can permanently delete email threads.");
      return;
    }
    setMutatingEmailAction(targetId ? `delete:${targetId}` : "delete:bulk");
    try {
      const res = await fetch("/api/emails/threads/batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ threadIds: ids, action: isPermanent ? "permanent_delete" : "delete" }),
      });
      if (!res.ok) {
        throw new Error(await extractApiErrorMessage(res, "Failed to delete email."));
      }
      setSelectedThreadIds([]);
      toast.success(isPermanent ? "Permanently deleted" : "Moved to Trash");
      await fetchThreads();
      refreshAppNotifications();
    } catch (err) {
      toast.error(getFriendlyErrorMessage(err, "Failed to delete email."));
    } finally {
      setMutatingEmailAction(null);
    }
  };

  const executeEmptyTrash = async () => {
    try {
      const res = await fetch("/api/emails/threads/batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "empty_trash" }),
      });
      if (!res.ok) {
        throw new Error(await extractApiErrorMessage(res, "Failed to empty trash."));
      }
      setSelectedThreadIds([]);
      toast.success("Trash emptied");
      await fetchThreads();
      refreshAppNotifications();
    } catch (err) {
      toast.error(getFriendlyErrorMessage(err, "Failed to empty trash."));
    } finally {
      setShowEmptyTrashModal(false);
    }
  };

  const applyLibrarySelection = (compositeValue: string) => {
    if (!compositeValue) return;
    const [kind, itemId] = compositeValue.split("::");
    if (kind === "tpl") {
      applyTemplateToCompose(itemId);
      return;
    }
    if (kind === "script") {
      const sc = cannedScripts.find((s) => s.id === itemId);
      if (sc) {
        setComposeBody((prev) => `${prev}<p>${sc.content.replace(/\n/g, "<br/>")}</p>`);
        toast.success(`Inserted script "${sc.title}"`);
      }
      return;
    }
    if (kind === "sample") {
      const sm = workSamples.find((w) => w.id === itemId);
      if (!sm) return;
      if (sm.sampleType === "text" && sm.textContent) {
        setComposeBody((prev) => `${prev}<p>${sm.textContent!.replace(/\n/g, "<br/>")}</p>`);
        toast.success(`Inserted work sample "${sm.title}"`);
      } else {
        setComposeAttachments((prev) => [
          ...prev,
          {
            name: sm.fileName || sm.title,
            size: sm.fileSize || "File",
            type: sm.fileType,
            fileUrl: sm.fileUrl,
            isOfficial: true,
          },
        ]);
        toast.success(`Attached "${sm.fileName || sm.title}"`);
      }
    }
  };

  const handleSaveCurrentAsTemplate = async () => {
    if (!newTemplateTitle.trim() || !composeSubject.trim() || !stripHtml(composeBody)) {
      toast.error("Template name, subject, and body are required");
      return;
    }
    setIsSavingTemplate(true);
    try {
      const res = await fetch("/api/emails/templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category: "Custom",
          title: newTemplateTitle.trim(),
          subject: composeSubject.trim(),
          bodyHtml: composeBody,
        }),
      });
      const data = await safeParseResponseJson(res);
      if (res.ok && data?.success && data?.template) {
        setEmailTemplates((prev) => [...prev, data.template]);
        setNewTemplateTitle("");
        setShowSaveTemplateBox(false);
        toast.success(`Saved template "${data.template.title}"`);
      } else {
        toast.error(await extractApiErrorMessage(res, "Failed to save template.", data));
      }
    } catch (err) {
      toast.error(getFriendlyErrorMessage(err, "Failed to save template."));
    } finally {
      setIsSavingTemplate(false);
    }
  };

  // Send Reply / Forward
  const handleSendInlineReply = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!stripHtml(replyText) || !activeThread || isSendingReply) return;
    if (!activeReplyPersona?.brandEmail) {
      toast.error(
        `No email address is assigned to your account for ${activeThread.brandName}. Assign one in Settings → Email Infrastructure.`
      );
      return;
    }
    const recipientTo =
      replyMode === "forward" ? replyForwardTo.trim() : activeThread.authorEmail;
    if (!recipientTo || !recipientTo.includes("@")) {
      toast.error("Enter a valid recipient email address");
      return;
    }
    setIsSendingReply(true);
    try {
      const rawSubject = activeThread.subject || "Follow-up";
      const formattedSubject =
        replyMode === "forward"
          ? rawSubject.toLowerCase().startsWith("fwd:")
            ? rawSubject
            : `Fwd: ${rawSubject}`
          : rawSubject.toLowerCase().startsWith("re:")
          ? rawSubject
          : `Re: ${rawSubject}`;

      const res = await fetch("/api/emails/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          threadId: replyMode === "forward" ? undefined : activeThread.id,
          leadId: replyMode === "forward" ? undefined : activeThreadLead?.id || activeThread.leadId,
          to: recipientTo,
          cc: replyMode === "replyAll" && replyCc.trim() ? replyCc.trim() : undefined,
          recipientName:
            replyMode === "forward"
              ? recipientTo.split("@")[0].replace(/\./g, " ")
              : activeThread.authorName,
          subject: formattedSubject,
          html: replyText,
          fromName: activeReplyPersona?.pseudonymName || currentPersona,
          fromEmail: activeReplyPersona?.brandEmail || undefined,
          replyTo: activeReplyPersona?.brandEmail || undefined,
          brandName: activeThread.brandName,
          brandId: resolvedActiveThreadBrandId,
          attachments: replyAttachments,
          isDraft: false,
        }),
      });
      const data = await safeParseResponseJson(res);
      if (res.ok && data?.success) {
        setReplyText("<p></p>");
        setReplyAttachments([]);
        setReplyForwardTo("");
        setReplyCc("");
        setIsReplyOpen(false);
        toast.success(`Email sent to ${recipientTo}`);
        await Promise.all([fetchThreads(true), loadLeadsFromApi()]);
      } else {
        toast.error(await extractApiErrorMessage(res, "Failed to send email via SMTP.", data));
      }
    } catch (err) {
      toast.error(getFriendlyErrorMessage(err, "Unable to send email. Please check your connection and try again."));
    } finally {
      setIsSendingReply(false);
    }
  };

  const handleScheduledAction = async (threadId: string, action: "send_now" | "cancel") => {
    setIsRefreshing(true);
    try {
      const res = await fetch("/api/emails/scheduled/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          threadId,
          ...(action === "cancel" ? { action: "cancel" } : {}),
        }),
      });
      const data = await safeParseResponseJson(res);
      if (res.ok && data?.success) {
        if (action === "cancel") {
          toast.success("Schedule cancelled — moved to Drafts");
        } else if (data.dispatched > 0) {
          toast.success("Scheduled email dispatched now!");
        } else {
          toast.error("SMTP dispatch failed — check Settings");
        }
        await Promise.all([fetchThreads(), loadLeadsFromApi()]);
        refreshAppNotifications();
      } else {
        toast.error(await extractApiErrorMessage(res, "Failed to process scheduled email.", data));
      }
    } catch (err) {
      toast.error(getFriendlyErrorMessage(err, "Unable to process scheduled email."));
    } finally {
      setIsRefreshing(false);
    }
  };

  // Send New Compose / Update Draft / Schedule Later
  const handleSendCompose = async (e: React.FormEvent, isDraft = false) => {
    e.preventDefault();
    if (isSendingCompose) return;
    if (!isDraft && (!activeComposeBrand || !activeComposePersona?.brandEmail)) {
      toast.error(
        "No email address is assigned to your account yet. Assign one in Settings → Email Infrastructure."
      );
      return;
    }
    if (!isDraft && (!composeTo.trim() || !composeTo.includes("@"))) {
      toast.error("Please enter a valid recipient email address.");
      return;
    }
    if (!isDraft && !composeSubject.trim()) {
      toast.error("Please enter an email subject.");
      return;
    }
    if (!isDraft && !stripHtml(composeBody)) {
      toast.error("Please write an email message before sending.");
      return;
    }
    if (!isDraft && composeScheduleMode) {
      const targetTime = composeScheduledAt ? new Date(composeScheduledAt).getTime() : 0;
      if (!targetTime || targetTime <= Date.now() + 10_000) {
        toast.error("Pick a future date & time for scheduled sending");
        return;
      }
    }
    const matchedComposeLead = composeLeadId ? leads.find((l) => l.id === composeLeadId) : null;
    setIsSendingCompose(true);
    try {
      const res = await fetch("/api/emails/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          threadId: composeDraftThreadId || undefined,
          leadId: composeLeadId || undefined,
          to: composeTo.trim(),
          cc: composeCc.trim() || undefined,
          bcc: composeBcc.trim() || undefined,
          recipientName: composeRecipientName || composeTo.split("@")[0].replace(/\./g, " "),
          subject: composeSubject.trim() || "(No Subject)",
          html: composeBody,
          fromName: activeComposePersona?.pseudonymName || currentPersona,
          fromEmail: activeComposePersona?.brandEmail || undefined,
          replyTo: activeComposePersona?.brandEmail || undefined,
          brandId: activeComposeBrand?.id,
          brandName: activeComposeBrand?.name || matchedComposeLead?.brandName || brands[0]?.name || "Sales Desk",
          dealValue: matchedComposeLead?.dealValue || undefined,
          depositAmount: matchedComposeLead?.depositRequirement || undefined,
          genre: matchedComposeLead?.genre || undefined,
          wordCount: matchedComposeLead?.wordCount || undefined,
          authorPhone: matchedComposeLead?.phoneNumber || undefined,
          attachments: composeAttachments,
          isDraft,
          scheduledFor:
            !isDraft && composeScheduleMode && composeScheduledAt
              ? new Date(composeScheduledAt).toISOString()
              : undefined,
        }),
      });
      const data = await safeParseResponseJson(res);
      if (res.ok && data?.success) {
        setIsComposeOpen(false);
        setComposeDraftThreadId(null);
        setComposeScheduleMode(false);
        setComposeScheduledAt("");
        setComposeTo("");
        setComposeCc("");
        setComposeBcc("");
        setComposeSubject("");
        setComposeBody("<p></p>");
        setComposeAttachments([]);
        setComposeLeadId(null);
        setComposeRecipientName("");
        toast.success(
          isDraft
            ? "Draft saved"
            : data.mode === "scheduled"
            ? `Email scheduled for ${new Date(data.scheduledFor || composeScheduledAt).toLocaleString()}`
            : `Email sent to ${composeTo} (${data.fromEmail})`
        );
        await Promise.all([fetchThreads(), loadLeadsFromApi()]);
      } else {
        toast.error(await extractApiErrorMessage(res, "Failed to send email via SMTP.", data));
      }
    } catch (err) {
      toast.error(getFriendlyErrorMessage(err, "Unable to send email right now."));
    } finally {
      setIsSendingCompose(false);
    }
  };

  const toggleExpandLead = (id: string) => {
    setExpandedLeadIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="space-y-3.5 max-w-[1440px] mx-auto pb-6">
      {/* 1. CRM-Consistent Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-2.5 border-b border-slate-200/80">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-700 flex items-center justify-center shrink-0">
            <Mail className="w-4 h-4" />
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-sm sm:text-base font-black text-slate-900 tracking-tight">
              Emails &amp; Lead Correspondence
            </h1>
            {folderCounts.unreadInbox > 0 && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                {folderCounts.unreadInbox} Unread
              </span>
            )}
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
              {repVisibleLeads.length} CRM Leads
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          {/* View Mode Toggle: Lead Cards vs Mailbox */}
          <div className="inline-flex p-1 bg-slate-100 rounded-xl border border-slate-200/80 gap-1">
            <button
              type="button"
              onClick={() => setViewMode("leads")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                viewMode === "leads"
                  ? "bg-white text-slate-900 shadow-2xs border border-slate-200/80"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Users className="w-3.5 h-3.5 text-indigo-600" />
              <span>Lead Cards to Email</span>
            </button>

            <button
              type="button"
              onClick={() => setViewMode("mailbox")}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                viewMode === "mailbox"
                  ? "bg-white text-slate-900 shadow-2xs border border-slate-200/80"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Inbox className="w-3.5 h-3.5 text-indigo-600" />
              <span>Mailbox Threads</span>
              {folderCounts.unreadInbox > 0 && (
                <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-indigo-600 text-white">
                  {folderCounts.unreadInbox}
                </span>
              )}
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              refreshCurrentUser().catch(() => {});
              setComposeDraftThreadId(null);
              setComposeLeadId(null);
              setComposeTo("");
              setComposeCc("");
              setComposeBcc("");
              setShowCc(false);
              setShowBcc(false);
              setComposeRecipientName("");
              setComposeSubject("");
              setComposeBody("<p></p>");
              setComposeAttachments([]);
              setComposeScheduleMode(false);
              setComposeScheduledAt("");
              setComposeWriteMode("template");
              setShowSaveTemplateBox(false);
              setIsComposeOpen(true);
            }}
            className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs transition flex items-center gap-1.5 cursor-pointer shadow-2xs"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Email</span>
          </button>

          <Link
            href="/dashboard/settings"
            className="p-2 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-slate-600 transition"
            title="SMTP & Brand Email Settings"
          >
            <Settings className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* VIEW 1: CRM LEAD CARDS TO EMAIL (Same Design System as Follow-ups)    */}
      {/* ===================================================================== */}
      {viewMode === "leads" ? (
        <div className="space-y-3">
          {/* Filter Bar */}
          <div className="p-2.5 rounded-2xl bg-white border border-slate-200 shadow-2xs grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
            <div className="sm:col-span-5 relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={leadSearch}
                onChange={(e) => setLeadSearch(e.target.value)}
                placeholder="Search lead by name, email, phone, genre, brand..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-900 focus:bg-white focus:outline-none"
              />
            </div>

            <div className="sm:col-span-3">
              <select
                value={leadStageFilter}
                onChange={(e) => setLeadStageFilter(e.target.value as any)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
              >
                <option value="all">All Pipeline Stages</option>
                <option value="followups">Follow-ups Pipeline</option>
                <option value="campaigns">Campaigns Tab</option>
                <option value="pool">Cold Lead Pool</option>
              </select>
            </div>

            <div className="sm:col-span-3">
              <select
                value={leadBrandFilter}
                onChange={(e) => setLeadBrandFilter(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
              >
                <option value="all">All Brands</option>
                {availableComposeBrands.map((b) => (
                  <option key={b.id} value={b.name}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-1 flex justify-end">
              <button
                type="button"
                onClick={loadLeadsFromApi}
                className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 cursor-pointer"
                title="Refresh Leads"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {isLoadingLeads ? (
            <div className="p-8 text-center bg-white rounded-2xl border border-slate-200 text-xs text-slate-500">
              <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-indigo-600" />
              Loading CRM lead cards...
            </div>
          ) : repVisibleLeads.length === 0 ? (
            <div className="p-10 text-center bg-white rounded-2xl border border-slate-200 text-xs text-slate-500 space-y-2">
              <Mail className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="font-bold text-slate-800">No matching CRM leads found</p>
            </div>
          ) : (
            <div className="space-y-1.5">
              {repVisibleLeads.map((lead) => {
                const isExpanded = expandedLeadIds.has(lead.id);
                const emailLogsCount = emailCountByLeadId.get(lead.id) || 0;
                const brandPersona = lead.brandId ? getPersonaForBrand(lead.brandId) : null;

                return (
                  <div
                    key={lead.id}
                    className="rounded-2xl border border-slate-200 bg-white hover:border-slate-300 transition shadow-2xs overflow-hidden"
                  >
                    <div className="flex flex-wrap items-center justify-between px-3 py-2 gap-2">
                      {/* Left: Chevron + Name + Brand + Stage + Email Badge */}
                      <div className="flex items-center gap-2 min-w-0">
                        <button
                          type="button"
                          onClick={() => toggleExpandLead(lead.id)}
                          className="p-1 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-700 transition cursor-pointer shrink-0"
                        >
                          <ChevronRight
                            className={`w-4 h-4 transition-transform duration-150 ${
                              isExpanded ? "rotate-90 text-indigo-600" : ""
                            }`}
                          />
                        </button>

                        <span
                          onClick={() => toggleExpandLead(lead.id)}
                          className="font-extrabold text-xs text-slate-900 truncate cursor-pointer hover:text-indigo-600"
                        >
                          {lead.authorName}
                        </span>

                        {lead.isAuthor === false && (
                          <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-amber-50 text-amber-700 border border-amber-200 shrink-0">
                            {lead.clientRole || "Representative"}
                          </span>
                        )}

                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200 shrink-0">
                          {lead.brandName}
                        </span>

                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-md border shrink-0 ${getStageBadgeStyle(
                            lead.pipelineStage
                          )}`}
                        >
                          {lead.pipelineStage}
                        </span>

                        {lead.purchaseIntent && (
                          <span className="hidden sm:inline text-[9px] font-bold px-1.5 py-0.2 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0 max-w-[140px] truncate">
                            {lead.purchaseIntent}
                          </span>
                        )}

                        {lead.emailOptOut && (
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 shrink-0">
                            Unsubscribed
                          </span>
                        )}
                      </div>

                      {/* Middle: Email + Sending Identity + Genre */}
                      <div className="hidden md:flex items-center gap-2 flex-1 min-w-0 px-2 text-[11px] text-slate-500 truncate">
                        <span className="font-mono text-slate-800 truncate">
                          {lead.emailAddress || "No email"}
                        </span>
                        <span className="text-slate-300">&bull;</span>
                        <span className="text-slate-600 truncate">
                          {lead.genre} ({emailLogsCount} email logs)
                        </span>
                        {brandPersona?.brandEmail && (
                          <span className="text-[10px] px-1.5 py-0.2 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 shrink-0">
                            As {brandPersona.brandEmail}
                          </span>
                        )}
                      </div>

                      {/* Right: Deal Value + Rep + Quick Actions */}
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="hidden lg:inline font-black text-xs text-emerald-700 mr-1">
                          ${lead.dealValue.toLocaleString()}
                        </span>
                        <span className="hidden xl:inline text-[10px] text-slate-400 mr-1">
                          ({formatRepFromStaffList(lead.closerPersona, users, lead.brandName, lead.closerId)})
                        </span>

                        <button
                          type="button"
                          disabled={!lead.emailAddress || lead.emailOptOut}
                          onClick={() => openComposeForLead(lead)}
                          className="px-3 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white font-semibold text-[11px] flex items-center gap-1.5 cursor-pointer transition"
                        >
                          <Send className="w-3 h-3" />
                          <span>Email Lead</span>
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <ExpandableLeadCardDetails
                        lead={lead}
                        mode="emails"
                        onEditLead={(l) => setEditingLead(l)}
                        onOpenTranscript={(l) => setTranscriptModalLead(l)}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* ===================================================================== */
        /* VIEW 2: UNIFIED 3-PANE EMAIL WORKSPACE + INTEGRATED CRM CONTEXT       */
        /* ===================================================================== */
        <div className="rounded-2xl border border-slate-200/90 bg-white shadow-2xs overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-[640px] lg:h-[calc(100vh-142px)]">
          {/* Pane 1: Dedicated Folders Navigation Rail (2 cols) */}
          <aside className="lg:col-span-2 bg-slate-50/75 border-b lg:border-b-0 lg:border-r border-slate-200/80 p-2.5 flex lg:flex-col justify-between gap-2 overflow-x-auto lg:overflow-y-auto shrink-0">
            <div className="flex lg:flex-col gap-1 min-w-max lg:min-w-0">
              <p className="hidden lg:block px-2.5 pt-1 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Mailbox Folders
              </p>
              {[
                { id: "inbox", label: "Inbox", count: folderCounts.unreadInbox, icon: Inbox },
                { id: "sent", label: "Sent", count: folderCounts.sent, icon: SendHorizontal },
                { id: "scheduled", label: "Scheduled", count: folderCounts.scheduled, icon: Clock },
                { id: "drafts", label: "Drafts", count: folderCounts.drafts, icon: FileText },
                { id: "archive", label: "Archive", count: folderCounts.archive, icon: Archive },
                { id: "junk", label: "Junk", count: folderCounts.junk, icon: AlertCircle },
                { id: "trash", label: "Trash", count: folderCounts.trash, icon: Trash2 },
              ].map((f) => {
                const Icon = f.icon;
                const isActive = selectedFolder === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      setSelectedThreadIds([]);
                      setSelectedFolder(f.id as any);
                    }}
                    className={`px-2.5 py-2 rounded-xl text-xs flex items-center justify-between gap-2 cursor-pointer transition whitespace-nowrap ${
                      isActive
                        ? "bg-indigo-50 text-indigo-700 font-bold border border-indigo-200/80 shadow-2xs"
                        : "text-slate-600 hover:bg-slate-100/90 hover:text-slate-900 font-medium border border-transparent"
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <Icon className={`w-3.5 h-3.5 shrink-0 ${isActive ? "text-indigo-600" : "text-slate-400"}`} />
                      <span className="truncate">{f.label}</span>
                    </span>
                    {f.count > 0 && (
                      <span
                        className={`text-[10px] font-mono font-bold px-1.5 py-0.2 rounded-full shrink-0 ${
                          isActive
                            ? "bg-indigo-600 text-white"
                            : f.id === "inbox"
                            ? "bg-indigo-100 text-indigo-700"
                            : "bg-slate-200/80 text-slate-600"
                        }`}
                      >
                        {f.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {selectedFolder === "trash" && threads.length > 0 && currentUser?.role === "owner" && (
              <button
                type="button"
                onClick={() => setShowEmptyTrashModal(true)}
                className="hidden lg:flex items-center justify-center gap-1.5 w-full px-2.5 py-2 rounded-xl border border-rose-200 bg-rose-50/70 hover:bg-rose-100 text-rose-700 text-[11px] font-bold cursor-pointer transition"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Empty Trash</span>
              </button>
            )}
          </aside>

          {/* Pane 2: Search Toolbar & Hairline-Separated Thread List (4 cols) */}
          <section className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-slate-200/80 flex flex-col min-w-0 min-h-0 bg-white">
            {/* Integrated Search & Filters */}
            <div className="p-3 border-b border-slate-100 space-y-2.5 shrink-0">
              <div className="flex items-center gap-1.5">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => {
                      setSelectedThreadIds([]);
                      setSearchQuery(e.target.value);
                    }}
                    placeholder="Search sender, subject, email..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50/80 text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-indigo-400 focus:ring-2 focus:ring-indigo-500/15 focus:outline-none transition"
                  />
                </div>
                <select
                  value={selectedBrand}
                  onChange={(e) => {
                    setSelectedThreadIds([]);
                    setSelectedBrand(e.target.value);
                  }}
                  className="px-2 py-1.5 rounded-lg border border-slate-200 bg-slate-50/80 text-[11px] font-semibold text-slate-700 max-w-[118px] cursor-pointer focus:outline-none focus:border-indigo-400"
                >
                  <option value="all">All Brands</option>
                  {availableComposeBrands.map((b) => (
                    <option key={b.id} value={b.name}>
                      {b.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={async () => {
                    setIsRefreshing(true);
                    try {
                      const syncRes = await fetch("/api/emails/inbound/sync", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ force: true }),
                      });
                      const syncData = await safeParseResponseJson(syncRes);
                      if (syncData?.imported > 0) {
                        toast.success(`Synced ${syncData.imported} new incoming email${syncData.imported > 1 ? "s" : ""}`);
                        refreshAppNotifications();
                      }
                    } catch {}
                    await fetchThreads(true);
                  }}
                  className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-500 hover:text-slate-800 cursor-pointer transition shrink-0"
                  title="Sync IMAP &amp; Refresh Mailbox"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin text-indigo-600" : ""}`} />
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 text-[11px]">
                <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 border border-slate-200/70 gap-0.5">
                  {(["all", "unread", "flagged"] as const).map((lf) => (
                    <button
                      key={lf}
                      type="button"
                      onClick={() => {
                        setSelectedThreadIds([]);
                        setListFilter(lf);
                      }}
                      className={`px-2.5 py-0.5 rounded-md font-semibold capitalize cursor-pointer transition ${
                        listFilter === lf
                          ? "bg-white text-indigo-700 shadow-2xs"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {lf}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  {selectedFolder === "trash" && threads.length > 0 && currentUser?.role === "owner" && (
                    <button
                      type="button"
                      onClick={() => setShowEmptyTrashModal(true)}
                      className="lg:hidden text-rose-600 font-bold hover:underline cursor-pointer"
                    >
                      Empty Trash
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSortOrder((prev) => (prev === "newest" ? "oldest" : "newest"))}
                    className="text-[11px] font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                    title="Toggle chronological order"
                  >
                    {sortOrder === "newest" ? "Newest first" : "Oldest first"}
                  </button>
                </div>
              </div>
            </div>

            {/* Bulk Selection Action Strip */}
            {selectedThreadIds.length > 0 && (
              <div className="px-3 py-2 bg-indigo-50/80 border-b border-indigo-100 flex items-center justify-between gap-2 flex-wrap text-[11px] shrink-0">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedThreadIds(
                        selectedThreadIds.length === threads.length ? [] : threads.map((t) => t.id)
                      )
                    }
                    className="font-bold text-indigo-700 hover:underline cursor-pointer"
                  >
                    {selectedThreadIds.length === threads.length ? "Clear" : "Select All"}
                  </button>
                  <span className="font-semibold text-indigo-950">{selectedThreadIds.length} selected</span>
                </div>
                <div className="flex items-center gap-1 flex-wrap">
                  <button
                    type="button"
                    disabled={Boolean(mutatingEmailAction)}
                    onClick={() => handleToggleUnread()}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold cursor-pointer disabled:opacity-60 disabled:cursor-wait"
                  >
                    {mutatingEmailAction === "unread:bulk" && <Loader2 className="w-3 h-3 animate-spin" />}
                    <span>Read/Unread</span>
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(mutatingEmailAction)}
                    onClick={() => handleMoveToFolder("archive")}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold cursor-pointer disabled:opacity-60 disabled:cursor-wait"
                  >
                    {mutatingEmailAction === "archive:bulk" && <Loader2 className="w-3 h-3 animate-spin" />}
                    <span>Archive</span>
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(mutatingEmailAction)}
                    onClick={() => handleMoveToFolder("junk")}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 hover:bg-amber-100 text-amber-800 font-semibold cursor-pointer disabled:opacity-60 disabled:cursor-wait"
                  >
                    {mutatingEmailAction === "junk:bulk" && <Loader2 className="w-3 h-3 animate-spin" />}
                    <span>Junk</span>
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(mutatingEmailAction)}
                    onClick={() => handleDelete()}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-50 border border-rose-200 hover:bg-rose-100 text-rose-700 font-bold cursor-pointer disabled:opacity-60 disabled:cursor-wait"
                  >
                    {mutatingEmailAction === "delete:bulk" && <Loader2 className="w-3 h-3 animate-spin" />}
                    <span>{mutatingEmailAction === "delete:bulk" ? "Deleting..." : "Delete"}</span>
                  </button>
                </div>
              </div>
            )}

            {/* Thread Rows List */}
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 chat-scrollbar max-h-[52vh] lg:max-h-none">
              {isLoadingThreads ? (
                <div className="p-10 text-center text-xs text-slate-500">
                  <Loader2 className="w-5 h-5 animate-spin mx-auto mb-1.5 text-indigo-600" />
                  Loading email threads...
                </div>
              ) : threads.length === 0 ? (
                <div className="p-10 text-center text-xs text-slate-500 space-y-2">
                  <Mail className="w-7 h-7 text-slate-300 mx-auto" />
                  <p className="font-semibold text-slate-700 capitalize">No messages in {selectedFolder}</p>
                </div>
              ) : (
                threads.map((thread) => {
                  const active = thread.id === (activeThread?.id || "");
                  const isChecked = selectedThreadIds.includes(thread.id);
                  const linkedLead =
                    leads.find((l) => l.id === thread.leadId) ||
                    leads.find(
                      (l) =>
                        (l.emailAddress || "").trim().toLowerCase() ===
                        (thread.authorEmail || "").trim().toLowerCase()
                    );

                  return (
                    <div
                      key={thread.id}
                      onClick={() => handleSelectThread(thread)}
                      className={`px-3.5 py-3 transition cursor-pointer border-l-[3px] ${
                        active
                          ? "bg-indigo-50/75 border-l-indigo-600"
                          : thread.unread
                          ? "bg-white hover:bg-slate-50/90 border-l-indigo-300"
                          : "bg-white hover:bg-slate-50/80 border-l-transparent"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedThreadIds((prev) =>
                                prev.includes(thread.id) ? prev.filter((x) => x !== thread.id) : [...prev, thread.id]
                              );
                            }}
                            className="shrink-0 cursor-pointer text-slate-400 hover:text-indigo-600"
                            aria-label="Select thread"
                          >
                            {isChecked ? (
                              <CheckSquare className="w-3.5 h-3.5 text-indigo-600" />
                            ) : (
                              <Square className={`w-3.5 h-3.5 ${active ? "text-indigo-300" : "text-slate-300"}`} />
                            )}
                          </button>

                          {thread.unread && (
                            <span className="w-2 h-2 rounded-full bg-indigo-600 shrink-0" />
                          )}

                          <span
                            className={`text-xs truncate ${
                              thread.unread || active
                                ? "font-bold text-slate-900"
                                : "font-semibold text-slate-800"
                            }`}
                          >
                            {selectedFolder === "sent" || selectedFolder === "scheduled" || selectedFolder === "drafts"
                              ? `To: ${thread.authorName || thread.authorEmail}`
                              : thread.authorName || thread.authorEmail}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {thread.isFlagged && (
                            <Flag className="w-3 h-3 fill-amber-400 text-amber-500" />
                          )}
                          <span
                            className={`text-[10px] font-medium ${
                              active ? "text-indigo-700 font-semibold" : "text-slate-400"
                            }`}
                          >
                            {formatEmailListTime(thread.lastMessageAt)}
                          </span>
                        </div>
                      </div>

                      <div className="pl-5.5 mt-0.5 space-y-0.5">
                        <div
                          className={`text-xs truncate ${
                            thread.unread ? "font-bold text-slate-900" : "font-medium text-slate-800"
                          }`}
                        >
                          {thread.subject}
                        </div>
                        <p className="text-[11px] text-slate-500 line-clamp-1">
                          {thread.snippet}
                        </p>

                        <div className="flex items-center gap-1.5 pt-1 text-[10px]">
                          <span
                            className={`font-medium px-1.5 py-0.5 rounded border ${
                              active
                                ? "bg-white border-indigo-200/80 text-indigo-800"
                                : "bg-slate-100/80 border-slate-200/80 text-slate-600"
                            }`}
                          >
                            {thread.brandName}
                          </span>
                          {linkedLead && (
                            <span className="font-semibold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200/70">
                              {linkedLead.pipelineStage}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {/* Pane 3: Reading Pane & Integrated CRM Ribbon (6 cols) */}
          <main className="lg:col-span-6 flex flex-col min-w-0 min-h-0 bg-slate-50/35">
            {!activeThread ? (
              <div className="flex-1 flex flex-col items-center justify-center p-10 text-center space-y-2.5 text-slate-500">
                <div className="w-11 h-11 rounded-2xl bg-indigo-50 border border-indigo-100 text-indigo-500 flex items-center justify-center">
                  <Mail className="w-5 h-5" />
                </div>
                <p className="text-sm font-bold text-slate-800">No conversation selected</p>
                <p className="text-xs text-slate-500 max-w-xs">
                  Choose an email thread from the middle list to read messages, track opens, or reply.
                </p>
              </div>
            ) : (
              <>
                {/* 1. Email Subject & Toolbar Header */}
                <div className="px-5 py-3.5 bg-white border-b border-slate-200/80 flex items-start justify-between gap-3 shrink-0">
                  <div className="min-w-0">
                    <h2 className="text-sm sm:text-[15px] font-bold text-slate-900 leading-snug break-words">
                      {activeThread.subject}
                    </h2>
                    <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                      <span className="font-medium text-slate-700">{activeThread.authorName}</span>{" "}
                      <span>&lt;{activeThread.authorEmail}&gt;</span>
                      <span className="mx-1.5 text-slate-300">&bull;</span>
                      <span>
                        Brand: <strong className="text-slate-700">{activeThread.brandName}</strong>
                      </span>
                    </p>
                  </div>

                  <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white divide-x divide-slate-200 shadow-2xs shrink-0 overflow-hidden">
                    <button
                      type="button"
                      disabled={Boolean(mutatingEmailAction)}
                      onClick={() => handleToggleUnread(activeThread.id)}
                      className="p-1.5 hover:bg-slate-50 text-slate-500 hover:text-slate-800 cursor-pointer disabled:opacity-60 disabled:cursor-wait transition"
                      title={activeThread.unread ? "Mark read" : "Mark unread"}
                    >
                      {mutatingEmailAction === `unread:${activeThread.id}` ? (
                        <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
                      ) : activeThread.unread ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(mutatingEmailAction)}
                      onClick={() => handleMoveToFolder("archive", activeThread.id)}
                      className="p-1.5 hover:bg-slate-50 text-slate-500 hover:text-slate-800 cursor-pointer disabled:opacity-60 disabled:cursor-wait transition"
                      title="Archive"
                    >
                      {mutatingEmailAction === `archive:${activeThread.id}` ? (
                        <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
                      ) : (
                        <Archive className="w-4 h-4" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleFlag(activeThread.id, activeThread.isFlagged)}
                      className="p-1.5 hover:bg-slate-50 text-slate-500 hover:text-amber-600 cursor-pointer transition"
                      title="Flag"
                    >
                      <Flag className={`w-4 h-4 ${activeThread.isFlagged ? "fill-amber-500 text-amber-500" : ""}`} />
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(mutatingEmailAction)}
                      onClick={() => handleDelete(activeThread.id)}
                      className="p-1.5 hover:bg-rose-50 text-slate-400 hover:text-rose-600 cursor-pointer disabled:opacity-100 disabled:cursor-wait transition"
                      title={mutatingEmailAction === `delete:${activeThread.id}` ? "Deleting..." : "Delete"}
                    >
                      {mutatingEmailAction === `delete:${activeThread.id}` ? (
                        <Loader2 className="w-4 h-4 animate-spin text-rose-600" />
                      ) : (
                        <Trash2 className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                {/* 2. Integrated Slim CRM Lead Ribbon */}
                {activeThreadLead ? (
                  <div className="bg-slate-50/90 border-b border-slate-200/80 shrink-0">
                    <div className="px-5 py-2 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0 flex-wrap">
                        <button
                          type="button"
                          onClick={() => setIsThreadLeadExpanded((p) => !p)}
                          className="p-0.5 rounded-md hover:bg-slate-200/70 text-slate-500 cursor-pointer"
                          title="Expand CRM Lead Details"
                        >
                          <ChevronRight
                            className={`w-3.5 h-3.5 transition-transform ${
                              isThreadLeadExpanded ? "rotate-90 text-indigo-600" : ""
                            }`}
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsThreadLeadExpanded((p) => !p)}
                          className="font-bold text-xs text-slate-900 hover:text-indigo-600 cursor-pointer truncate max-w-[160px]"
                        >
                          {activeThreadLead.authorName}
                        </button>
                        <span
                          className={`text-[10px] font-bold px-1.5 py-0.2 rounded border ${getStageBadgeStyle(
                            activeThreadLead.pipelineStage
                          )}`}
                        >
                          {activeThreadLead.pipelineStage}
                        </span>
                        <span className="text-[11px] font-bold text-emerald-700">
                          ${activeThreadLead.dealValue.toLocaleString()}
                        </span>
                        <span className="hidden xl:inline text-[11px] text-slate-500 truncate max-w-[180px]">
                          &bull; {formatRepFromStaffList(activeThreadLead.closerPersona, users, activeThreadLead.brandName, activeThreadLead.closerId)}
                        </span>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => setEditingLead(activeThreadLead)}
                          className="p-1.5 rounded-md bg-white border border-slate-200 hover:bg-slate-100 text-slate-500 hover:text-slate-800 cursor-pointer transition"
                          title="Edit Lead"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {isThreadLeadExpanded && (
                      <div className="border-t border-slate-200/80 bg-white">
                        <ExpandableLeadCardDetails
                          lead={activeThreadLead}
                          mode="emails"
                          onEditLead={(l) => setEditingLead(l)}
                          onOpenTranscript={(l) => setTranscriptModalLead(l)}
                        />
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="px-5 py-2 bg-slate-50/90 border-b border-slate-200/80 flex items-center justify-between gap-2 text-xs shrink-0">
                    <span className="text-slate-500 truncate">
                      Unlinked contact ({activeThread.authorEmail})
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setCreateLeadPrefill({
                          name: activeThread.authorName || activeThread.authorEmail.split("@")[0],
                          email: activeThread.authorEmail,
                          brandName: activeThread.brandName,
                        })
                      }
                      className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-[11px] flex items-center gap-1 cursor-pointer shrink-0 transition"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>Save as CRM Lead</span>
                    </button>
                  </div>
                )}

                {/* 3. Email Conversation Stream */}
                <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3 chat-scrollbar min-h-[220px]">
                  {activeThread.messages?.map((msg, idx) => {
                    const isCloser = msg.senderType === "closer";
                    let attachments: EmailAttachment[] = [];
                    if (msg.attachmentsJson) {
                      try {
                        attachments = JSON.parse(msg.attachmentsJson);
                      } catch {}
                    }
                    return (
                      <div
                        key={msg.id || idx}
                        className="p-4 rounded-xl border border-slate-200/90 bg-white shadow-2xs space-y-3"
                      >
                        <div className="flex items-start justify-between gap-3 pb-2.5 border-b border-slate-100">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div
                              className={`w-8 h-8 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 border ${
                                isCloser
                                  ? "bg-indigo-50 text-indigo-700 border-indigo-200"
                                  : "bg-slate-100 text-slate-700 border-slate-200"
                              }`}
                            >
                              {getInitials(msg.senderName || msg.senderEmail)}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-xs font-bold text-slate-900 truncate">
                                  {msg.senderName}
                                </span>
                                <span className="text-[11px] text-slate-400 truncate">
                                  &lt;{msg.senderEmail}&gt;
                                </span>
                                {isCloser && (
                                  <span className="text-[10px] font-semibold px-1.5 py-0.2 rounded bg-indigo-50 text-indigo-700 border border-indigo-200/80">
                                    Sent
                                  </span>
                                )}
                                {isCloser && msg.openCount > 0 && (
                                  <span className="text-[10px] font-semibold px-1.5 py-0.2 rounded bg-emerald-50 text-emerald-700 border border-emerald-200/80">
                                    Opened ({msg.openCount})
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] text-slate-400 mt-0.5 truncate">
                                To {msg.recipientName || msg.recipientEmail} &lt;{msg.recipientEmail}&gt;
                              </div>
                            </div>
                          </div>

                          <span className="text-[11px] text-slate-400 shrink-0 whitespace-nowrap">
                            {new Date(msg.sentAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}
                          </span>
                        </div>

                        <div
                          className="text-[13px] text-slate-700 leading-relaxed crm-email-html overflow-x-auto break-words"
                          dangerouslySetInnerHTML={{ __html: stripTrackingPixels(msg.bodyHtml) }}
                        />

                        {attachments.length > 0 && (
                          <div className="pt-2.5 border-t border-slate-100 flex items-center gap-2 flex-wrap">
                            {attachments.map((att, aIdx) => {
                              const downloadHref = att.fileUrl || att.dataUrl;
                              if (downloadHref) {
                                return (
                                  <a
                                    key={aIdx}
                                    href={downloadHref}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    download={att.name}
                                    className="px-2.5 py-1 rounded-lg bg-slate-50 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-200 text-[11px] font-semibold text-slate-700 hover:text-indigo-700 flex items-center gap-1.5 transition"
                                  >
                                    <Paperclip className="w-3 h-3 text-slate-400" />
                                    <span className="truncate max-w-[200px]">{att.name}</span>
                                    <span className="text-[10px] text-slate-400 font-mono">({att.size})</span>
                                    <Download className="w-3 h-3 text-indigo-500 ml-0.5" />
                                  </a>
                                );
                              }
                              return (
                                <div
                                  key={aIdx}
                                  className="px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-[11px] font-semibold text-slate-700 flex items-center gap-1.5"
                                >
                                  <Paperclip className="w-3 h-3 text-slate-400" />
                                  <span className="truncate max-w-[200px]">{att.name}</span>
                                  <span className="text-[10px] text-slate-400 font-mono">({att.size})</span>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* 4. Bottom Action Dock: Scheduled / Draft / Reply Controls */}
                <div className="px-5 py-3 border-t border-slate-200/80 bg-white shrink-0 space-y-2.5">
                  {activeThread.folder === "scheduled" ? (
                    (() => {
                      const schedMsg =
                        activeThread.messages?.find((m) => m.status === "queued") ||
                        activeThread.messages?.find((m) => m.status === "failed");
                      let lastErr = "";
                      if (schedMsg?.scheduledMetaJson) {
                        try {
                          lastErr = JSON.parse(schedMsg.scheduledMetaJson).lastError || "";
                        } catch {}
                      }
                      const isFailed = schedMsg?.status === "failed";
                      return (
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <span
                              className={`text-xs font-semibold flex items-center gap-1.5 ${
                                isFailed ? "text-rose-700" : "text-indigo-700"
                              }`}
                            >
                              <Clock className="w-3.5 h-3.5" />
                              <span>
                                {isFailed
                                  ? "Scheduled send failed"
                                  : `Scheduled for ${
                                      schedMsg?.scheduledFor
                                        ? new Date(schedMsg.scheduledFor).toLocaleString()
                                        : "Queued"
                                    }`}
                              </span>
                            </span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => handleScheduledAction(activeThread.id, "cancel")}
                                className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold text-xs cursor-pointer"
                              >
                                Cancel Schedule
                              </button>
                              <button
                                type="button"
                                onClick={() => handleScheduledAction(activeThread.id, "send_now")}
                                className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs flex items-center gap-1.5 cursor-pointer transition"
                              >
                                <Send className="w-3.5 h-3.5" />
                                <span>{isFailed ? "Retry Now" : "Send Now"}</span>
                              </button>
                            </div>
                          </div>
                          {isFailed && lastErr && (
                            <div className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-[11px] font-medium">
                              Error: {lastErr}
                            </div>
                          )}
                        </div>
                      );
                    })()
                  ) : activeThread.folder === "drafts" ? (
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-xs font-semibold text-slate-600">
                        Saved Draft &mdash; Ready to edit or send
                      </span>
                      <button
                        type="button"
                        onClick={() => handleResumeDraft(activeThread)}
                        className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs flex items-center gap-1.5 cursor-pointer transition"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Resume &amp; Send Draft</span>
                      </button>
                    </div>
                  ) : !isReplyOpen ? (
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => {
                          const lastMsg = activeThread.messages?.[activeThread.messages.length - 1];
                          setReplyMode("reply");
                          setReplyForwardTo("");
                          setReplyCc("");
                          setReplyAttachments([]);
                          if (lastMsg) {
                            setReplyText(
                              `<p></p><p><br/></p><blockquote><strong>On ${new Date(lastMsg.sentAt).toLocaleString()}, ${lastMsg.senderName} wrote:</strong><br/>${stripTrackingPixels(lastMsg.bodyHtml)}</blockquote>`
                            );
                          } else {
                            setReplyText("<p></p>");
                          }
                          setIsReplyOpen(true);
                        }}
                        className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-xs flex items-center gap-1.5 cursor-pointer shadow-2xs transition"
                      >
                        <Reply className="w-3.5 h-3.5" />
                        <span>Reply</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const lastMsg = activeThread.messages?.[activeThread.messages.length - 1];
                          setReplyMode("replyAll");
                          setReplyForwardTo("");
                          setReplyCc("");
                          setReplyAttachments([]);
                          if (lastMsg) {
                            setReplyText(
                              `<p></p><p><br/></p><blockquote><strong>On ${new Date(lastMsg.sentAt).toLocaleString()}, ${lastMsg.senderName} wrote:</strong><br/>${stripTrackingPixels(lastMsg.bodyHtml)}</blockquote>`
                            );
                          } else {
                            setReplyText("<p></p>");
                          }
                          setIsReplyOpen(true);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold text-xs flex items-center gap-1.5 cursor-pointer transition"
                      >
                        <ReplyAll className="w-3.5 h-3.5" />
                        <span>Reply All</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const lastMsg = activeThread.messages?.[activeThread.messages.length - 1];
                          setReplyMode("forward");
                          setReplyForwardTo("");
                          setReplyCc("");
                          let carriedAtts: EmailAttachment[] = [];
                          if (lastMsg?.attachmentsJson) {
                            try {
                              carriedAtts = JSON.parse(lastMsg.attachmentsJson);
                            } catch {}
                          }
                          setReplyAttachments(carriedAtts);
                          if (lastMsg) {
                            setReplyText(
                              `<p></p><p><br/></p><blockquote><strong>---------- Forwarded message ----------</strong><br/>From: ${lastMsg.senderName} &lt;${lastMsg.senderEmail}&gt;<br/>Subject: ${lastMsg.subject}<br/><br/>${stripTrackingPixels(lastMsg.bodyHtml)}</blockquote>`
                            );
                          } else {
                            setReplyText("<p></p>");
                          }
                          setIsReplyOpen(true);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold text-xs flex items-center gap-1.5 cursor-pointer transition"
                      >
                        <Forward className="w-3.5 h-3.5" />
                        <span>Forward</span>
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2.5 bg-slate-50/70 p-3 rounded-xl border border-slate-200">
                      <div className="flex items-center justify-between gap-2 flex-wrap text-xs pb-2 border-b border-slate-200/70">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-slate-800">
                            {replyMode === "forward"
                              ? "Forward Email"
                              : replyMode === "replyAll"
                              ? `Reply All to ${activeThread.authorName}`
                              : `Replying to ${activeThread.authorName}`}
                          </span>
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-800 border border-indigo-200">
                            From: {activeReplyPersona?.pseudonymName || currentPersona}
                            {activeReplyPersona?.brandEmail
                              ? ` <${activeReplyPersona.brandEmail}>`
                              : ` — No email assigned for ${activeThread.brandName}`}
                          </span>
                        </div>

                        {replyMode !== "forward" && (
                          <div className="inline-flex p-0.5 rounded-lg bg-white border border-slate-200 gap-0.5">
                            <button
                              type="button"
                              onClick={() => setReplyWriteMode("template")}
                              className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition cursor-pointer ${
                                replyWriteMode === "template"
                                  ? "bg-indigo-50 text-indigo-700"
                                  : "text-slate-600 hover:text-slate-900"
                              }`}
                            >
                              Manual Reply
                            </button>
                            <button
                              type="button"
                              onClick={() => setReplyWriteMode("ai")}
                              className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition flex items-center gap-1 cursor-pointer ${
                                replyWriteMode === "ai"
                                  ? "bg-indigo-600 text-white"
                                  : "text-slate-600 hover:text-slate-900"
                              }`}
                            >
                              <Sparkles className="w-3 h-3" />
                              <span>AI Personalization</span>
                            </button>
                          </div>
                        )}
                      </div>

                      {replyMode === "forward" && (
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-bold text-slate-600 w-16">Forward To</span>
                          <input
                            type="email"
                            required
                            value={replyForwardTo}
                            onChange={(e) => setReplyForwardTo(e.target.value)}
                            placeholder="colleague@domain.com"
                            className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-mono text-slate-900 focus:outline-none focus:border-indigo-400"
                          />
                        </div>
                      )}

                      {replyMode === "replyAll" && (
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-bold text-slate-600 w-16">Cc</span>
                          <input
                            type="text"
                            value={replyCc}
                            onChange={(e) => setReplyCc(e.target.value)}
                            placeholder="Optional Cc email(s), comma-separated"
                            className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white font-mono text-slate-900 focus:outline-none focus:border-indigo-400"
                          />
                        </div>
                      )}

                      {replyMode !== "forward" && replyWriteMode === "ai" && (
                        <AiEmailAssistantPanel
                          mode="individual"
                          emailMode="reply"
                          compact
                          defaultOpen
                          brandId={activeThread.brandId || null}
                          brandName={activeThread.brandName || null}
                          repName={activeReplyPersona?.pseudonymName || currentPersona}
                          leadId={activeThread.leadId || null}
                          recipientName={activeThread.authorName || null}
                          recipientEmail={activeThread.authorEmail || null}
                          latestInboundEmail={(() => {
                            const inbound = [...(activeThread.messages || [])]
                              .reverse()
                              .find((m) => m.senderType === "author") ||
                              activeThread.messages?.[activeThread.messages.length - 1];
                            return inbound
                              ? `${inbound.senderName}: ${stripHtml(inbound.bodyHtml).slice(0, 1400)}`
                              : null;
                          })()}
                          existingSubject={activeThread.subject}
                          existingBodyHtml={replyText}
                          personalizationEnabled={replyAiPersonalize}
                          onTogglePersonalization={setReplyAiPersonalize}
                          onApplyResult={(res) => {
                            setReplyText(res.bodyHtml);
                            toast.success("AI reply draft inserted");
                          }}
                        />
                      )}

                      <TipTapEmailEditor
                        content={replyText}
                        onChange={setReplyText}
                        placeholder="Write your reply..."
                        minHeight="120px"
                        brandName={activeThread.brandName || "Sales Desk"}
                        closerPersona={activeReplyPersona?.pseudonymName || currentPersona}
                        closerPhone={activeReplyPersona?.virtualPhoneDid || currentUser?.virtualPhoneDid || ""}
                        brands={availableComposeBrands}
                      />

                      {replyAttachments.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {replyAttachments.map((att, idx) => (
                            <span
                              key={idx}
                              className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-semibold text-slate-700"
                            >
                              <Paperclip className="w-3 h-3 text-slate-400" />
                              <span>{att.name}</span>
                              <button
                                type="button"
                                onClick={() => setReplyAttachments((prev) => prev.filter((_, i) => i !== idx))}
                                className="text-slate-400 hover:text-rose-600 cursor-pointer"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <label className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 flex items-center gap-1 cursor-pointer">
                            <Paperclip className="w-3 h-3 text-slate-500" />
                            <span>Attach</span>
                            <input
                              type="file"
                              multiple
                              className="hidden"
                              onChange={async (e) => {
                                const added = await readFilesAsAttachments(e.target.files);
                                if (added.length) setReplyAttachments((prev) => [...prev, ...added]);
                                e.target.value = "";
                              }}
                            />
                          </label>
                          <button
                            type="button"
                            onClick={() =>
                              setReplyText((prev) => `${prev}${buildPersonaSignatureHtml(activeThread.brandName, activeReplyPersona)}`)
                            }
                            className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 cursor-pointer"
                          >
                            + Signature
                          </button>
                          <button
                            type="button"
                            onClick={() => setContractModalTarget("reply")}
                            className="px-2.5 py-1 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-[11px] font-bold text-emerald-800 flex items-center gap-1 cursor-pointer"
                          >
                            <FileSignature className="w-3 h-3 text-emerald-700" />
                            <span>Contract</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setPaymentModalTarget("reply")}
                            className="px-2.5 py-1 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-[11px] font-bold text-amber-800 flex items-center gap-1 cursor-pointer"
                          >
                            <CreditCard className="w-3 h-3 text-amber-700" />
                            <span>Payment Link</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setPackageModalTarget("reply")}
                            className="px-2.5 py-1 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-[11px] font-bold text-indigo-800 flex items-center gap-1 cursor-pointer"
                          >
                            <Package className="w-3 h-3 text-indigo-700" />
                            <span>Package</span>
                          </button>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setIsReplyOpen(false);
                              setReplyText("<p></p>");
                              setReplyAttachments([]);
                              setReplyForwardTo("");
                              setReplyCc("");
                            }}
                            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={handleSendInlineReply}
                            disabled={isSendingReply || !stripHtml(replyText)}
                            className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-semibold text-xs flex items-center gap-1.5 cursor-pointer transition"
                          >
                            {isSendingReply ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                            <span>{isSendingReply ? "Sending..." : "Send Reply"}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
          </main>
        </div>
      )}

      {/* ===================================================================== */}
      {/* CRM EMAIL COMPOSER MODAL                                              */}
      {/* ===================================================================== */}
      {isComposeOpen && (
        <Portal>
          <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 animate-in fade-in">
            <div
              className={`bg-white rounded-2xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden transition-all duration-200 ${
                isComposeMaximized ? "w-full h-full" : "w-[94vw] max-w-4xl h-[88vh]"
              }`}
            >
              <div className="px-5 py-3.5 bg-white border-b border-slate-200 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2.5">
                  <div className="w-7 h-7 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-700 flex items-center justify-center">
                    <Mail className="w-3.5 h-3.5" />
                  </div>
                  <span className="text-sm font-bold text-slate-900">
                    {composeLeadId ? `Email Lead — ${composeRecipientName || composeTo}` : "Compose New Email"}
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setIsComposeMaximized(!isComposeMaximized)}
                    className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer transition"
                  >
                    {isComposeMaximized ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsComposeOpen(false)}
                    className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer transition"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <form onSubmit={(e) => handleSendCompose(e, false)} className="flex-1 flex flex-col overflow-hidden">
                <div className="p-4 space-y-2 border-b border-slate-100 shrink-0 text-xs">
                  <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-100 flex-wrap">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="w-12 font-bold text-slate-500 text-right">From</span>
                      {assignedComposeBrands.length > 0 ? (
                        <select
                          value={activeComposeBrand?.id || ""}
                          onChange={(e) => setComposeBrandId(e.target.value)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 font-semibold text-slate-800"
                        >
                          {assignedComposeBrands.map((b) => {
                            const bp = getPersonaForBrand(b.id);
                            return (
                              <option key={b.id} value={b.id}>
                                {b.name} — {bp?.pseudonymName || currentPersona} ({bp?.brandEmail})
                              </option>
                            );
                          })}
                        </select>
                      ) : (
                        <>
                          <select
                            value=""
                            disabled
                            className="px-2.5 py-1.5 rounded-lg border border-amber-300 bg-amber-50 font-semibold text-amber-900 cursor-not-allowed"
                          >
                            <option value="">No email assigned to your account</option>
                          </select>
                          <span className="text-[11px] font-semibold text-amber-700">
                            {currentUser?.role === "owner" ? (
                              <>
                                Assign an email to your account in{" "}
                                <Link href="/dashboard/settings" className="underline font-bold">
                                  Settings &rarr; Email Infrastructure
                                </Link>
                                .
                              </>
                            ) : (
                              "Ask your Company Owner to assign a brand email to your account."
                            )}
                          </span>
                        </>
                      )}
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      <div className="inline-flex p-0.5 rounded-lg bg-slate-100 border border-slate-200 gap-0.5">
                        <button
                          type="button"
                          onClick={() => setComposeWriteMode("template")}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition cursor-pointer ${
                            composeWriteMode === "template"
                              ? "bg-white text-slate-900 shadow-2xs"
                              : "text-slate-600 hover:text-slate-900"
                          }`}
                        >
                          Templates &amp; Manual
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setComposeWriteMode("ai");
                            setShowSaveTemplateBox(false);
                          }}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition flex items-center gap-1 cursor-pointer ${
                            composeWriteMode === "ai"
                              ? "bg-indigo-600 text-white shadow-2xs"
                              : "text-slate-600 hover:text-slate-900"
                          }`}
                        >
                          <Sparkles className="w-3 h-3" />
                          <span>AI Personalization</span>
                        </button>
                      </div>

                      {composeWriteMode === "template" &&
                        (emailTemplates.length > 0 || cannedScripts.length > 0 || workSamples.length > 0) && (
                          <select
                            defaultValue=""
                            onChange={(e) => {
                              if (e.target.value) {
                                applyLibrarySelection(e.target.value);
                                e.target.value = "";
                              }
                            }}
                            className="px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50/70 font-semibold text-indigo-800 cursor-pointer max-w-[240px]"
                          >
                            <option value="">Insert Template / Script / Sample...</option>
                            {emailTemplates.length > 0 && (
                              <optgroup label="Email Templates">
                                {emailTemplates.map((t) => (
                                  <option key={t.id} value={`tpl::${t.id}`}>
                                    [{t.category}] {t.title}
                                  </option>
                                ))}
                              </optgroup>
                            )}
                            {cannedScripts.length > 0 && (
                              <optgroup label="My Scripts">
                                {cannedScripts.map((s) => (
                                  <option key={s.id} value={`script::${s.id}`}>
                                    {s.title} ({s.shortcut})
                                  </option>
                                ))}
                              </optgroup>
                            )}
                            {workSamples.length > 0 && (
                              <optgroup label="Portfolio Work Samples">
                                {workSamples.map((w) => (
                                  <option key={w.id} value={`sample::${w.id}`}>
                                    {w.title} ({w.sampleType === "text" ? "Text" : w.fileSize})
                                  </option>
                                ))}
                              </optgroup>
                            )}
                          </select>
                        )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="w-12 font-bold text-slate-500 text-right">To</span>
                    <input
                      type="email"
                      required
                      value={composeTo}
                      onChange={(e) => setComposeTo(e.target.value)}
                      placeholder="author@example.com"
                      className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 font-mono text-slate-900 focus:bg-white focus:outline-none"
                    />
                    <button type="button" onClick={() => setShowCc(!showCc)} className="text-[11px] font-bold text-indigo-600 cursor-pointer">
                      Cc
                    </button>
                    <button type="button" onClick={() => setShowBcc(!showBcc)} className="text-[11px] font-bold text-indigo-600 cursor-pointer">
                      Bcc
                    </button>
                  </div>

                  {showCc && (
                    <div className="flex items-center gap-2">
                      <span className="w-12 font-bold text-slate-500 text-right">Cc</span>
                      <input
                        type="text"
                        value={composeCc}
                        onChange={(e) => setComposeCc(e.target.value)}
                        placeholder="Cc email(s)"
                        className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 font-mono"
                      />
                    </div>
                  )}

                  {showBcc && (
                    <div className="flex items-center gap-2">
                      <span className="w-12 font-bold text-slate-500 text-right">Bcc</span>
                      <input
                        type="text"
                        value={composeBcc}
                        onChange={(e) => setComposeBcc(e.target.value)}
                        placeholder="Bcc email(s)"
                        className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 font-mono"
                      />
                    </div>
                  )}

                  <div className="flex items-center gap-2 pt-1 border-t border-slate-100">
                    <span className="w-12 font-bold text-slate-500 text-right">Subject</span>
                    <input
                      type="text"
                      required
                      value={composeSubject}
                      onChange={(e) => setComposeSubject(e.target.value)}
                      placeholder="Email subject..."
                      className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 font-semibold text-slate-900 focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>

                <div className="flex-1 min-h-0 flex flex-col p-4 overflow-y-auto gap-2">
                  {composeWriteMode === "ai" && (
                    <AiEmailAssistantPanel
                      mode="individual"
                      emailMode="compose"
                      defaultOpen
                      brandId={activeComposeBrand?.id || composeBrandId || null}
                      brandName={activeComposeBrand?.name || null}
                      repName={activeComposePersona?.pseudonymName || currentPersona}
                      leadId={composeLeadId}
                      recipientName={composeRecipientName || null}
                      recipientEmail={composeTo || null}
                      existingSubject={composeSubject}
                      existingBodyHtml={composeBody}
                      personalizationEnabled={composeAiPersonalize}
                      onTogglePersonalization={setComposeAiPersonalize}
                      onApplyResult={(res) => {
                        if (res.subject) setComposeSubject(res.subject);
                        if (res.bodyHtml) setComposeBody(res.bodyHtml);
                        toast.success("AI email draft applied — review below before sending");
                      }}
                    />
                  )}

                  <TipTapEmailEditor
                    content={composeBody}
                    onChange={setComposeBody}
                    placeholder="Type your email message..."
                    minHeight={isComposeMaximized ? "380px" : "200px"}
                    brandName={activeComposeBrand?.name || availableComposeBrands[0]?.name || "Sales Desk"}
                    closerPersona={activeComposePersona?.pseudonymName || currentPersona}
                    closerPhone={activeComposePersona?.virtualPhoneDid || currentUser?.virtualPhoneDid || ""}
                    brands={assignedComposeBrands.length > 0 ? assignedComposeBrands : availableComposeBrands}
                  />

                  {composeAttachments.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {composeAttachments.map((att, idx) => (
                        <span
                          key={idx}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700"
                        >
                          <Paperclip className="w-3.5 h-3.5 text-slate-400" />
                          <span>{att.name}</span>
                          <span className="text-[10px] text-slate-400 font-mono">({att.size})</span>
                          <button
                            type="button"
                            onClick={() => setComposeAttachments((prev) => prev.filter((_, i) => i !== idx))}
                            className="text-slate-400 hover:text-rose-600 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2 shrink-0 flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="submit"
                      disabled={isSendingCompose}
                      className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-semibold text-xs flex items-center gap-1.5 cursor-pointer shadow-2xs transition"
                    >
                      {isSendingCompose ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : composeScheduleMode ? (
                        <Clock className="w-3.5 h-3.5" />
                      ) : (
                        <Send className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {isSendingCompose
                          ? composeScheduleMode
                            ? "Scheduling..."
                            : "Sending..."
                          : composeScheduleMode
                          ? "Schedule Send"
                          : "Send Email"}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setComposeScheduleMode((p) => {
                          const next = !p;
                          if (next && !composeScheduledAt) {
                            const d = new Date(Date.now() + 2 * 3600 * 1000);
                            setComposeScheduledAt(
                              new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
                            );
                          }
                          return next;
                        });
                      }}
                      className={`px-3 py-2 rounded-lg border text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                        composeScheduleMode
                          ? "bg-indigo-600 text-white border-indigo-600"
                          : "bg-white border-slate-200 text-slate-700 hover:bg-slate-100"
                      }`}
                    >
                      <Clock className="w-3.5 h-3.5" />
                      <span>{composeScheduleMode ? "Send Later On" : "Send Later"}</span>
                    </button>

                    <button
                      type="button"
                      onClick={(e) => handleSendCompose(e, true)}
                      className="px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer"
                    >
                      Save Draft
                    </button>

                    <label className="px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer">
                      <Paperclip className="w-3.5 h-3.5 text-slate-500" />
                      <span>Attach File</span>
                      <input
                        type="file"
                        multiple
                        className="hidden"
                        onChange={async (e) => {
                          const added = await readFilesAsAttachments(e.target.files);
                          if (added.length) setComposeAttachments((prev) => [...prev, ...added]);
                          e.target.value = "";
                        }}
                      />
                    </label>

                    <button
                      type="button"
                      onClick={() =>
                        setComposeBody((prev) =>
                          `${prev}${buildPersonaSignatureHtml(
                            activeComposeBrand?.name || "Publishing Desk",
                            activeComposePersona
                          )}`
                        )
                      }
                      className="px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer"
                    >
                      + Signature
                    </button>

                      {composeWriteMode === "template" && (
                      <button
                        type="button"
                        onClick={() => setShowSaveTemplateBox((p) => !p)}
                        className="px-3 py-2 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-xs font-semibold cursor-pointer"
                      >
                        Save as Template
                      </button>
                      )}

                    <button
                      type="button"
                      onClick={() => setContractModalTarget("compose")}
                      className="px-3 py-2 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <FileSignature className="w-3.5 h-3.5 text-emerald-700" />
                      <span>Attach Contract</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setPaymentModalTarget("compose")}
                      className="px-3 py-2 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <CreditCard className="w-3.5 h-3.5 text-amber-700" />
                      <span>Payment Link</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setPackageModalTarget("compose")}
                      className="px-3 py-2 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Package className="w-3.5 h-3.5 text-indigo-700" />
                      <span>Package</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setIsComposeOpen(false)}
                    className="px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 text-xs font-semibold cursor-pointer"
                  >
                    Close
                  </button>

                  {composeScheduleMode && (
                    <div className="w-full pt-2 mt-1 border-t border-slate-200 flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-bold text-indigo-800 flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5" />
                        <span>Send At:</span>
                      </span>
                      <input
                        type="datetime-local"
                        value={composeScheduledAt}
                        onChange={(e) => setComposeScheduledAt(e.target.value)}
                        className="px-2.5 py-1 rounded-lg border border-indigo-200 bg-white font-semibold text-slate-900"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const d = new Date(Date.now() + 2 * 3600 * 1000);
                          setComposeScheduledAt(
                            new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
                          );
                        }}
                        className="px-2 py-1 rounded border border-indigo-200 bg-white text-[11px] font-bold text-indigo-700 cursor-pointer"
                      >
                        +2 Hours
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const d = new Date();
                          d.setDate(d.getDate() + 1);
                          d.setHours(9, 0, 0, 0);
                          setComposeScheduledAt(
                            new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
                          );
                        }}
                        className="px-2 py-1 rounded border border-indigo-200 bg-white text-[11px] font-bold text-indigo-700 cursor-pointer"
                      >
                        Tomorrow 9:00 AM
                      </button>
                    </div>
                  )}

                  {showSaveTemplateBox && (
                    <div className="w-full pt-2 mt-1 border-t border-slate-200 flex items-center gap-2 text-xs">
                      <input
                        type="text"
                        value={newTemplateTitle}
                        onChange={(e) => setNewTemplateTitle(e.target.value)}
                        placeholder="Template name (e.g. Q4 Publishing Proposal)..."
                        className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white"
                      />
                      <button
                        type="button"
                        disabled={isSavingTemplate}
                        onClick={handleSaveCurrentAsTemplate}
                        className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold cursor-pointer disabled:opacity-50 transition"
                      >
                        {isSavingTemplate ? "Saving..." : "Save Template"}
                      </button>
                    </div>
                  )}
                </div>
              </form>
            </div>
          </div>
        </Portal>
      )}

      {/* CRM Modals */}
      {transcriptModalLead && (
        <LeadTranscriptModal
          isOpen={Boolean(transcriptModalLead)}
          onClose={() => setTranscriptModalLead(null)}
          authorName={transcriptModalLead.authorName}
          brandName={transcriptModalLead.brandName}
          transcript={transcriptModalLead.chatHistory}
        />
      )}

      {editingLead && (
        <AddLeadModal
          isOpen={Boolean(editingLead)}
          onClose={() => setEditingLead(null)}
          lead={editingLead}
          currentUser={currentUser}
          onSaveLead={async (savedLeadRecord) => {
            try {
              const res = await fetch("/api/leads", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  ...savedLeadRecord,
                  id: editingLead.id,
                  visitorId: editingLead.visitorId,
                }),
              });
              if (res.ok) {
                toast.success("Lead updated");
                setEditingLead(null);
                await loadLeadsFromApi();
              } else {
                toast.error(await extractApiErrorMessage(res, "Failed to update lead."));
              }
            } catch (err) {
              toast.error(getFriendlyErrorMessage(err, "Failed to update lead."));
            }
          }}
        />
      )}

      {createLeadPrefill && (
        <AddLeadModal
          isOpen={Boolean(createLeadPrefill)}
          onClose={() => setCreateLeadPrefill(null)}
          currentUser={currentUser}
          visitor={{
            id: "",
            authorName: createLeadPrefill.name,
            email: createLeadPrefill.email,
            brandId: resolvedActiveThreadBrandId,
            brandName: createLeadPrefill.brandName,
          } as any}
          onSaveLead={async (newLeadRecord) => {
            try {
              const res = await fetch("/api/leads", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(newLeadRecord),
              });
              const data = await safeParseResponseJson(res);
              if (res.ok && data?.lead?.id) {
                if (activeThread) {
                  await fetch(`/api/emails/threads/${activeThread.id}`, {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ leadId: data.lead.id }),
                  }).catch(() => {});
                }
                toast.success("Lead created & linked in CRM");
                setCreateLeadPrefill(null);
                await Promise.all([loadLeadsFromApi(), fetchThreads(true)]);
              } else {
                toast.error(await extractApiErrorMessage(res, "Failed to create lead.", data));
              }
            } catch (err) {
              toast.error(getFriendlyErrorMessage(err, "Failed to create lead."));
            }
          }}
        />
      )}

      <ConfirmModal
        isOpen={showEmptyTrashModal}
        onClose={() => setShowEmptyTrashModal(false)}
        onConfirm={executeEmptyTrash}
        title="Empty Trash"
        message="Are you sure you want to permanently delete all messages in Trash?"
        confirmText="Empty Trash"
        loadingText="Emptying Trash..."
        cancelText="Cancel"
        variant="danger"
        icon="trash"
      />

      <SendContractModal
        isOpen={Boolean(contractModalTarget)}
        onClose={() => setContractModalTarget(null)}
        mode="email_attach"
        leadContext={
          contractModalTarget === "reply"
            ? activeThreadLead
              ? buildLeadContextFromLead(activeThreadLead)
              : activeThread
              ? {
                  clientName: activeThread.authorName,
                  clientEmail: activeThread.authorEmail,
                  clientPhone: activeThread.authorPhone || null,
                  genre: activeThread.genre || null,
                  dealValue: activeThread.dealValue || null,
                  depositAmount: activeThread.depositAmount || null,
                  brandId: resolvedActiveThreadBrandId || null,
                  brandName: activeThread.brandName || null,
                }
              : null
            : composeLeadId
            ? buildLeadContextFromLead(leads.find((l) => l.id === composeLeadId))
            : {
                clientName: composeRecipientName || null,
                clientEmail: composeTo || null,
                brandId: composeBrandId || activeComposeBrand?.id || null,
                brandName: activeComposeBrand?.name || null,
              }
        }
        onAttachToEmail={(att) => {
          if (contractModalTarget === "reply") {
            setReplyAttachments((prev) => [...prev, att]);
            toast.success(`Attached contract "${att.name}" to reply`);
          } else {
            setComposeAttachments((prev) => [...prev, att]);
            toast.success(`Attached contract "${att.name}" to email`);
          }
        }}
      />

      <SendPaymentLinkModal
        isOpen={Boolean(paymentModalTarget)}
        onClose={() => {
          setPaymentModalTarget(null);
          setPaymentPackageHandoff(null);
        }}
        mode="email_insert"
        initialPackage={paymentPackageHandoff}
        leadContext={
          paymentModalTarget === "reply"
            ? activeThreadLead
              ? buildPaymentContextFromLead(activeThreadLead)
              : activeThread
              ? {
                  clientName: activeThread.authorName,
                  clientEmail: activeThread.authorEmail,
                  clientPhone: activeThread.authorPhone || null,
                  dealValue: activeThread.dealValue || null,
                  depositAmount: activeThread.depositAmount || null,
                  brandId: resolvedActiveThreadBrandId || null,
                  brandName: activeThread.brandName || null,
                }
              : null
            : composeLeadId
            ? buildPaymentContextFromLead(leads.find((l) => l.id === composeLeadId))
            : {
                clientName: composeRecipientName || null,
                clientEmail: composeTo || null,
                brandId: composeBrandId || activeComposeBrand?.id || null,
                brandName: activeComposeBrand?.name || null,
              }
        }
        onInsertToEmail={(htmlBlock, _plain, pl) => {
          if (paymentModalTarget === "reply") {
            setReplyText((prev) => `${prev}${htmlBlock}`);
            toast.success(`Inserted payment link (${pl.referenceCode}) into reply`);
          } else {
            setComposeBody((prev) => `${prev}${htmlBlock}`);
            toast.success(`Inserted payment link (${pl.referenceCode}) into email`);
          }
          setPaymentPackageHandoff(null);
        }}
      />

      <PackagesModal
        isOpen={Boolean(packageModalTarget)}
        onClose={() => setPackageModalTarget(null)}
        mode="email_insert"
        leadContext={
          packageModalTarget === "reply"
            ? activeThreadLead
              ? buildPaymentContextFromLead(activeThreadLead)
              : activeThread
              ? {
                  clientName: activeThread.authorName,
                  clientEmail: activeThread.authorEmail,
                  clientPhone: activeThread.authorPhone || null,
                  brandId: resolvedActiveThreadBrandId || null,
                  brandName: activeThread.brandName || null,
                }
              : null
            : composeLeadId
            ? buildPaymentContextFromLead(leads.find((l) => l.id === composeLeadId))
            : {
                clientName: composeRecipientName || null,
                clientEmail: composeTo || null,
                brandId: composeBrandId || activeComposeBrand?.id || null,
                brandName: activeComposeBrand?.name || null,
              }
        }
        onInsertToEmail={(htmlBlock, pkgSummary) => {
          if (packageModalTarget === "reply") {
            setReplyText((prev) => `${prev}${htmlBlock}`);
            toast.success(`Inserted package "${pkgSummary.packageName}" into reply`);
          } else {
            setComposeBody((prev) => `${prev}${htmlBlock}`);
            toast.success(`Inserted package "${pkgSummary.packageName}" into email`);
          }
        }}
        onCreatePaymentLink={(handoff) => {
          const target = packageModalTarget || "compose";
          setPaymentPackageHandoff(handoff);
          setPaymentModalTarget(target);
        }}
      />
    </div>
  );
}
