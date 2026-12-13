"use client";

import React, { useState, useEffect } from "react";
import { useAuth } from "@/context/AuthContext";
import { BrandInfo, BrandDocTemplate } from "@/types/auth";
import { BrandDocumentPreviewModal } from "@/components/settings/BrandDocumentPreviewModal";
import { ConfirmModal } from "@/components/common/ConfirmModal";
import {
  Settings,
  Building2,
  Tag,
  Clock,
  Shield,
  Bell,
  Database,
  Save,
  CheckCircle2,
  AlertCircle,
  RotateCcw,
  Download,
  Trash2,
  Plus,
  Edit2,
  Eye,
  EyeOff,
  Volume2,
  VolumeX,
  Phone,
  Mail,
  Globe,
  DollarSign,
  Calendar,
  Lock,
  Sparkles,
  FileText,
  ShieldCheck,
  Scale,
  MapPin,
  UploadCloud,
  Check,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  Printer,
  UserCheck,
  Zap,
  MessageSquare,
  Copy,
  Code,
  Layers,
  Play,
} from "lucide-react";
import {
  VISITOR_SOUND_PRESETS,
  MESSAGE_SOUND_PRESETS,
  playAlertPresetPreview,
} from "@/utils/audioAlerts";
import { MyBrandPersonasTab } from "@/components/settings/MyBrandPersonasTab";
import { CreateBrandModal } from "@/components/settings/CreateBrandModal";
import { ChatFloorSettingsTab } from "@/components/settings/ChatFloorSettingsTab";
import { EmailSettingsTab } from "@/components/settings/EmailSettingsTab";
import { LeadIntakeTaxonomiesTab } from "@/components/settings/LeadIntakeTaxonomiesTab";
import { DataStorageSettingsTab } from "@/components/settings/DataStorageSettingsTab";
import { ChangePasswordTab } from "@/components/settings/ChangePasswordTab";
import { ToggleSwitch } from "@/components/common/ToggleSwitch";

type SettingsTab = "personas" | "agency" | "chat_floor" | "email" | "brands" | "taxonomies" | "pipeline" | "privacy" | "notifications" | "data" | "security";

interface CRMSettingsState {
  // Agency Profile
  agencyLegalName: string;
  supportEmail: string;
  operationalTimezone: string;
  baseCurrency: string;
  didPrefix: string;

  // Pipeline & SLAs
  defaultFollowupCadenceHours: number;
  coldPoolThresholdDays: number;
  defaultDepositPercent: number;
  quickScheduleChannels: string[];

  // Privacy & Data Masking
  dataMaskingEnabled: boolean;
  maskPhoneNumberForReps: boolean;
  maskEmailForReps: boolean;
  requireLeadClaimAudit: boolean;

  // Notifications & Sound
  chatSoundAlert: boolean;
  overdueSoundAlert: boolean;
  desktopPushEnabled: boolean;
}

const DEFAULT_SETTINGS: CRMSettingsState = {
  agencyLegalName: "",
  supportEmail: "",
  operationalTimezone: "America/New_York",
  baseCurrency: "USD ($)",
  didPrefix: "+1 (302)",

  defaultFollowupCadenceHours: 24,
  coldPoolThresholdDays: 5,
  defaultDepositPercent: 50,
  quickScheduleChannels: ["Phone Call", "Email", "Text / SMS", "Contract Review Call"],

  dataMaskingEnabled: false,
  maskPhoneNumberForReps: false,
  maskEmailForReps: false,
  requireLeadClaimAudit: true,

  chatSoundAlert: true,
  overdueSoundAlert: true,
  desktopPushEnabled: false,
};

export default function SettingsPage() {
  const { agencyName, updateAgencyName, brands, updateBrands, currentUser } = useAuth();
  const isOwner = currentUser?.role === "owner";
  const [activeTab, setActiveTab] = useState<SettingsTab>(isOwner ? "agency" : "personas");

  // Support deep linking via /dashboard/settings?tab=...
  useEffect(() => {
    if (typeof window === "undefined") return;
    const rawParam = new URLSearchParams(window.location.search).get("tab");
    const aliasMap: Record<string, SettingsTab> = {
      data_storage: "data",
      chat: "chat_floor",
      followups: "pipeline",
      password: "security",
      change_password: "security",
    };
    const resolved = (rawParam && (aliasMap[rawParam] || rawParam)) as SettingsTab | null;
    const validTabs: SettingsTab[] = [
      "agency", "brands", "personas", "data", "chat_floor", "email", "taxonomies", "pipeline", "privacy", "notifications", "security",
    ];
    if (resolved && validTabs.includes(resolved)) {
      setActiveTab(resolved);
    }
  }, []);

  // Enforce role-based tab restriction: non-owners can access personas, genres, notifications, or security (change password)
  useEffect(() => {
    if (
      !isOwner &&
      activeTab !== "personas" &&
      activeTab !== "taxonomies" &&
      activeTab !== "notifications" &&
      activeTab !== "security"
    ) {
      setActiveTab("personas");
    }
  }, [isOwner, activeTab]);
  const [settings, setSettings] = useState<CRMSettingsState>(() => ({
    ...DEFAULT_SETTINGS,
    agencyLegalName: agencyName && agencyName !== "PublishFlow Workspace" ? agencyName : "",
  }));
  const [editingBrands, setEditingBrands] = useState<BrandInfo[]>(brands);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [isCreateBrandModalOpen, setIsCreateBrandModalOpen] = useState(false);

  // Brand document preview modal state
  const [previewDocModal, setPreviewDocModal] = useState<{
    brand: BrandInfo;
    docTemplate: BrandDocTemplate;
  } | null>(null);

  // Active subtab for each brand: "overview" | "address" | "docs" | "chat_widget"
  const [activeBrandSubTab, setActiveBrandSubTab] = useState<Record<string, "overview" | "address" | "docs" | "chat_widget">>({});
  const [expandedDocTerms, setExpandedDocTerms] = useState<Record<string, boolean>>({});
  const [uploadToast, setUploadToast] = useState<string | null>(null);
  const docFileInputRef = React.useRef<HTMLInputElement | null>(null);
  const pendingDocUploadRef = React.useRef<{ brandId: string; docType: "nda" | "contract" } | null>(null);
  const [brandToDelete, setBrandToDelete] = useState<BrandInfo | null>(null);
  const [brandAlertMessage, setBrandAlertMessage] = useState<string | null>(null);
  const [isResetConfirmOpen, setIsResetConfirmOpen] = useState(false);
  const [origin, setOrigin] = useState("http://localhost:3000");
  const [copiedBrandSnippet, setCopiedBrandSnippet] = useState<{ id: string; type: "link" | "script" | "iframe" } | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined") {
      setOrigin(window.location.origin);
    }
  }, []);

  const handleCopyBrandSnippet = (id: string, type: "link" | "script" | "iframe", text: string) => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      navigator.clipboard.writeText(text);
      setCopiedBrandSnippet({ id, type });
      setTimeout(() => setCopiedBrandSnippet(null), 2500);
    }
  };

  // Load shared CRM settings from PostgreSQL first, falling back to local cache
  useEffect(() => {
    let active = true;
    async function loadSharedSettings() {
      try {
        const res = await fetch("/api/settings/chat", { cache: "no-store" });
        if (res.ok) {
          const data = await res.json();
          const rawJson = data?.settings?.crmSettingsJson;
          if (rawJson && active) {
            const parsed = typeof rawJson === "string" ? JSON.parse(rawJson) : rawJson;
            setSettings((prev) => ({
              ...prev,
              ...parsed,
              agencyLegalName: parsed.agencyLegalName || agencyName || prev.agencyLegalName,
            }));
            return;
          }
        }
      } catch {}
      try {
        const saved = localStorage.getItem("omni_crm_settings");
        if (saved && active) {
          setSettings((prev) => ({ ...prev, ...JSON.parse(saved) }));
        }
      } catch {}
    }
    loadSharedSettings();
    return () => {
      active = false;
    };
  }, [agencyName]);

  // Keep editingBrands synced with AuthContext
  useEffect(() => {
    setEditingBrands(brands);
  }, [brands]);

  // Handle Save (persists shared CRM settings to PostgreSQL + updates brands)
  const handleSave = async (tabName: string) => {
    try {
      localStorage.setItem("omni_crm_settings", JSON.stringify(settings));
      if (settings.agencyLegalName.trim()) {
        updateAgencyName(settings.agencyLegalName.trim());
      }
      if (isOwner) {
        const res = await fetch("/api/settings/chat", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ crmSettingsJson: settings }),
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          setSavedNotice(errData?.error || "Failed to save settings to workspace database.");
          setTimeout(() => setSavedNotice(null), 4000);
          return;
        }
        updateBrands(editingBrands);
      }
      setSavedNotice(`${tabName} settings saved to workspace database!`);
      setTimeout(() => setSavedNotice(null), 3500);
    } catch {
      setSavedNotice("Failed to save settings. Please check your connection and permissions.");
      setTimeout(() => setSavedNotice(null), 3500);
    }
  };

  // Brand editing helper
  const handleUpdateBrand = <K extends keyof BrandInfo>(
    id: string,
    field: K,
    value: BrandInfo[K]
  ) => {
    setEditingBrands(prev =>
      prev.map(b => (b.id === id ? { ...b, [field]: value } : b))
    );
  };

  // Brand doc template update helper
  const handleUpdateBrandDoc = (
    brandId: string,
    docType: "nda" | "contract",
    updates: Partial<BrandDocTemplate>
  ) => {
    setEditingBrands(prev =>
      prev.map(b => {
        if (b.id !== brandId) return b;
        const targetKey = docType === "nda" ? "ndaTemplate" : "contractTemplate";
        const currentDoc = b[targetKey];
        if (!currentDoc) return b;
        return {
          ...b,
          [targetKey]: {
            ...currentDoc,
            ...updates,
            lastUpdated: new Date().toISOString().slice(0, 10),
          },
        };
      })
    );
  };

  // Real PDF template file picker & upload via /api/upload
  const handleUploadBrandDoc = (brandId: string, docType: "nda" | "contract") => {
    pendingDocUploadRef.current = { brandId, docType };
    docFileInputRef.current?.click();
  };

  const handleDocFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const target = pendingDocUploadRef.current;
    e.target.value = "";
    if (!file || !target) return;

    const brand = editingBrands.find((b) => b.id === target.brandId);
    const fd = new FormData();
    fd.append("file", file);
    fd.append("category", target.docType === "nda" ? "NDA Template" : "Sales Contract Template");

    try {
      const res = await fetch("/api/upload", { method: "POST", body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        setUploadToast(data?.error || "Failed to upload PDF template.");
        setTimeout(() => setUploadToast(null), 4000);
        return;
      }

      handleUpdateBrandDoc(target.brandId, target.docType, {
        fileName: data.fileName || file.name,
        fileSize: data.fileSize || `${Math.max(1, Math.round(file.size / 1024))} KB`,
        version: "Uploaded (Click Save All Changes to persist)",
        lastUpdated: new Date().toISOString().slice(0, 10),
      });

      setUploadToast(
        `✓ Uploaded "${data.fileName || file.name}" for ${brand?.name || "brand"}. Click "Save All Changes" to apply.`
      );
      setTimeout(() => setUploadToast(null), 4500);
    } catch {
      setUploadToast("Network error while uploading PDF template.");
      setTimeout(() => setUploadToast(null), 4000);
    }
  };

  const handleAddBrand = () => {
    const newId = `brand-${Date.now()}`;
    const newBrand: BrandInfo = {
      id: newId,
      name: "New Publishing Brand",
      tagline: "Professional Ghostwriting & KDP Publishing",
      primaryColor: "#4f46e5",
      defaultDomain: "newbrandbooks.com",
      legalEntityName: "New Publishing Brand LLC",
      registeredAddress: "1201 N Orange St, Suite 700",
      registeredCity: "Wilmington",
      registeredState: "Delaware",
      registeredZip: "19801",
      registeredCountry: "United States",
      officialPhoneDid: "+1 (302) 555-0199",
      officialSupportEmail: "support@newbrandbooks.com",
      officialContractsEmail: "legal@newbrandbooks.com",
      governingState: "Delaware",
      strictAutomatedMode: true,
      requireCryptographicAuditSeal: true,
      defaultSignerTitle: "Senior Managing Editor & Operations VP",
      ndaTemplate: {
        id: `${newId}-nda`,
        docType: "nda",
        title: "Mutual Non-Disclosure Agreement (NDA)",
        version: "v2.4 (Strict Anti-Leak)",
        isEnabled: true,
        fileFormat: "pdf",
        governingState: "Delaware",
        standardTurnaroundDays: 1,
        fileName: "NewBrand-Mutual-NDA-Template.pdf",
        fileSize: "680 KB",
        lastUpdated: new Date().toISOString().slice(0, 10),
        customTerms:
          "Strict non-disclosure of author IP, book manuscripts, marketing strategies, and commercial royalties. All negotiations remain privileged and confidential under State of Delaware governing statutes.",
        arbitrationCity: "Wilmington, DE",
      },
      contractTemplate: {
        id: `${newId}-contract`,
        docType: "contract",
        title: "Master Ghostwriting & Book Publishing Sales Contract",
        version: "v3.2 (Zero-Error Guarded)",
        isEnabled: true,
        fileFormat: "pdf",
        governingState: "Delaware",
        standardTurnaroundDays: 3,
        fileName: "NewBrand-Master-Sales-Contract.pdf",
        fileSize: "1.4 MB",
        lastUpdated: new Date().toISOString().slice(0, 10),
        customTerms:
          "Author retains 100% intellectual property, worldwide rights, and royalties. Firm delivery turnaround SLA guaranteed with milestone escrow deposits.",
        arbitrationCity: "Wilmington, DE",
        paymentMilestones:
          "50% upfront commitment, 25% upon mid-manuscript draft review, 25% final sign-off & Amazon KDP distribution setup.",
      },
    };
    setEditingBrands(prev => [...prev, newBrand]);
    setActiveBrandSubTab(prev => ({ ...prev, [newId]: "address" }));
  };

  const handleDeleteBrand = (id: string) => {
    if (editingBrands.length <= 1) {
      setBrandAlertMessage(
        "You must keep at least one active publishing brand in the CRM. Add or retain another brand before removing this one."
      );
      return;
    }
    const found = editingBrands.find(b => b.id === id);
    if (found) {
      setBrandToDelete(found);
    }
  };

  const confirmDeleteBrand = () => {
    if (brandToDelete) {
      setEditingBrands(prev => prev.filter(b => b.id !== brandToDelete.id));
      setUploadToast(`Brand "${brandToDelete.name}" was removed.`);
      setTimeout(() => setUploadToast(null), 3500);
      setBrandToDelete(null);
    }
  };

  // Export Live Database JSON Backup
  const handleExportData = async () => {
    try {
      const [leadsRes, staffRes, brandsRes] = await Promise.all([
        fetch("/api/leads", { cache: "no-store" }),
        fetch("/api/employees", { cache: "no-store" }),
        fetch("/api/brands", { cache: "no-store" }),
      ]);
      const [leadsData, staffData, brandsData] = await Promise.all([
        leadsRes.json().catch(() => ({})),
        staffRes.json().catch(() => ({})),
        brandsRes.json().catch(() => ({})),
      ]);

      const exportObject = {
        exportedAt: new Date().toISOString(),
        companyName: settings.agencyLegalName || agencyName || "PublishFlow Workspace",
        settings,
        brands: Array.isArray(brandsData?.brands) ? brandsData.brands : editingBrands,
        staff: Array.isArray(staffData?.users) ? staffData.users : [],
        leads: Array.isArray(leadsData?.leads) ? leadsData.leads : [],
      };

      const blob = new Blob([JSON.stringify(exportObject, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `publishflow-crm-backup-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      setUploadToast("Could not export CRM database backup. Check connection permissions.");
      setTimeout(() => setUploadToast(null), 3500);
    }
  };

  return (
    <div className="max-w-7xl mx-auto pb-12 space-y-4">
      <input
        ref={docFileInputRef}
        type="file"
        accept=".pdf,application/pdf"
        onChange={handleDocFileChange}
        className="hidden"
      />
      {/* 1. Sleek Executive Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2.5 border-b border-slate-200">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0 shadow-2xs">
            <Settings className="w-4 h-4 text-indigo-400" />
          </div>
          <div>
            <h1 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
              Settings &amp; Floor Configuration
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-700 shadow-2xs flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            <span>{editingBrands.length} Brands Connected</span>
          </span>

          {isOwner && (
            <button
              type="button"
              onClick={handleExportData}
              className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 text-slate-700 font-semibold text-xs border border-slate-200 transition flex items-center gap-1.5 cursor-pointer shadow-2xs"
              title="Export CRM database backup JSON"
            >
              <Download className="w-3.5 h-3.5 text-slate-500" />
              <span>Export Backup</span>
            </button>
          )}
        </div>
      </div>

      {/* Save Success Notice Banner */}
      {savedNotice && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold flex items-center gap-2 shadow-2xs animate-in fade-in">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{savedNotice}</span>
        </div>
      )}

      {/* 2. Master-Detail Layout: Settings Sidebar + Content Area */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Dedicated Settings Sidebar (3 cols on lg) */}
        <aside className="lg:col-span-3 space-y-3 lg:sticky lg:top-3">
          <nav className="bg-white rounded-2xl border border-slate-200/90 p-2.5 shadow-2xs space-y-3">
            {isOwner ? (
              <>
                {/* Group 1: CHANNELS & FLOOR */}
                <div>
                  <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Channels &amp; Floor
                  </div>
                  <div className="space-y-0.5 mt-0.5">
                    <button
                      type="button"
                      onClick={() => setActiveTab("chat_floor")}
                      className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-semibold transition cursor-pointer text-left ${
                        activeTab === "chat_floor"
                          ? "bg-slate-900 text-white shadow-xs font-bold"
                          : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Zap className={`w-3.5 h-3.5 shrink-0 ${activeTab === "chat_floor" ? "text-indigo-400" : "text-slate-400"}`} />
                        <span className="truncate">Chat Floor &amp; Routing</span>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveTab("email")}
                      className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-semibold transition cursor-pointer text-left ${
                        activeTab === "email"
                          ? "bg-slate-900 text-white shadow-xs font-bold"
                          : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Mail className={`w-3.5 h-3.5 shrink-0 ${activeTab === "email" ? "text-indigo-400" : "text-slate-400"}`} />
                        <span className="truncate">Email Infrastructure</span>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveTab("personas")}
                      className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-semibold transition cursor-pointer text-left ${
                        activeTab === "personas"
                          ? "bg-slate-900 text-white shadow-xs font-bold"
                          : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <UserCheck className={`w-3.5 h-3.5 shrink-0 ${activeTab === "personas" ? "text-indigo-400" : "text-slate-400"}`} />
                        <span className="truncate">My Brand Personas</span>
                      </div>
                    </button>
                  </div>
                </div>

                {/* Group 2: AGENCY & ASSETS */}
                <div className="pt-2 border-t border-slate-100">
                  <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Agency &amp; Assets
                  </div>
                  <div className="space-y-0.5 mt-0.5">
                    <button
                      type="button"
                      onClick={() => setActiveTab("agency")}
                      className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-semibold transition cursor-pointer text-left ${
                        activeTab === "agency"
                          ? "bg-slate-900 text-white shadow-xs font-bold"
                          : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Building2 className={`w-3.5 h-3.5 shrink-0 ${activeTab === "agency" ? "text-indigo-400" : "text-slate-400"}`} />
                        <span className="truncate">Agency Profile</span>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveTab("brands")}
                      className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-semibold transition cursor-pointer text-left ${
                        activeTab === "brands"
                          ? "bg-slate-900 text-white shadow-xs font-bold"
                          : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Tag className={`w-3.5 h-3.5 shrink-0 ${activeTab === "brands" ? "text-indigo-400" : "text-slate-400"}`} />
                        <span className="truncate">Brands</span>
                      </div>
                      <span className={`text-[10px] font-mono font-bold px-1.5 py-0.2 rounded-full shrink-0 ${
                        activeTab === "brands" ? "bg-slate-800 text-slate-300" : "bg-slate-100 text-slate-600"
                      }`}>
                        {editingBrands.length}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveTab("taxonomies")}
                      className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-semibold transition cursor-pointer text-left ${
                        activeTab === "taxonomies"
                          ? "bg-slate-900 text-white shadow-xs font-bold"
                          : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Layers className={`w-3.5 h-3.5 shrink-0 ${activeTab === "taxonomies" ? "text-indigo-400" : "text-slate-400"}`} />
                        <span className="truncate">Genres &amp; Form Options</span>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveTab("pipeline")}
                      className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-semibold transition cursor-pointer text-left ${
                        activeTab === "pipeline"
                          ? "bg-slate-900 text-white shadow-xs font-bold"
                          : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Clock className={`w-3.5 h-3.5 shrink-0 ${activeTab === "pipeline" ? "text-indigo-400" : "text-slate-400"}`} />
                        <span className="truncate">Follow-ups &amp; SLA</span>
                      </div>
                    </button>
                  </div>
                </div>

                {/* Group 3: SECURITY & SYSTEM */}
                <div className="pt-2 border-t border-slate-100">
                  <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Security &amp; System
                  </div>
                  <div className="space-y-0.5 mt-0.5">
                    <button
                      type="button"
                      onClick={() => setActiveTab("privacy")}
                      className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-semibold transition cursor-pointer text-left ${
                        activeTab === "privacy"
                          ? "bg-slate-900 text-white shadow-xs font-bold"
                          : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Shield className={`w-3.5 h-3.5 shrink-0 ${activeTab === "privacy" ? "text-indigo-400" : "text-slate-400"}`} />
                        <span className="truncate">Data Privacy &amp; Masking</span>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveTab("notifications")}
                      className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-semibold transition cursor-pointer text-left ${
                        activeTab === "notifications"
                          ? "bg-slate-900 text-white shadow-xs font-bold"
                          : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Bell className={`w-3.5 h-3.5 shrink-0 ${activeTab === "notifications" ? "text-indigo-400" : "text-slate-400"}`} />
                        <span className="truncate">Alerts &amp; Audio</span>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveTab("data")}
                      className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-semibold transition cursor-pointer text-left ${
                        activeTab === "data"
                          ? "bg-slate-900 text-white shadow-xs font-bold"
                          : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Database className={`w-3.5 h-3.5 shrink-0 ${activeTab === "data" ? "text-indigo-400" : "text-slate-400"}`} />
                        <span className="truncate">Data, Storage &amp; Backups</span>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveTab("security")}
                      className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-semibold transition cursor-pointer text-left ${
                        activeTab === "security"
                          ? "bg-slate-900 text-white shadow-xs font-bold"
                          : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Lock className={`w-3.5 h-3.5 shrink-0 ${activeTab === "security" ? "text-indigo-400" : "text-slate-400"}`} />
                        <span className="truncate">Change Password</span>
                      </div>
                    </button>
                  </div>
                </div>
              </>
            ) : (
              /* Non-Owner Roles (Sales Rep, Sales Lead, Closer, Marketer): Only Personal Features */
              <div>
                <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  My Configuration
                </div>
                <div className="space-y-0.5 mt-0.5">
                  <button
                    type="button"
                    onClick={() => setActiveTab("personas")}
                    className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-semibold transition cursor-pointer text-left ${
                      activeTab === "personas"
                        ? "bg-slate-900 text-white shadow-xs font-bold"
                        : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <UserCheck className={`w-3.5 h-3.5 shrink-0 ${activeTab === "personas" ? "text-indigo-400" : "text-slate-400"}`} />
                      <span className="truncate">My Brand Personas</span>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab("taxonomies")}
                    className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-semibold transition cursor-pointer text-left ${
                      activeTab === "taxonomies"
                        ? "bg-slate-900 text-white shadow-xs font-bold"
                        : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Layers className={`w-3.5 h-3.5 shrink-0 ${activeTab === "taxonomies" ? "text-indigo-400" : "text-slate-400"}`} />
                      <span className="truncate">Manuscript Genres</span>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab("notifications")}
                    className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-semibold transition cursor-pointer text-left ${
                      activeTab === "notifications"
                        ? "bg-slate-900 text-white shadow-xs font-bold"
                        : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Bell className={`w-3.5 h-3.5 shrink-0 ${activeTab === "notifications" ? "text-indigo-400" : "text-slate-400"}`} />
                      <span className="truncate">Alerts &amp; Audio</span>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab("security")}
                    className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-semibold transition cursor-pointer text-left ${
                      activeTab === "security"
                        ? "bg-slate-900 text-white shadow-xs font-bold"
                        : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Lock className={`w-3.5 h-3.5 shrink-0 ${activeTab === "security" ? "text-indigo-400" : "text-slate-400"}`} />
                      <span className="truncate">Change Password</span>
                    </div>
                  </button>
                </div>
              </div>
            )}
          </nav>
        </aside>

        {/* Right: Active Settings Panel (9 cols on lg) */}
        <section className="lg:col-span-9 min-w-0 space-y-4">
          {/* TAB 0: My Brand Personas */}
          {activeTab === "personas" && (
            <MyBrandPersonasTab />
          )}

          {/* ACCOUNT SECURITY: Change Password (All Roles) */}
          {activeTab === "security" && (
            <ChangePasswordTab />
          )}

      {/* TAB: Chat Floor & Routing (Owner only) */}
      {activeTab === "chat_floor" && isOwner && (
        <ChatFloorSettingsTab />
      )}

      {/* TAB: Email & SMTP Infrastructure (Owner only) */}
      {activeTab === "email" && isOwner && (
        <EmailSettingsTab />
      )}

      {/* TAB 1: Agency Profile (Owner only) */}
      {activeTab === "agency" && isOwner && (
        <div className="bg-white rounded-2xl border border-slate-200/90 p-6 shadow-2xs space-y-6">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <Building2 className="w-4 h-4 text-indigo-600" />
              <span>Agency &amp; Floor Identity</span>
            </h3>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 block">
                Agency Legal Name
              </label>
              <div className="relative">
                <Building2 className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={settings.agencyLegalName}
                  onChange={e =>
                    setSettings({ ...settings, agencyLegalName: e.target.value })
                  }
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 block">
                Support / Escalations Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="email"
                  value={settings.supportEmail}
                  onChange={e =>
                    setSettings({ ...settings, supportEmail: e.target.value })
                  }
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 block">
                Primary Floor Timezone
              </label>
              <div className="relative">
                <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <select
                  value={settings.operationalTimezone}
                  onChange={e =>
                    setSettings({ ...settings, operationalTimezone: e.target.value })
                  }
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                >
                  <option value="America/New_York">Eastern Time (US &amp; Canada — EST/EDT)</option>
                  <option value="America/Chicago">Central Time (US &amp; Canada — CST/CDT)</option>
                  <option value="America/Denver">Mountain Time (US &amp; Canada — MST/MDT)</option>
                  <option value="America/Los_Angeles">Pacific Time (US &amp; Canada — PST/PDT)</option>
                  <option value="America/Halifax">Atlantic Time (Canada — AST/ADT)</option>
                  <option value="America/St_Johns">Newfoundland Time (Canada — NST/NDT)</option>
                  <option value="America/Regina">Saskatchewan (Canada — CST No DST)</option>
                  <option value="Europe/London">United Kingdom / London (GMT / BST)</option>
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 block">
                Operational Currency
              </label>
              <div className="relative">
                <DollarSign className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <select
                  value={settings.baseCurrency}
                  onChange={e =>
                    setSettings({ ...settings, baseCurrency: e.target.value })
                  }
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                >
                  <option value="USD ($)">USD ($) — United States Dollar</option>
                  <option value="GBP (£)">GBP (£) — British Pound</option>
                  <option value="CAD ($)">CAD ($) — Canadian Dollar</option>
                  <option value="AUD ($)">AUD ($) — Australian Dollar</option>
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700 block">
                Floor Virtual DID Prefix
              </label>
              <div className="relative">
                <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={settings.didPrefix}
                  onChange={e =>
                    setSettings({ ...settings, didPrefix: e.target.value })
                  }
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                  placeholder="+1 (302)"
                />
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 flex justify-end">
            <button
              type="button"
              onClick={() => handleSave("Agency Profile")}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-xs shadow-xs transition flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Agency Profile</span>
            </button>
          </div>
        </div>
      )}

      {/* TAB 2: Publishing Brands (Owner only) */}
      {activeTab === "brands" && isOwner && (
        <div className="bg-white rounded-2xl border border-slate-200/90 p-6 shadow-2xs space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                <Tag className="w-4 h-4 text-indigo-600" />
                <span>Publishing Brands Management</span>
              </h3>
            </div>

            {isOwner && (
              <button
                type="button"
                onClick={() => setIsCreateBrandModalOpen(true)}
                className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs shadow-xs transition flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Brand</span>
              </button>
            )}
          </div>

          <div className="space-y-5">
            {editingBrands.map((brand, idx) => {
              const currentSubTab = activeBrandSubTab[brand.id] || "overview";

              return (
                <div
                  key={brand.id}
                  className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-2xs transition hover:border-slate-300"
                >
                  {/* Brand Card Header */}
                  <div className="p-4 bg-slate-50 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <span
                        className="w-4 h-4 rounded-full ring-2 ring-white shadow-xs shrink-0"
                        style={{ backgroundColor: brand.primaryColor }}
                      />
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-black text-slate-900">
                            Brand #{idx + 1}: {brand.name}
                          </span>
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-600 font-semibold">
                            {brand.defaultDomain}
                          </span>
                          {brand.legalEntityName && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 text-indigo-700">
                              {brand.legalEntityName}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 font-medium">
                          {brand.tagline || "Publishing & Ghostwriting Services"}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 self-start md:self-auto flex-wrap">
                      {/* Subtab Pills */}
                      <div className="p-0.5 rounded-xl bg-slate-200/80 flex items-center gap-0.5 text-[11px] font-bold">
                        <button
                          type="button"
                          onClick={() =>
                            setActiveBrandSubTab(prev => ({ ...prev, [brand.id]: "overview" }))
                          }
                          className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                            currentSubTab === "overview"
                              ? "bg-white text-indigo-600 shadow-2xs font-extrabold"
                              : "text-slate-600 hover:text-slate-900"
                          }`}
                        >
                          Overview
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setActiveBrandSubTab(prev => ({ ...prev, [brand.id]: "address" }))
                          }
                          className={`px-2.5 py-1 rounded-lg transition cursor-pointer flex items-center gap-1 ${
                            currentSubTab === "address"
                              ? "bg-white text-indigo-600 shadow-2xs font-extrabold"
                              : "text-slate-600 hover:text-slate-900"
                          }`}
                        >
                          <MapPin className="w-3 h-3" />
                          <span>Registered Office</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setActiveBrandSubTab(prev => ({ ...prev, [brand.id]: "docs" }))
                          }
                          className={`px-2.5 py-1 rounded-lg transition cursor-pointer flex items-center gap-1 ${
                            currentSubTab === "docs"
                              ? "bg-white text-indigo-600 shadow-2xs font-extrabold"
                              : "text-slate-600 hover:text-slate-900"
                          }`}
                        >
                          <FileText className="w-3 h-3" />
                          <span>Legal Docs &amp; NDA</span>
                          
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setActiveBrandSubTab(prev => ({ ...prev, [brand.id]: "chat_widget" }))
                          }
                          className={`px-2.5 py-1 rounded-lg transition cursor-pointer flex items-center gap-1 ${
                            currentSubTab === "chat_widget"
                              ? "bg-white text-indigo-600 shadow-2xs font-extrabold"
                              : "text-slate-600 hover:text-slate-900"
                          }`}
                        >
                          <MessageSquare className="w-3 h-3" />
                          <span>Widget &amp; Alert Sounds</span>
                          
                        </button>
                      </div>

                      <a
                        href={`${origin}/chat-demo?brandId=${encodeURIComponent(brand.id)}${currentUser?.tenantId && currentUser.tenantId !== "omni-tenant-01" ? `&tenant=${encodeURIComponent(currentUser.tenantId)}` : ""}`}
                        target="_blank"
                        rel="noreferrer"
                        className="px-2.5 py-1 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-bold transition flex items-center gap-1 cursor-pointer shrink-0"
                        title="Launch Live Chat Test Simulator"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span className="hidden sm:inline">Test Chat</span>
                      </a>

                      <button
                        type="button"
                        onClick={() => handleDeleteBrand(brand.id)}
                        className="p-1.5 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer shrink-0"
                        title="Delete Brand"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* SUBTAB 1: Brand & Domain Overview */}
                  {currentSubTab === "overview" && (
                    <div className="p-4 space-y-4">
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        <div className="space-y-1">
                          <label className="text-[11px] font-bold text-slate-600">Brand Name</label>
                          <input
                            type="text"
                            value={brand.name}
                            onChange={e => handleUpdateBrand(brand.id, "name", e.target.value)}
                            className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-900"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-[11px] font-bold text-slate-600">Domain / Website</label>
                          <input
                            type="text"
                            value={brand.defaultDomain}
                            onChange={e => handleUpdateBrand(brand.id, "defaultDomain", e.target.value)}
                            className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-mono font-medium text-slate-800"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-[11px] font-bold text-slate-600">Theme Color</label>
                          <div className="flex items-center gap-2">
                            <input
                              type="color"
                              value={brand.primaryColor}
                              onChange={e => handleUpdateBrand(brand.id, "primaryColor", e.target.value)}
                              className="w-8 h-8 rounded-lg border border-slate-200 cursor-pointer p-0.5 bg-white"
                            />
                            <input
                              type="text"
                              value={brand.primaryColor}
                              onChange={e => handleUpdateBrand(brand.id, "primaryColor", e.target.value)}
                              className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-mono uppercase text-slate-800 font-semibold"
                            />
                          </div>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label className="text-[11px] font-bold text-slate-600">Tagline / Publishing Scope</label>
                        <input
                          type="text"
                          value={brand.tagline}
                          onChange={e => handleUpdateBrand(brand.id, "tagline", e.target.value)}
                          className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs text-slate-700 font-medium"
                        />
                      </div>

                      {/* Brand Quick Status Grid */}
                      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                        <div>
                          <p className="text-[10px] text-slate-400 font-bold uppercase">Legal Entity</p>
                          <p className="font-extrabold text-slate-800 truncate">
                            {brand.legalEntityName || "Pending Setup"}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] text-slate-400 font-bold uppercase">Jurisdiction</p>
                          <p className="font-bold text-slate-700">
                            {brand.governingState || "Delaware"} Law
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] text-slate-400 font-bold uppercase">Mutual NDA Status</p>
                          <p className="font-bold text-emerald-600 flex items-center gap-1">
                            <Check className="w-3 h-3" />
                            <span>{brand.ndaTemplate?.isEnabled ? "Active & Guarded" : "Disabled"}</span>
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] text-slate-400 font-bold uppercase">Sales Contract Status</p>
                          <p className="font-bold text-indigo-600 flex items-center gap-1">
                            <Check className="w-3 h-3" />
                            <span>{brand.contractTemplate?.isEnabled ? "Active & Guarded" : "Disabled"}</span>
                          </p>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* SUBTAB 2: Registered Business Office & Physical Address */}
                  {currentSubTab === "address" && (
                    <div className="p-4 space-y-4">
                      <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200 text-amber-900 text-xs flex items-start gap-2.5">
                        <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                        <div>
                          <p className="font-bold">Registered Legal Entity &amp; Jurisdiction</p>
                          <p className="text-[11px] text-amber-800 leading-relaxed mt-0.5">
                            These credentials are automatically stamped onto client-facing agreements, invoices, and letterheads generated for this brand. Sales representatives cannot modify company credentials.
                          </p>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <label className="text-[11px] font-bold text-slate-700 flex items-center gap-1">
                            <Building2 className="w-3.5 h-3.5 text-indigo-600" />
                            <span>Legal Entity Name</span>
                          </label>
                          <input
                            type="text"
                            value={brand.legalEntityName || ""}
                            onChange={e => handleUpdateBrand(brand.id, "legalEntityName", e.target.value)}
                            placeholder="e.g. Beacon Publishing LLC"
                            className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-[11px] font-bold text-slate-700 flex items-center gap-1">
                            <Scale className="w-3.5 h-3.5 text-indigo-600" />
                            <span>Governing Jurisdiction / State</span>
                          </label>
                          <input
                            type="text"
                            value={brand.governingState || "Delaware"}
                            onChange={e => handleUpdateBrand(brand.id, "governingState", e.target.value)}
                            placeholder="e.g. Delaware"
                            className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                          />
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label className="text-[11px] font-bold text-slate-700 flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-indigo-600" />
                          <span>Registered Street Address</span>
                        </label>
                        <input
                          type="text"
                          value={brand.registeredAddress || ""}
                          onChange={e => handleUpdateBrand(brand.id, "registeredAddress", e.target.value)}
                          placeholder="e.g. 1209 Orange St, Suite 400"
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                        />
                      </div>

                      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                        <div className="space-y-1">
                          <label className="text-[11px] font-bold text-slate-700">City</label>
                          <input
                            type="text"
                            value={brand.registeredCity || ""}
                            onChange={e => handleUpdateBrand(brand.id, "registeredCity", e.target.value)}
                            placeholder="Wilmington"
                            className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-900"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-[11px] font-bold text-slate-700">State / Province</label>
                          <input
                            type="text"
                            value={brand.registeredState || ""}
                            onChange={e => handleUpdateBrand(brand.id, "registeredState", e.target.value)}
                            placeholder="Delaware"
                            className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-900"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-[11px] font-bold text-slate-700">Postal / Zip Code</label>
                          <input
                            type="text"
                            value={brand.registeredZip || ""}
                            onChange={e => handleUpdateBrand(brand.id, "registeredZip", e.target.value)}
                            placeholder="19801"
                            className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-900 font-mono"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-[11px] font-bold text-slate-700">Country</label>
                          <input
                            type="text"
                            list="brand-country-suggestions"
                            value={brand.registeredCountry || "United States"}
                            onChange={e => handleUpdateBrand(brand.id, "registeredCountry", e.target.value)}
                            placeholder="United States / Canada / United Kingdom"
                            className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-900"
                          />
                          <datalist id="brand-country-suggestions">
                            <option value="United States" />
                            <option value="Canada" />
                            <option value="United Kingdom" />
                          </datalist>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        <div className="space-y-1">
                          <label className="text-[11px] font-bold text-slate-700 flex items-center gap-1">
                            <Phone className="w-3.5 h-3.5 text-indigo-600" />
                            <span>Official Brand Phone DID</span>
                          </label>
                          <input
                            type="text"
                            value={brand.officialPhoneDid || ""}
                            onChange={e => handleUpdateBrand(brand.id, "officialPhoneDid", e.target.value)}
                            placeholder="+1 (302) 467-2890"
                            className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-900 font-mono"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-[11px] font-bold text-slate-700 flex items-center gap-1">
                            <Mail className="w-3.5 h-3.5 text-indigo-600" />
                            <span>Official Support Email</span>
                          </label>
                          <input
                            type="email"
                            value={brand.officialSupportEmail || ""}
                            onChange={e => handleUpdateBrand(brand.id, "officialSupportEmail", e.target.value)}
                            placeholder="support@branddomain.com"
                            className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-900"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-[11px] font-bold text-slate-700 flex items-center gap-1">
                            <FileText className="w-3.5 h-3.5 text-indigo-600" />
                            <span>Legal &amp; Contracts Email</span>
                          </label>
                          <input
                            type="email"
                            value={brand.officialContractsEmail || ""}
                            onChange={e => handleUpdateBrand(brand.id, "officialContractsEmail", e.target.value)}
                            placeholder="contracts@branddomain.com"
                            className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-900"
                          />
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label className="text-[11px] font-bold text-slate-700">
                          Default Signatory Corporate Title (Printed on Contracts)
                        </label>
                        <input
                          type="text"
                          value={brand.defaultSignerTitle || "Senior Managing Editor & Operations VP"}
                          onChange={e => handleUpdateBrand(brand.id, "defaultSignerTitle", e.target.value)}
                          placeholder="e.g. Senior Managing Editor & Operations VP"
                          className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-900"
                        />
                      </div>
                    </div>
                  )}

                  {/* SUBTAB 3: Legal Documents & Zero-Error Contract Automation */}
                  {currentSubTab === "docs" && (
                    <div className="p-4 space-y-5">
                      {/* Anti-Mistake Automation Guardrail Banner */}
                      <div className="p-4 rounded-2xl bg-indigo-900 text-white shadow-sm space-y-3">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2">
                            <ShieldCheck className="w-5 h-5 text-indigo-300" />
                            <h4 className="text-xs font-black tracking-tight uppercase text-indigo-100">
                              Zero-Error Sales Automation &amp; Closer Guardrails
                            </h4>
                          </div>
                          <span className="text-[10px] font-extrabold px-2.5 py-0.5 rounded-full bg-emerald-400 text-slate-900 shadow-xs">
                            Active Protection
                          </span>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5 text-[11px]">
                          <div className="p-2.5 rounded-xl bg-indigo-950/60 border border-indigo-700/50 space-y-1">
                            <p className="font-extrabold text-amber-300 flex items-center gap-1">
                              <Lock className="w-3 h-3" />
                              <span>1. Pseudonym Lock</span>
                            </p>
                            <p className="text-indigo-200 text-[10px] leading-tight">
                              Signatures are auto-bound to the closer&apos;s verified persona for <strong>{brand.name}</strong>. Reps cannot sign using the wrong pseudonym.
                            </p>
                          </div>

                          <div className="p-2.5 rounded-xl bg-indigo-950/60 border border-indigo-700/50 space-y-1">
                            <p className="font-extrabold text-emerald-300 flex items-center gap-1">
                              <Building2 className="w-3 h-3" />
                              <span>2. Entity Lock</span>
                            </p>
                            <p className="text-indigo-200 text-[10px] leading-tight">
                              Enforces <strong>{brand.legalEntityName || brand.name}</strong>. Reps cannot type typos or cross-contaminate brands.
                            </p>
                          </div>

                          <div className="p-2.5 rounded-xl bg-indigo-950/60 border border-indigo-700/50 space-y-1">
                            <p className="font-extrabold text-cyan-300 flex items-center gap-1">
                              <Clock className="w-3 h-3" />
                              <span>3. Dynamic Date Lock</span>
                            </p>
                            <p className="text-indigo-200 text-[10px] leading-tight">
                              Execution dates are auto-stamped using live US Eastern calendar time. Reps cannot backdate or misdate legal papers.
                            </p>
                          </div>

                          <div className="p-2.5 rounded-xl bg-indigo-950/60 border border-indigo-700/50 space-y-1">
                            <p className="font-extrabold text-pink-300 flex items-center gap-1">
                              <Sparkles className="w-3 h-3" />
                              <span>4. Client &amp; Scope Lock</span>
                            </p>
                            <p className="text-indigo-200 text-[10px] leading-tight">
                              Client legal name, book title, word count, deposit &amp; quotes pull directly from CRM lead records. Zero manual re-typing.
                            </p>
                          </div>
                        </div>

                        {/* Guardrail Policy Toggles */}
                        <div className="pt-2 border-t border-indigo-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                          <label className="flex items-center gap-2 cursor-pointer font-bold text-indigo-100">
                            <input
                              type="checkbox"
                              checked={brand.strictAutomatedMode !== false}
                              onChange={e =>
                                handleUpdateBrand(brand.id, "strictAutomatedMode", e.target.checked)
                              }
                              className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 accent-indigo-500"
                            />
                            <span>Strict Automated Mode (Disable manual contract field overrides by sales reps)</span>
                          </label>

                          <label className="flex items-center gap-2 cursor-pointer font-bold text-indigo-100">
                            <input
                              type="checkbox"
                              checked={brand.requireCryptographicAuditSeal !== false}
                              onChange={e =>
                                handleUpdateBrand(
                                  brand.id,
                                  "requireCryptographicAuditSeal",
                                  e.target.checked
                                )
                              }
                              className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 accent-indigo-500"
                            />
                            <span>Cryptographic Audit Seal (Embed SHA-256 OP-SEC validation badge)</span>
                          </label>
                        </div>
                      </div>

                      {/* Document Template 1: Mutual Non-Disclosure Agreement (NDA) */}
                      {brand.ndaTemplate && (
                        <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-3.5">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-200">
                            <div className="flex items-center gap-2.5">
                              <div className="w-8 h-8 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center font-bold">
                                <FileText className="w-4 h-4" />
                              </div>
                              <div>
                                <div className="flex items-center gap-2">
                                  <h5 className="text-xs font-black text-slate-900">
                                    {brand.ndaTemplate.title}
                                  </h5>
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                                    {brand.ndaTemplate.version}
                                  </span>
                                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                                    {brand.ndaTemplate.fileFormat}
                                  </span>
                                </div>
                                <p className="text-[10px] text-slate-500">
                                  Sent to author leads prior to manuscript submission or proprietary pitch calls.
                                </p>
                              </div>
                            </div>

                            <label className="flex items-center gap-1.5 cursor-pointer text-xs font-bold text-slate-700 self-start sm:self-auto">
                              <input
                                type="checkbox"
                                checked={brand.ndaTemplate.isEnabled}
                                onChange={e =>
                                  handleUpdateBrandDoc(brand.id, "nda", {
                                    isEnabled: e.target.checked,
                                  })
                                }
                                className="w-4 h-4 rounded text-indigo-600 accent-indigo-600"
                              />
                              <span>Enable NDA Automation</span>
                            </label>
                          </div>

                          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                            <div className="space-y-1">
                              <label className="text-[10px] font-bold text-slate-500 uppercase">
                                Template File
                              </label>
                              <p className="font-mono font-bold text-slate-800 text-[11px] truncate">
                                {brand.ndaTemplate.fileName}
                              </p>
                              <span className="text-[10px] text-slate-400">
                                Size: {brand.ndaTemplate.fileSize}
                              </span>
                            </div>

                            <div className="space-y-1">
                              <label className="text-[10px] font-bold text-slate-500 uppercase">
                                Standard SLA Turnaround
                              </label>
                              <select
                                value={brand.ndaTemplate.standardTurnaroundDays}
                                onChange={e =>
                                  handleUpdateBrandDoc(brand.id, "nda", {
                                    standardTurnaroundDays: Number(e.target.value),
                                  })
                                }
                                className="w-full px-2 py-1 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800"
                              >
                                <option value={1}>1 Business Day (Rush)</option>
                                <option value={2}>2 Business Days</option>
                                <option value={3}>3 Business Days</option>
                              </select>
                            </div>

                            <div className="space-y-1">
                              <label className="text-[10px] font-bold text-slate-500 uppercase">
                                Arbitration Venue
                              </label>
                              <input
                                type="text"
                                value={brand.ndaTemplate.arbitrationCity || "Wilmington, DE"}
                                onChange={e =>
                                  handleUpdateBrandDoc(brand.id, "nda", {
                                    arbitrationCity: e.target.value,
                                  })
                                }
                                className="w-full px-2 py-1 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800"
                              />
                            </div>

                            <div className="space-y-1">
                              <label className="text-[10px] font-bold text-slate-500 uppercase">
                                Last Updated
                              </label>
                              <p className="text-xs font-semibold text-slate-700">
                                {brand.ndaTemplate.lastUpdated}
                              </p>
                              <span className="text-[10px] text-emerald-600 font-bold">
                                SHA-256 Verified
                              </span>
                            </div>
                          </div>

                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between">
                              <label className="text-[11px] font-bold text-slate-700">
                                Mandatory Non-Disclosure Clauses &amp; Confidentiality Guarantee
                              </label>
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedDocTerms(prev => ({
                                    ...prev,
                                    [`${brand.id}-nda`]: !prev[`${brand.id}-nda`],
                                  }))
                                }
                                className="text-[10px] font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-0.5 cursor-pointer"
                              >
                                {expandedDocTerms[`${brand.id}-nda`] ? (
                                  <>
                                    <span>Collapse Clause</span>
                                    <ChevronUp className="w-3 h-3" />
                                  </>
                                ) : (
                                  <>
                                    <span>Expand Full Clause</span>
                                    <ChevronDown className="w-3 h-3" />
                                  </>
                                )}
                              </button>
                            </div>
                            <textarea
                              rows={expandedDocTerms[`${brand.id}-nda`] ? 5 : 2}
                              value={brand.ndaTemplate.customTerms}
                              onChange={e =>
                                handleUpdateBrandDoc(brand.id, "nda", {
                                  customTerms: e.target.value,
                                })
                              }
                              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-800 font-serif leading-relaxed focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                            />
                          </div>

                          {/* Action Buttons for NDA */}
                          <div className="pt-2 flex items-center justify-between gap-3 flex-wrap">
                            <button
                              type="button"
                              onClick={() => handleUploadBrandDoc(brand.id, "nda")}
                              className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs transition flex items-center gap-1.5 cursor-pointer"
                            >
                              <UploadCloud className="w-3.5 h-3.5 text-slate-500" />
                              <span>Upload / Replace NDA PDF Template</span>
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                setPreviewDocModal({
                                  brand,
                                  docTemplate: brand.ndaTemplate!,
                                })
                              }
                              className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-xs shadow-xs transition flex items-center gap-1.5 cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Preview Live Automated NDA</span>
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Document Template 2: Master Ghostwriting & Sales Contract */}
                      {brand.contractTemplate && (
                        <div className="p-4 rounded-2xl border border-indigo-200 bg-indigo-50/30 space-y-3.5">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-indigo-100">
                            <div className="flex items-center gap-2.5">
                              <div className="w-8 h-8 rounded-xl bg-indigo-600 text-white flex items-center justify-center font-bold shadow-xs">
                                <Scale className="w-4 h-4" />
                              </div>
                              <div>
                                <div className="flex items-center gap-2">
                                  <h5 className="text-xs font-black text-slate-900">
                                    {brand.contractTemplate.title}
                                  </h5>
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
                                    {brand.contractTemplate.version}
                                  </span>
                                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-white text-slate-600 border border-slate-200">
                                    {brand.contractTemplate.fileFormat}
                                  </span>
                                </div>
                                <p className="text-[10px] text-slate-500">
                                  Legally binding publishing &amp; ghostwriting sales agreement with 100% author copyright transfer.
                                </p>
                              </div>
                            </div>

                            <label className="flex items-center gap-1.5 cursor-pointer text-xs font-bold text-slate-700 self-start sm:self-auto">
                              <input
                                type="checkbox"
                                checked={brand.contractTemplate.isEnabled}
                                onChange={e =>
                                  handleUpdateBrandDoc(brand.id, "contract", {
                                    isEnabled: e.target.checked,
                                  })
                                }
                                className="w-4 h-4 rounded text-indigo-600 accent-indigo-600"
                              />
                              <span>Enable Contract Automation</span>
                            </label>
                          </div>

                          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                            <div className="space-y-1">
                              <label className="text-[10px] font-bold text-slate-500 uppercase">
                                Legal Master File
                              </label>
                              <p className="font-mono font-bold text-slate-800 text-[11px] truncate">
                                {brand.contractTemplate.fileName}
                              </p>
                              <span className="text-[10px] text-slate-400">
                                Size: {brand.contractTemplate.fileSize}
                              </span>
                            </div>

                            <div className="space-y-1">
                              <label className="text-[10px] font-bold text-slate-500 uppercase">
                                Production Delivery SLA
                              </label>
                              <select
                                value={brand.contractTemplate.standardTurnaroundDays}
                                onChange={e =>
                                  handleUpdateBrandDoc(brand.id, "contract", {
                                    standardTurnaroundDays: Number(e.target.value),
                                  })
                                }
                                className="w-full px-2 py-1 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800"
                              >
                                <option value={3}>3 Business Days SLA</option>
                                <option value={5}>5 Business Days SLA</option>
                                <option value={7}>7 Business Days SLA</option>
                                <option value={14}>14 Business Days SLA</option>
                              </select>
                            </div>

                            <div className="space-y-1">
                              <label className="text-[10px] font-bold text-slate-500 uppercase">
                                Legal Venue / Court
                              </label>
                              <input
                                type="text"
                                value={brand.contractTemplate.arbitrationCity || "Wilmington, DE"}
                                onChange={e =>
                                  handleUpdateBrandDoc(brand.id, "contract", {
                                    arbitrationCity: e.target.value,
                                  })
                                }
                                className="w-full px-2 py-1 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800"
                              />
                            </div>

                            <div className="space-y-1">
                              <label className="text-[10px] font-bold text-slate-500 uppercase">
                                Revision Status
                              </label>
                              <p className="text-xs font-semibold text-slate-700">
                                {brand.contractTemplate.lastUpdated}
                              </p>
                              <span className="text-[10px] text-emerald-600 font-bold">
                                Active Template
                              </span>
                            </div>
                          </div>

                          {/* Standard Milestone Schedule */}
                          <div className="space-y-1">
                            <label className="text-[11px] font-bold text-slate-700">
                              Payment Milestones &amp; Escrow Schedule
                            </label>
                            <input
                              type="text"
                              value={brand.contractTemplate.paymentMilestones || ""}
                              onChange={e =>
                                handleUpdateBrandDoc(brand.id, "contract", {
                                  paymentMilestones: e.target.value,
                                })
                              }
                              placeholder="50% commitment deposit, 25% mid-draft review, 25% final sign-off & Amazon KDP distribution setup"
                              className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800"
                            />
                          </div>

                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between">
                              <label className="text-[11px] font-bold text-slate-700">
                                Core Contractual Scope &amp; 100% IP Ownership Guarantee
                              </label>
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedDocTerms(prev => ({
                                    ...prev,
                                    [`${brand.id}-contract`]: !prev[`${brand.id}-contract`],
                                  }))
                                }
                                className="text-[10px] font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-0.5 cursor-pointer"
                              >
                                {expandedDocTerms[`${brand.id}-contract`] ? (
                                  <>
                                    <span>Collapse Terms</span>
                                    <ChevronUp className="w-3 h-3" />
                                  </>
                                ) : (
                                  <>
                                    <span>Expand Full Terms</span>
                                    <ChevronDown className="w-3 h-3" />
                                  </>
                                )}
                              </button>
                            </div>
                            <textarea
                              rows={expandedDocTerms[`${brand.id}-contract`] ? 5 : 2}
                              value={brand.contractTemplate.customTerms}
                              onChange={e =>
                                handleUpdateBrandDoc(brand.id, "contract", {
                                  customTerms: e.target.value,
                                })
                              }
                              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-800 font-serif leading-relaxed focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                            />
                          </div>

                          {/* Action Buttons for Contract */}
                          <div className="pt-2 flex items-center justify-between gap-3 flex-wrap">
                            <button
                              type="button"
                              onClick={() => handleUploadBrandDoc(brand.id, "contract")}
                              className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs transition flex items-center gap-1.5 cursor-pointer"
                            >
                              <UploadCloud className="w-3.5 h-3.5 text-slate-500" />
                              <span>Upload / Replace Sales Contract Template</span>
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                setPreviewDocModal({
                                  brand,
                                  docTemplate: brand.contractTemplate!,
                                })
                              }
                              className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-xs shadow-xs transition flex items-center gap-1.5 cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Preview Live Automated Sales Contract</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* SUBTAB 4: Live Chat Widget, Test Sandbox & Embed Snippets */}
                  {currentSubTab === "chat_widget" && (
                    <div className="p-4 space-y-5">
                      {/* 0. Per-Brand Notification Voices & Sound Alerts */}
                      <div className="p-4 rounded-2xl border border-indigo-200/80 bg-indigo-50/40 space-y-4">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div>
                            <h5 className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                              <Volume2 className="w-4 h-4 text-indigo-600" />
                              <span>Notification Voices &amp; Sound Alerts for {brand.name}</span>
                            </h5>
                            <p className="text-[11px] text-slate-600 mt-0.5">
                              Assign a distinct sound or spoken voice for incoming visitors and a separate sound for incoming messages on this brand.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleSave(`${brand.name} Voice & Sound Alerts`)}
                            className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-[11px] shadow-2xs transition flex items-center gap-1.5 cursor-pointer shrink-0 self-start sm:self-auto"
                          >
                            <Save className="w-3 h-3" />
                            <span>Save Brand Sounds</span>
                          </button>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          {/* Visitor Arrival / Return Sound */}
                          <div className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-2 shadow-2xs">
                            <label className="block text-[11px] font-bold text-slate-700">
                              Visitor Arrival / Back-Online Sound
                            </label>
                            <div className="flex items-center gap-2">
                              <select
                                value={brand.visitorAlertSound || "doorbell"}
                                onChange={(e) => {
                                  const nextVal = e.target.value;
                                  handleUpdateBrand(brand.id, "visitorAlertSound", nextVal);
                                  playAlertPresetPreview(nextVal, "visitor", brand.name);
                                }}
                                className="flex-1 text-xs rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                              >
                                {VISITOR_SOUND_PRESETS.map((preset) => (
                                  <option key={preset.id} value={preset.id}>
                                    {preset.label}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                onClick={() =>
                                  playAlertPresetPreview(
                                    brand.visitorAlertSound || "doorbell",
                                    "visitor",
                                    brand.name
                                  )
                                }
                                title="Test visitor sound"
                                className="px-2.5 py-2 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 font-bold text-xs flex items-center gap-1 cursor-pointer shrink-0 transition"
                              >
                                <Play className="w-3 h-3 fill-current" />
                                <span>Test</span>
                              </button>
                            </div>
                            <p className="text-[10px] text-slate-500">
                              {VISITOR_SOUND_PRESETS.find((p) => p.id === (brand.visitorAlertSound || "doorbell"))?.description}
                            </p>
                          </div>

                          {/* Incoming Message Sound */}
                          <div className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-2 shadow-2xs">
                            <label className="block text-[11px] font-bold text-slate-700">
                              Incoming Message Voice / Chime
                            </label>
                            <div className="flex items-center gap-2">
                              <select
                                value={brand.messageAlertSound || "chime_pulse"}
                                onChange={(e) => {
                                  const nextVal = e.target.value;
                                  handleUpdateBrand(brand.id, "messageAlertSound", nextVal);
                                  playAlertPresetPreview(nextVal, "message", brand.name);
                                }}
                                className="flex-1 text-xs rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                              >
                                {MESSAGE_SOUND_PRESETS.map((preset) => (
                                  <option key={preset.id} value={preset.id}>
                                    {preset.label}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                onClick={() =>
                                  playAlertPresetPreview(
                                    brand.messageAlertSound || "chime_pulse",
                                    "message",
                                    brand.name
                                  )
                                }
                                title="Test incoming message sound"
                                className="px-2.5 py-2 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-bold text-xs flex items-center gap-1 cursor-pointer shrink-0 transition"
                              >
                                <Play className="w-3 h-3 fill-current" />
                                <span>Test</span>
                              </button>
                            </div>
                            <p className="text-[10px] text-slate-500">
                              {MESSAGE_SOUND_PRESETS.find((p) => p.id === (brand.messageAlertSound || "chime_pulse"))?.description}
                            </p>
                          </div>
                        </div>
                      </div>

                      {/* 1. Live Sandbox Direct Link & Testing Banner */}
                      <div className="p-4 rounded-2xl bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white shadow-sm space-y-3 border border-indigo-800/40">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5">
                            <div
                              className="w-9 h-9 rounded-xl flex items-center justify-center font-bold text-white shadow-xs shrink-0"
                              style={{ backgroundColor: brand.primaryColor }}
                            >
                              <MessageSquare className="w-4 h-4" />
                            </div>
                            <div>
                              <h4 className="text-xs font-black tracking-tight text-white flex items-center gap-2">
                                <span>Live Visitor Chat Sandbox: {brand.name}</span>
                                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                                  Connected to Radar Floor
                                </span>
                              </h4>
                              <p className="text-[11px] text-slate-300">
                                Auto-generated test link loads {brand.name}&apos;s real theme color, legal entity ({brand.legalEntityName || brand.name}), and visitor tracking.
                              </p>
                            </div>
                          </div>

                          <a
                            href={`${origin}/chat-demo?brandId=${encodeURIComponent(brand.id)}${currentUser?.tenantId && currentUser.tenantId !== "omni-tenant-01" ? `&tenant=${encodeURIComponent(currentUser.tenantId)}` : ""}`}
                            target="_blank"
                            rel="noreferrer"
                            className="px-4 py-2 rounded-xl text-white font-extrabold text-xs shadow-md transition flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                            style={{ backgroundColor: brand.primaryColor }}
                          >
                            <span>Test Live Chat (New Tab)</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        </div>

                        <div className="p-2.5 rounded-xl bg-slate-950/70 border border-slate-800 flex items-center justify-between gap-2">
                          <span className="text-xs font-mono text-indigo-200 truncate select-all">
                            {origin}/chat-demo?brandId={encodeURIComponent(brand.id)}{currentUser?.tenantId && currentUser.tenantId !== "omni-tenant-01" ? `&tenant=${encodeURIComponent(currentUser.tenantId)}` : ""}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              handleCopyBrandSnippet(brand.id, "link", `${origin}/chat-demo?brandId=${encodeURIComponent(brand.id)}${currentUser?.tenantId && currentUser.tenantId !== "omni-tenant-01" ? `&tenant=${encodeURIComponent(currentUser.tenantId)}` : ""}`)
                            }
                            className="px-3 py-1 rounded-lg bg-indigo-600/30 hover:bg-indigo-600/50 text-indigo-300 border border-indigo-500/30 text-xs font-bold transition flex items-center gap-1 cursor-pointer shrink-0"
                          >
                            {copiedBrandSnippet?.id === brand.id && copiedBrandSnippet.type === "link" ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-400" />
                                <span className="text-emerald-300">Copied!</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                <span>Copy Test URL</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>

                      {/* 2. Integration Embed Code Cards (Script & Iframe) */}
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                        {/* Option A: Floating Bubble Embed Script */}
                        <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50 space-y-3 flex flex-col justify-between">
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between">
                              <h5 className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                                <Code className="w-3.5 h-3.5 text-indigo-600" />
                                <span>1. Floating Chat Bubble (&lt;script&gt;)</span>
                              </h5>
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                                Recommended for Websites
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-500 leading-relaxed">
                              Paste this snippet right before the closing <code className="font-mono bg-slate-200 px-1 py-0.5 rounded text-[10px]">&lt;/body&gt;</code> tag on WordPress, Webflow, Shopify, or custom HTML.
                            </p>

                            <pre className="p-3 rounded-xl bg-slate-900 text-slate-200 font-mono text-[11px] overflow-x-auto leading-relaxed border border-slate-800 select-all">
{`<!-- PublishFlow Live Chat Widget for ${brand.name} -->
<script 
  src="${origin}/embed/chat-widget.js" 
  data-brand-id="${brand.id}" 
  ${currentUser?.tenantId && currentUser.tenantId !== "omni-tenant-01" ? `data-tenant="${currentUser.tenantId}" \n  ` : ""}data-color="${brand.primaryColor}" 
  defer>
</script>`}
                            </pre>
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              handleCopyBrandSnippet(
                                brand.id,
                                "script",
                                `<!-- PublishFlow Live Chat Widget for ${brand.name} -->\n<script \n  src="${origin}/embed/chat-widget.js" \n  data-brand-id="${brand.id}" \n  ${currentUser?.tenantId && currentUser.tenantId !== "omni-tenant-01" ? `data-tenant="${currentUser.tenantId}" \n  ` : ""}data-color="${brand.primaryColor}" \n  defer>\n</script>`
                              )
                            }
                            className="w-full py-2 px-3 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 font-bold text-xs transition flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs"
                          >
                            {copiedBrandSnippet?.id === brand.id && copiedBrandSnippet.type === "script" ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                                <span className="text-emerald-700">Script Code Copied to Clipboard!</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>Copy HTML &lt;script&gt; Tag</span>
                              </>
                            )}
                          </button>
                        </div>

                        {/* Option B: Dedicated Inline Frame (&lt;iframe&gt;) */}
                        <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50 space-y-3 flex flex-col justify-between">
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between">
                              <h5 className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                                <Globe className="w-3.5 h-3.5 text-indigo-600" />
                                <span>2. Dedicated Inline Frame (&lt;iframe&gt;)</span>
                              </h5>
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800">
                                For Portals &amp; Pages
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-500 leading-relaxed">
                              Embed directly inside a webpage, contact section, or customer portal without a floating bubble. Cleanly fills the frame.
                            </p>

                            <pre className="p-3 rounded-xl bg-slate-900 text-slate-200 font-mono text-[11px] overflow-x-auto leading-relaxed border border-slate-800 select-all">
{`<!-- PublishFlow Embedded Live Chat for ${brand.name} -->
<iframe 
  src="${origin}/chat-demo?brandId=${encodeURIComponent(brand.id)}&embedded=true${currentUser?.tenantId && currentUser.tenantId !== "omni-tenant-01" ? `&tenant=${encodeURIComponent(currentUser.tenantId)}` : ""}" 
  width="100%" 
  height="640" 
  style="border: none; border-radius: 16px; box-shadow: 0 10px 25px rgba(0,0,0,0.15);" 
  allow="microphone; autoplay; clipboard-write">
</iframe>`}
                            </pre>
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              handleCopyBrandSnippet(
                                brand.id,
                                "iframe",
                                `<!-- PublishFlow Embedded Live Chat for ${brand.name} -->\n<iframe \n  src="${origin}/chat-demo?brandId=${encodeURIComponent(brand.id)}&embedded=true${currentUser?.tenantId && currentUser.tenantId !== "omni-tenant-01" ? `&tenant=${encodeURIComponent(currentUser.tenantId)}` : ""}" \n  width="100%" \n  height="640" \n  style="border: none; border-radius: 16px; box-shadow: 0 10px 25px rgba(0,0,0,0.15);" \n  allow="microphone; autoplay; clipboard-write">\n</iframe>`
                              )
                            }
                            className="w-full py-2 px-3 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 font-bold text-xs transition flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs"
                          >
                            {copiedBrandSnippet?.id === brand.id && copiedBrandSnippet.type === "iframe" ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                                <span className="text-emerald-700">iframe Code Copied to Clipboard!</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>Copy HTML &lt;iframe&gt; Tag</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>

                      {/* 3. Visual Preview Badge */}
                      <div className="p-4 rounded-2xl border border-slate-200 bg-white space-y-3">
                        <div className="flex items-center justify-between">
                          <h5 className="text-xs font-bold text-slate-700">Live Appearance Preview for Authors</h5>
                          <span className="text-[10px] text-slate-400">Renders automatically according to brand configuration</span>
                        </div>
                        <div className="p-3 rounded-xl bg-slate-900 text-white flex items-center justify-between gap-3 max-w-md">
                          <div className="flex items-center gap-2.5">
                            <div
                              className="w-8 h-8 rounded-full flex items-center justify-center text-white font-black text-xs shadow-xs"
                              style={{ backgroundColor: brand.primaryColor }}
                            >
                              SP
                            </div>
                            <div>
                              <p className="text-xs font-bold leading-tight">Senior Publishing Specialist</p>
                              <p className="text-[10px] text-slate-300 flex items-center gap-1 mt-0.5">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                                <span>{brand.name} Official Editorial Desk</span>
                              </p>
                            </div>
                          </div>
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-white/10 text-slate-300">
                            Online
                          </span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="pt-3 border-t border-slate-100 flex justify-end">
            <button
              type="button"
              onClick={() => handleSave("Brands & Legal Documents")}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-xs shadow-xs transition flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Brands &amp; Document Settings</span>
            </button>
          </div>
        </div>
      )}

      {/* TAB: Genres & Lead Intake Form Options */}
      {activeTab === "taxonomies" && (
        <LeadIntakeTaxonomiesTab isOwner={isOwner} />
      )}

      {/* TAB 3: Follow-ups & SLA (Owner only) */}
      {activeTab === "pipeline" && isOwner && (
        <div className="bg-white rounded-2xl border border-slate-200/90 p-6 shadow-2xs space-y-6">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <Clock className="w-4 h-4 text-indigo-600" />
              <span>Follow-ups &amp; Negotiation Rules</span>
            </h3>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
              <label className="text-xs font-bold text-slate-800 block">
                Standard Next Touchpoint Cadence
              </label>
              <select
                value={settings.defaultFollowupCadenceHours}
                onChange={e =>
                  setSettings({
                    ...settings,
                    defaultFollowupCadenceHours: Number(e.target.value),
                  })
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-900"
              >
                <option value={12}>12 Hours (Aggressive Same-Day Close)</option>
                <option value={24}>24 Hours (Next Morning Standard)</option>
                <option value={48}>48 Hours (2 Business Days)</option>
                <option value={72}>72 Hours (Weekend Buffer)</option>
              </select>
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
              <label className="text-xs font-bold text-slate-800 block">
                Cold Pool Transfer Recommendation Threshold
              </label>
              <select
                value={settings.coldPoolThresholdDays}
                onChange={e =>
                  setSettings({
                    ...settings,
                    coldPoolThresholdDays: Number(e.target.value),
                  })
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-900"
              >
                <option value={3}>3 Days Inactivity</option>
                <option value={5}>5 Days Inactivity (Recommended)</option>
                <option value={7}>7 Days Inactivity (1 Full Week)</option>
                <option value={14}>14 Days Inactivity</option>
              </select>
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
              <label className="text-xs font-bold text-slate-800 block">
                Default Upfront Deposit Requirement (%)
              </label>
              <div className="flex items-center gap-3">
                <input
                  type="number"
                  min={10}
                  max={100}
                  step={5}
                  value={settings.defaultDepositPercent}
                  onChange={e =>
                    setSettings({
                      ...settings,
                      defaultDepositPercent: Number(e.target.value),
                    })
                  }
                  className="w-32 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-900"
                />
                <span className="text-xs font-bold text-slate-600">% of total package</span>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
              <label className="text-xs font-bold text-slate-800 block">
                Audit Trail Log Policy
              </label>
              <div className="flex items-center justify-between pt-1">
                <span className="text-xs text-slate-600">
                  Require timestamp &amp; closer attribution on every outcome log
                </span>
                <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800">
                  Always Active
                </span>
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 flex justify-end">
            <button
              type="button"
              onClick={() => handleSave("Pipeline & SLA")}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-xs shadow-xs transition flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Pipeline Settings</span>
            </button>
          </div>
        </div>
      )}

      {/* TAB 4: Data Masking & Privacy (Owner only) */}
      {activeTab === "privacy" && isOwner && (
        <div className="bg-white rounded-2xl border border-slate-200/90 p-6 shadow-2xs space-y-6">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <Shield className="w-4 h-4 text-indigo-600" />
              <span>Client Contact Privacy &amp; Masking Policies</span>
            </h3>
          </div>

          {/* Current Policy Banner */}
          <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="space-y-1 text-xs">
              <p className="font-extrabold text-amber-900">
                Current Floor Policy: Unmasked Full Contact Visibility
              </p>
              <p className="text-amber-800 leading-relaxed font-medium">
                Per active operational instructions, author contact information (phone number with 1-click calling and email) is currently <strong>100% unmasked</strong> across all views (Live Chats, Follow-ups, and Cold Lead Pool) so sellers can directly reach out via phone and email without obstruction.
              </p>
            </div>
          </div>

          <div className="space-y-4">
            <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/60 flex items-center justify-between gap-4">
              <div>
                <p className="text-xs font-bold text-slate-900">
                  Global Contact Masking Toggle
                </p>
              </div>

              <ToggleSwitch
                checked={settings.dataMaskingEnabled}
                onChange={checked => setSettings({ ...settings, dataMaskingEnabled: checked })}
              />
            </div>

            <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/60 flex items-center justify-between gap-4">
              <div>
                <p className="text-xs font-bold text-slate-900">
                  Representative Identity Masking
                </p>
              </div>

              <span className="text-[10px] font-black px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 flex items-center gap-1">
                <Lock className="w-3 h-3 text-emerald-600" />
                <span>Enforced</span>
              </span>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 flex justify-end">
            <button
              type="button"
              onClick={() => handleSave("Privacy & Masking")}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-xs shadow-xs transition flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Privacy Settings</span>
            </button>
          </div>
        </div>
      )}

      {/* TAB 5: Alerts & Audio */}
      {activeTab === "notifications" && (
        <div className="bg-white rounded-2xl border border-slate-200/90 p-6 shadow-2xs space-y-6">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <Bell className="w-4 h-4 text-indigo-600" />
              <span>Audio Chimes &amp; Floor Notifications</span>
            </h3>
          </div>

          <div className="space-y-3.5">
            <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/60 flex items-center justify-between gap-4">
              <div>
                <p className="text-xs font-bold text-slate-900">
                  Inbound Web Chat Ping
                </p>
              </div>

              <ToggleSwitch
                checked={settings.chatSoundAlert}
                onChange={checked => setSettings({ ...settings, chatSoundAlert: checked })}
              />
            </div>

            <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/60 flex items-center justify-between gap-4">
              <div>
                <p className="text-xs font-bold text-slate-900">
                  Overdue Follow-up Reminder Chime
                </p>
              </div>

              <ToggleSwitch
                checked={settings.overdueSoundAlert}
                onChange={checked => setSettings({ ...settings, overdueSoundAlert: checked })}
              />
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 flex justify-end">
            <button
              type="button"
              onClick={() => handleSave("Alerts & Audio")}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-xs shadow-xs transition flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Audio Settings</span>
            </button>
          </div>
        </div>
      )}

      {/* TAB 6: BYO Data, Storage, Backups & System (Owner only) */}
      {activeTab === "data" && isOwner && (
        <div className="space-y-6">
          <DataStorageSettingsTab />

          <div className="bg-white rounded-2xl border border-slate-200/90 p-6 shadow-2xs space-y-6">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                <Database className="w-4 h-4 text-indigo-600" />
                <span>Database Backups &amp; System Maintenance</span>
              </h3>
            </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3 flex flex-col justify-between">
              <div>
                <h4 className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                  <Download className="w-3.5 h-3.5 text-indigo-600" />
                  <span>Export Full CRM Backup (JSON)</span>
                </h4>
              </div>

              <button
                type="button"
                onClick={handleExportData}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs shadow-xs transition flex items-center justify-center gap-1.5 cursor-pointer w-full"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Backup Archive (.json)</span>
              </button>
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3 flex flex-col justify-between">
              <div>
                <h4 className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                  <RotateCcw className="w-3.5 h-3.5 text-amber-600" />
                  <span>Restore Factory Defaults</span>
                </h4>
              </div>

              <button
                type="button"
                onClick={() => setIsResetConfirmOpen(true)}
                className="px-4 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 font-bold text-xs shadow-2xs transition flex items-center justify-center gap-1.5 cursor-pointer w-full"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset to Factory Defaults</span>
              </button>
            </div>
          </div>
        </div>
        </div>
      )}
        </section>
      </div>

      {/* Upload Confirmation Toast */}
      {uploadToast && (
        <div className="fixed bottom-5 right-5 z-50 max-w-md p-4 rounded-2xl bg-slate-900 text-white text-xs font-semibold shadow-2xl border border-slate-700 flex items-start gap-3 animate-in slide-in-from-bottom duration-200">
          <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="font-extrabold text-emerald-300">Document Template Synchronized</p>
            <p className="text-slate-300 text-[11px] leading-relaxed">{uploadToast}</p>
          </div>
        </div>
      )}

      {/* Interactive PDF Document Preview Modal */}
      {previewDocModal && (
        <BrandDocumentPreviewModal
          brand={previewDocModal.brand}
          docTemplate={previewDocModal.docTemplate}
          isOpen={true}
          onClose={() => setPreviewDocModal(null)}
        />
      )}

      {/* 1. Custom Remove Brand Confirmation Modal */}
      <ConfirmModal
        isOpen={brandToDelete !== null}
        onClose={() => setBrandToDelete(null)}
        onConfirm={confirmDeleteBrand}
        title="Remove Brand?"
        message={`Are you sure you want to remove ${
          brandToDelete?.name || "this publishing brand"
        } from the CRM? Sales reps will no longer be able to select this brand for pitches, NDAs, or sales contracts.`}
        confirmText="Remove Brand"
        cancelText="Keep Brand"
        variant="danger"
        icon="trash"
        details={
          brandToDelete ? (
            <div className="space-y-1">
              <div className="flex items-center justify-between font-bold text-slate-900">
                <span className="text-xs">{brandToDelete.name}</span>
                <span className="text-[11px] font-mono text-slate-500">
                  {brandToDelete.defaultDomain}
                </span>
              </div>
              <p className="text-[11px] text-slate-500">
                Legal Entity: {brandToDelete.legalEntityName || "Standard Publishing LLC"} • Jurisdiction: {brandToDelete.governingState || "Delaware"}
              </p>
            </div>
          ) : undefined
        }
      />

      {/* 2. Custom Brand Minimum Alert Modal */}
      <ConfirmModal
        isOpen={brandAlertMessage !== null}
        onClose={() => setBrandAlertMessage(null)}
        title="Cannot Remove Brand"
        message={brandAlertMessage || ""}
        confirmText="Understood"
        variant="warning"
        icon="warning"
        isAlertOnly={true}
      />

      {/* 3. Custom Reset Settings Confirmation Modal */}
      <ConfirmModal
        isOpen={isResetConfirmOpen}
        onClose={() => setIsResetConfirmOpen(false)}
        onConfirm={() => {
          setSettings(DEFAULT_SETTINGS);
          localStorage.removeItem("omni_crm_settings");
          setSavedNotice("Settings restored to factory defaults.");
          setTimeout(() => setSavedNotice(null), 3500);
          setIsResetConfirmOpen(false);
        }}
        title="Reset Configuration Settings?"
        message="Are you sure you want to reset all CRM settings back to official production defaults? Active lead records and staff logins will remain preserved."
        confirmText="Reset to Defaults"
        cancelText="Cancel"
        variant="warning"
        icon="reset"
      />

      {/* 4. Create Brand Modal (Owner-only) */}
      <CreateBrandModal
        isOpen={isCreateBrandModalOpen}
        onClose={() => setIsCreateBrandModalOpen(false)}
      />
    </div>
  );
}
