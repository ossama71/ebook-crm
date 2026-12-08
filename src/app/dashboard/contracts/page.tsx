"use client";

import React, { useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { PdfPlaceholderMapper } from "@/components/contracts/PdfPlaceholderMapper";
import { SignaturePadInput } from "@/components/contracts/SignaturePadInput";
import { SendContractModal } from "@/components/contracts/SendContractModal";
import { extractApiErrorMessage, getFriendlyErrorMessage, safeParseResponseJson } from "@/lib/clientError";
import {
  CONTRACT_PLACEHOLDER_CATALOG,
  type ContractBrandSetupItem,
  type ContractDispatchLogItem,
  type ContractPlaceholderField,
  type ContractPlaceholderSource,
  type ContractTemplateItem,
} from "@/types/contracts";
import {
  FileSignature,
  Plus,
  Upload,
  Trash2,
  Save,
  Send,
  Building2,
  History,
  FileText,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Download,
  MousePointerClick,
  Search,
} from "lucide-react";

const CONTRACT_TYPES = [
  "Ghostwriting Agreement",
  "Publishing Package",
  "Mutual NDA",
  "Editing & Production SOW",
  "Installment Plan Agreement",
  "Custom Agreement",
];

function makeStarterPlaceholders(): ContractPlaceholderField[] {
  return [
    {
      id: `ph_${Date.now()}_1`,
      key: "client_name",
      label: "Client Full Name",
      fieldType: "text",
      source: "lead_name",
      required: true,
      placements: [],
    },
    {
      id: `ph_${Date.now()}_2`,
      key: "effective_date",
      label: "Effective Date",
      fieldType: "date",
      source: "today_date",
      required: true,
      placements: [],
    },
    {
      id: `ph_${Date.now()}_3`,
      key: "rep_pseudonym",
      label: "Rep Pseudonym",
      fieldType: "text",
      source: "rep_pseudonym",
      required: false,
      placements: [],
    },
    {
      id: `ph_${Date.now()}_4`,
      key: "rep_signature",
      label: "Rep Signature",
      fieldType: "signature",
      source: "rep_signature",
      required: false,
      placements: [],
    },
  ];
}

export default function ContractsPage() {
  const { currentUser, brands } = useAuth();
  const [subTab, setSubTab] = useState<"templates" | "brands" | "history">("templates");

  const [templates, setTemplates] = useState<ContractTemplateItem[]>([]);
  const [brandSetups, setBrandSetups] = useState<ContractBrandSetupItem[]>([]);
  const [dispatches, setDispatches] = useState<ContractDispatchLogItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [notice, setNotice] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Selected / editing contract state
  const [searchQuery, setSearchQuery] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [contractType, setContractType] = useState(CONTRACT_TYPES[0]);
  const [description, setDescription] = useState("");
  const [brandId, setBrandId] = useState<string>("all");
  const [fileUrl, setFileUrl] = useState("");
  const [fileName, setFileName] = useState("");
  const [fileSize, setFileSize] = useState("");
  const [defaultTerms, setDefaultTerms] = useState("");
  const [placeholders, setPlaceholders] = useState<ContractPlaceholderField[]>(() =>
    makeStarterPlaceholders()
  );
  const [activeFieldId, setActiveFieldId] = useState<string | null>(null);
  const [detectedPdfFields, setDetectedPdfFields] = useState<string[]>([]);
  const [isUploadingPdf, setIsUploadingPdf] = useState(false);
  const [isSavingContract, setIsSavingContract] = useState(false);
  const [deletingContractId, setDeletingContractId] = useState<string | null>(null);

  // Custom placeholder creator
  const [showAddCustom, setShowAddCustom] = useState(false);
  const [customLabel, setCustomLabel] = useState("");
  const [customType, setCustomType] = useState<
    "text" | "date" | "currency" | "textarea" | "signature"
  >("text");
  const [customSource, setCustomSource] = useState<ContractPlaceholderSource>("manual");

  // Brand setup saving state
  const [savingBrandId, setSavingBrandId] = useState<string | null>(null);
  const [applyDefaultByBrand, setApplyDefaultByBrand] = useState<Record<string, boolean>>({});

  // Send Contract Modal state
  const [isSendModalOpen, setIsSendModalOpen] = useState(false);
  const [sendModalContractId, setSendModalContractId] = useState<string | null>(null);

  const showNoticeMsg = (type: "ok" | "err", text: string) => {
    setNotice({ type, text });
    setTimeout(() => setNotice((cur) => (cur?.text === text ? null : cur)), 4000);
  };

  const fetchContractsData = async (selectIdAfter?: string | null) => {
    setIsLoading(true);
    try {
      const res = await fetch("/api/contracts", { cache: "no-store" });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        showNoticeMsg("err", await extractApiErrorMessage(res, "Failed to load contracts workspace.", data));
        return;
      }
      const tpls: ContractTemplateItem[] = data.templates || [];
      setTemplates(tpls);
      setBrandSetups(data.brandSetups || []);
      setDispatches(data.dispatches || []);

      const targetId = selectIdAfter !== undefined ? selectIdAfter : editingId;
      if (targetId) {
        const found = tpls.find((t) => t.id === targetId);
        if (found) loadTemplateIntoEditor(found);
      } else if (tpls.length > 0 && !editingId && !fileUrl) {
        loadTemplateIntoEditor(tpls[0]);
      }
    } catch (err) {
      showNoticeMsg("err", getFriendlyErrorMessage(err, "Failed to load contracts workspace."));
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchContractsData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadTemplateIntoEditor = (tpl: ContractTemplateItem) => {
    setEditingId(tpl.id);
    setTitle(tpl.title);
    setContractType(tpl.contractType || CONTRACT_TYPES[0]);
    setDescription(tpl.description || "");
    setBrandId(tpl.brandId || "all");
    setFileUrl(tpl.fileUrl);
    setFileName(tpl.fileName);
    setFileSize(tpl.fileSize);
    setDefaultTerms(tpl.defaultTerms || "");
    setPlaceholders(Array.isArray(tpl.placeholders) ? tpl.placeholders : []);
    setActiveFieldId(tpl.placeholders?.[0]?.id || null);
    setDetectedPdfFields([]);
  };

  const handleStartNewContract = () => {
    setEditingId(null);
    setTitle("");
    setContractType(CONTRACT_TYPES[0]);
    setDescription("");
    setBrandId("all");
    setFileUrl("");
    setFileName("");
    setFileSize("");
    setDefaultTerms("");
    const starter = makeStarterPlaceholders();
    setPlaceholders(starter);
    setActiveFieldId(starter[0].id);
    setDetectedPdfFields([]);
  };

  const handleUploadPdf = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".pdf")) {
      showNoticeMsg("err", "Please upload a valid .pdf contract file");
      e.target.value = "";
      return;
    }

    setIsUploadingPdf(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("category", "Contract Template");
      const res = await fetch("/api/upload", { method: "POST", body: fd });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        showNoticeMsg("err", await extractApiErrorMessage(res, "PDF upload failed.", data));
        return;
      }
      setFileUrl(data.url);
      setFileName(data.fileName);
      setFileSize(data.fileSize);
      if (!title.trim()) {
        setTitle(file.name.replace(/\.pdf$/i, "").replace(/[-_]+/g, " "));
      }
      showNoticeMsg("ok", `Uploaded ${data.fileName} (${data.fileSize})`);
    } catch (err) {
      showNoticeMsg("err", getFriendlyErrorMessage(err, "Unable to upload PDF right now."));
    } finally {
      setIsUploadingPdf(false);
      e.target.value = "";
    }
  };

  const handleQuickAddCatalogField = (
    item: (typeof CONTRACT_PLACEHOLDER_CATALOG)[number]
  ) => {
    const existing = placeholders.find((p) => p.key === item.key);
    if (existing) {
      setActiveFieldId(existing.id);
      return;
    }
    const created: ContractPlaceholderField = {
      id: `ph_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      key: item.key,
      label: item.label,
      fieldType: item.fieldType,
      source: item.source,
      required: item.key === "client_name",
      placements: [],
    };
    setPlaceholders((prev) => [...prev, created]);
    setActiveFieldId(created.id);
  };

  const handleAddCustomField = () => {
    if (!customLabel.trim()) return;
    const baseKey = customLabel
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_|_$/g, "");
    const uniqueKey = placeholders.some((p) => p.key === baseKey)
      ? `${baseKey}_${Date.now().toString().slice(-4)}`
      : baseKey || `field_${Date.now().toString().slice(-4)}`;

    const created: ContractPlaceholderField = {
      id: `ph_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      key: uniqueKey,
      label: customLabel.trim(),
      fieldType: customType,
      source: customSource,
      required: false,
      placements: [],
    };
    setPlaceholders((prev) => [...prev, created]);
    setActiveFieldId(created.id);
    setCustomLabel("");
    setShowAddCustom(false);
  };

  const handleAddPlacement = (
    fieldId: string,
    pageIndex: number,
    xRatio: number,
    yRatio: number
  ) => {
    setPlaceholders((prev) =>
      prev.map((f) =>
        f.id === fieldId
          ? {
              ...f,
              placements: [
                ...(f.placements || []),
                {
                  id: `pl_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                  pageIndex,
                  xRatio,
                  yRatio,
                  fontSize: 11,
                },
              ],
            }
          : f
      )
    );
  };

  const handleMovePlacement = (
    fieldId: string,
    placementId: string,
    xRatio: number,
    yRatio: number
  ) => {
    setPlaceholders((prev) =>
      prev.map((f) =>
        f.id === fieldId
          ? {
              ...f,
              placements: (f.placements || []).map((pl) =>
                pl.id === placementId ? { ...pl, xRatio, yRatio } : pl
              ),
            }
          : f
      )
    );
  };

  const handleRemovePlacement = (fieldId: string, placementId: string) => {
    setPlaceholders((prev) =>
      prev.map((f) =>
        f.id === fieldId
          ? {
              ...f,
              placements: (f.placements || []).filter((pl) => pl.id !== placementId),
            }
          : f
      )
    );
  };

  const handleSaveContract = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      showNoticeMsg("err", "Please enter a contract title");
      return;
    }
    if (!fileUrl.trim()) {
      showNoticeMsg("err", "Please upload a PDF file for this contract");
      return;
    }

    setIsSavingContract(true);
    try {
      const url = editingId ? `/api/contracts/${editingId}` : "/api/contracts";
      const method = editingId ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          contractType,
          description: description.trim() || null,
          brandId: brandId === "all" ? null : brandId,
          fileUrl,
          fileName,
          fileSize,
          placeholders,
          defaultTerms: defaultTerms.trim() || null,
        }),
      });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        showNoticeMsg("err", await extractApiErrorMessage(res, "Failed to save contract.", data));
        return;
      }
      if (Array.isArray(data.formFieldNames) && data.formFieldNames.length > 0) {
        setDetectedPdfFields(data.formFieldNames);
      }
      showNoticeMsg("ok", editingId ? "Contract updated!" : "Contract created!");
      await fetchContractsData(data.template.id);
    } catch (err) {
      showNoticeMsg("err", getFriendlyErrorMessage(err, "Network error saving contract."));
    } finally {
      setIsSavingContract(false);
    }
  };

  const handleDeleteContract = async (id: string) => {
    if (deletingContractId) return;
    setDeletingContractId(id);
    try {
      const res = await fetch(`/api/contracts/${id}`, { method: "DELETE" });
      const data = await safeParseResponseJson(res);
      if (res.ok && data?.success) {
        showNoticeMsg("ok", "Contract deleted");
        if (editingId === id) {
          handleStartNewContract();
        }
        await fetchContractsData(editingId === id ? null : editingId);
      } else {
        showNoticeMsg("err", await extractApiErrorMessage(res, "Failed to delete contract.", data));
      }
    } catch (err) {
      showNoticeMsg("err", getFriendlyErrorMessage(err, "Network error deleting contract."));
    } finally {
      setDeletingContractId(null);
    }
  };

  const handleUpdateBrandSetupField = (
    targetBrandId: string,
    patch: Partial<ContractBrandSetupItem>
  ) => {
    setBrandSetups((prev) =>
      prev.map((b) => (b.brandId === targetBrandId ? { ...b, ...patch } : b))
    );
  };

  const handleSaveBrandSetup = async (setup: ContractBrandSetupItem) => {
    setSavingBrandId(setup.brandId);
    try {
      const res = await fetch("/api/contracts/brand-setup", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          brandId: setup.brandId,
          repPseudonym: setup.repPseudonym,
          repTitle: setup.repTitle,
          repEmail: setup.repEmail,
          repPhone: setup.repPhone,
          signatureText: setup.signatureText,
          signatureDataUrl: setup.signatureDataUrl,
          saveAsBrandDefault: Boolean(applyDefaultByBrand[setup.brandId]),
        }),
      });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        showNoticeMsg("err", await extractApiErrorMessage(res, "Failed to save brand setup.", data));
        return;
      }
      showNoticeMsg("ok", `Saved signature & pseudonym for ${setup.brandName}`);
      await fetchContractsData(editingId);
    } catch (err) {
      showNoticeMsg("err", getFriendlyErrorMessage(err, "Network error saving brand setup."));
    } finally {
      setSavingBrandId(null);
    }
  };

  const filteredTemplates = templates.filter((t) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      t.title.toLowerCase().includes(q) ||
      t.contractType.toLowerCase().includes(q) ||
      t.fileName.toLowerCase().includes(q)
    );
  });

  const activeSampleSig =
    (brandId !== "all"
      ? brandSetups.find((b) => b.brandId === brandId)?.signatureDataUrl
      : brandSetups.find((b) => b.signatureDataUrl)?.signatureDataUrl) || null;

  const isLeaderOrOwner = currentUser?.role === "owner" || currentUser?.role === "sales_lead";

  return (
    <div className="space-y-3 max-w-7xl mx-auto pb-8">
      {/* 1. Standard CRM Page Header (matches Emails / Follow-ups / Campaigns) */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-slate-200/80">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
            <FileSignature className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-sm sm:text-base font-black text-slate-900 tracking-tight">
              Contracts &amp; Agreements
            </h1>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
              {templates.length} Templates
            </span>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
              {dispatches.length} Sent
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          <button
            type="button"
            disabled={templates.length === 0}
            onClick={() => {
              setSendModalContractId(editingId || templates[0]?.id || null);
              setIsSendModalOpen(true);
            }}
            className="px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-2xs transition"
          >
            <Send className="w-3.5 h-3.5 text-emerald-400" />
            <span>Send Contract</span>
          </button>
        </div>
      </div>

      {/* 2. Segmented Sub-Tab Controls (matches Follow-ups / Emails / Lead Pool) */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 py-0.5">
        <div className="inline-flex p-1 bg-slate-100 rounded-xl border border-slate-200/80 gap-1 shadow-2xs overflow-x-auto max-w-full">
          <button
            type="button"
            onClick={() => setSubTab("templates")}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
              subTab === "templates"
                ? "bg-white text-slate-900 shadow-xs border border-slate-200/80"
                : "text-slate-600 hover:text-slate-900 hover:bg-slate-200/50"
            }`}
          >
            <FileText
              className={`w-3.5 h-3.5 ${subTab === "templates" ? "text-indigo-600" : "text-slate-400"}`}
            />
            <span>Contracts</span>
            <span
              className={`text-[10px] font-black px-1.5 py-0.2 rounded-full ${
                subTab === "templates" ? "bg-indigo-100 text-indigo-800" : "bg-slate-200 text-slate-600"
              }`}
            >
              {templates.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab("brands")}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
              subTab === "brands"
                ? "bg-white text-slate-900 shadow-xs border border-slate-200/80"
                : "text-slate-600 hover:text-slate-900 hover:bg-slate-200/50"
            }`}
          >
            <Building2
              className={`w-3.5 h-3.5 ${subTab === "brands" ? "text-amber-600" : "text-slate-400"}`}
            />
            <span>Brand Setup</span>
            <span
              className={`text-[10px] font-black px-1.5 py-0.2 rounded-full ${
                subTab === "brands" ? "bg-amber-100 text-amber-800" : "bg-slate-200 text-slate-600"
              }`}
            >
              {brandSetups.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab("history")}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
              subTab === "history"
                ? "bg-white text-slate-900 shadow-xs border border-slate-200/80"
                : "text-slate-600 hover:text-slate-900 hover:bg-slate-200/50"
            }`}
          >
            <History
              className={`w-3.5 h-3.5 ${subTab === "history" ? "text-emerald-600" : "text-slate-400"}`}
            />
            <span>Sent History</span>
            <span
              className={`text-[10px] font-black px-1.5 py-0.2 rounded-full ${
                subTab === "history" ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-600"
              }`}
            >
              {dispatches.length}
            </span>
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`px-3.5 py-2 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
            notice.type === "ok"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-rose-50 border-rose-200 text-rose-800"
          }`}
        >
          {notice.type === "ok" ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {isLoading ? (
        <div className="bg-white rounded-xl border border-slate-200 p-12 flex items-center justify-center gap-2 text-xs text-slate-500 shadow-2xs">
          <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
          <span className="font-semibold">Loading contracts...</span>
        </div>
      ) : subTab === "templates" ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left: Contract List */}
          <div className="lg:col-span-4 bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                Your Contracts
              </h2>
              <button
                type="button"
                onClick={handleStartNewContract}
                className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer transition"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Contract</span>
              </button>
            </div>

            <div className="p-2.5 border-b border-slate-100">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search contracts..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs focus:bg-white focus:outline-none focus:border-indigo-400"
                />
              </div>
            </div>

            <div className="divide-y divide-slate-100 max-h-[600px] overflow-y-auto chat-scrollbar">
              {filteredTemplates.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400">
                  No contracts yet. Upload a PDF on the right to create your first contract.
                </div>
              ) : (
                filteredTemplates.map((tpl) => {
                  const selected = tpl.id === editingId;
                  return (
                    <div
                      key={tpl.id}
                      onClick={() => loadTemplateIntoEditor(tpl)}
                      className={`px-4 py-3 border-l-[3px] transition cursor-pointer space-y-1 ${
                        selected
                          ? "border-l-indigo-600 bg-indigo-50/45"
                          : "border-l-transparent bg-white hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-900 truncate">
                            {tpl.title}
                          </div>
                          <div className="text-[10px] font-semibold text-indigo-700 mt-0.5">
                            {tpl.contractType}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSendModalContractId(tpl.id);
                              setIsSendModalOpen(true);
                            }}
                            className="p-1 rounded-md hover:bg-slate-200 text-slate-600 cursor-pointer"
                            title="Send this contract"
                          >
                            <Send className="w-3.5 h-3.5" />
                          </button>
                          {currentUser?.role === "owner" && (
                            <button
                              type="button"
                              disabled={deletingContractId === tpl.id}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteContract(tpl.id);
                              }}
                              className="p-1 rounded-md hover:bg-rose-100 text-slate-400 hover:text-rose-600 cursor-pointer disabled:opacity-100 disabled:cursor-wait"
                              title={deletingContractId === tpl.id ? "Deleting contract..." : "Delete contract (Owner only)"}
                            >
                              {deletingContractId === tpl.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin text-rose-600" />
                              ) : (
                                <Trash2 className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center justify-between text-[10px] text-slate-500">
                        <span className="truncate max-w-[160px]">{tpl.fileName}</span>
                        <span>
                          {tpl.pageCount}p &bull; {tpl.placeholders?.length || 0} fields
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Right: Contract PDF Upload, Placeholders & Click-to-Map Builder */}
          <form
            onSubmit={handleSaveContract}
            className="lg:col-span-8 bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-4 shadow-2xs text-xs"
          >
            <div className="flex items-center justify-between gap-2 flex-wrap border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-sm font-extrabold text-slate-900">
                  {editingId ? `Edit Contract: ${title || "Untitled"}` : "Create New Contract Template"}
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Upload any PDF, pick dynamic placeholders, and click the pages to place fields.
                </p>
              </div>
              <button
                type="submit"
                disabled={isSavingContract}
                className="px-4 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white font-semibold flex items-center gap-1.5 cursor-pointer transition"
              >
                {isSavingContract ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5 text-emerald-400" />
                )}
                <span>{editingId ? "Save Changes" : "Create Contract"}</span>
              </button>
            </div>

            {/* Metadata */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Contract Title *</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Executive Ghostwriting Contract"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-indigo-400 font-semibold text-slate-900"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Contract Type</label>
                <select
                  value={contractType}
                  onChange={(e) => setContractType(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-indigo-400 font-semibold text-slate-900 cursor-pointer"
                >
                  {CONTRACT_TYPES.map((ct) => (
                    <option key={ct} value={ct}>
                      {ct}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Default Brand</label>
                <select
                  value={brandId}
                  onChange={(e) => setBrandId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-indigo-400 font-semibold text-slate-900 cursor-pointer"
                >
                  <option value="all">Available for All Brands</option>
                  {brands.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* PDF Upload */}
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-white border border-slate-200 flex items-center justify-center shrink-0">
                  <FileText className="w-4 h-4 text-rose-600" />
                </div>
                <div className="min-w-0">
                  <div className="font-bold text-slate-900 truncate">
                    {fileName || "No Contract PDF Uploaded Yet"}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {fileUrl
                      ? `${fileSize} • Ready for placeholder mapping`
                      : "Upload any .pdf contract template"}
                  </div>
                </div>
              </div>

              <label className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-800 font-bold flex items-center gap-1.5 cursor-pointer shadow-2xs transition">
                {isUploadingPdf ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-600" />
                ) : (
                  <Upload className="w-3.5 h-3.5 text-indigo-600" />
                )}
                <span>{fileUrl ? "Replace PDF" : "Upload Contract PDF"}</span>
                <input
                  type="file"
                  accept="application/pdf"
                  className="hidden"
                  onChange={handleUploadPdf}
                />
              </label>
            </div>

            {/* Default Terms */}
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                Default Terms / Standard Clauses (Editable per Client Before Sending)
              </label>
              <textarea
                rows={2}
                value={defaultTerms}
                onChange={(e) => setDefaultTerms(e.target.value)}
                placeholder="Optional baseline deliverables, payment milestones, or terms — reps can modify these before sending..."
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-indigo-400 text-slate-900"
              />
            </div>

            {/* Placeholders Palette */}
            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="font-bold text-slate-800">
                  Placeholders for This Contract ({placeholders.length})
                </span>
                <button
                  type="button"
                  onClick={() => setShowAddCustom((v) => !v)}
                  className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-indigo-700 font-bold text-[11px] flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  <span>Add Custom Field</span>
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {CONTRACT_PLACEHOLDER_CATALOG.map((item) => {
                  const alreadyAdded = placeholders.some((p) => p.key === item.key);
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => handleQuickAddCatalogField(item)}
                      className={`px-2 py-1 rounded-lg border text-[10px] font-bold cursor-pointer transition ${
                        alreadyAdded
                          ? "bg-indigo-600 text-white border-indigo-600"
                          : "bg-white text-slate-700 border-slate-200 hover:border-indigo-300"
                      }`}
                    >
                      {alreadyAdded ? "✓ " : "+ "}
                      {item.label}
                    </button>
                  );
                })}
              </div>

              {showAddCustom && (
                <div className="p-2.5 rounded-xl bg-white border border-indigo-200 flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={customLabel}
                    onChange={(e) => setCustomLabel(e.target.value)}
                    placeholder="Field label (e.g. Revision Rounds)..."
                    className="flex-1 min-w-[160px] px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold"
                  />
                  <select
                    value={customType}
                    onChange={(e) =>
                      setCustomType(
                        e.target.value as
                          | "text"
                          | "date"
                          | "currency"
                          | "textarea"
                          | "signature"
                      )
                    }
                    className="px-2 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold"
                  >
                    <option value="text">Text</option>
                    <option value="date">Date</option>
                    <option value="currency">Amount</option>
                    <option value="textarea">Multi-line Terms</option>
                    <option value="signature">Signature</option>
                  </select>
                  <select
                    value={customSource}
                    onChange={(e) => setCustomSource(e.target.value as ContractPlaceholderSource)}
                    className="px-2 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold"
                  >
                    <option value="manual">Manual Input</option>
                    <option value="lead_name">Auto: Lead Name</option>
                    <option value="lead_email">Auto: Lead Email</option>
                    <option value="lead_phone">Auto: Lead Phone</option>
                    <option value="lead_address">Auto: Lead Address</option>
                    <option value="book_title">Auto: Book Title</option>
                    <option value="deal_value">Auto: Deal Value</option>
                    <option value="deposit">Auto: Deposit</option>
                    <option value="payment_plan">Auto: Payment Plan</option>
                    <option value="today_date">Auto: Today Date</option>
                    <option value="brand_name">Auto: Brand Name</option>
                    <option value="rep_pseudonym">Auto: Rep Pseudonym</option>
                    <option value="rep_signature">Auto: Rep Signature</option>
                    <option value="custom_terms">Auto: Editable Terms</option>
                  </select>
                  <button
                    type="button"
                    onClick={handleAddCustomField}
                    className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-[11px] font-bold cursor-pointer"
                  >
                    Add
                  </button>
                </div>
              )}

              <div className="space-y-1.5 max-h-56 overflow-y-auto chat-scrollbar pr-0.5">
                {placeholders.map((ph) => {
                  const isActive = ph.id === activeFieldId;
                  return (
                    <div
                      key={ph.id}
                      onClick={() => setActiveFieldId(ph.id)}
                      className={`p-2 rounded-lg border flex flex-wrap items-center justify-between gap-2 cursor-pointer transition ${
                        isActive
                          ? "bg-indigo-50 border-indigo-400"
                          : "bg-white border-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <MousePointerClick
                          className={`w-3.5 h-3.5 shrink-0 ${
                            isActive ? "text-indigo-600" : "text-slate-400"
                          }`}
                        />
                        <input
                          type="text"
                          value={ph.label}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => {
                            const val = e.target.value;
                            setPlaceholders((prev) =>
                              prev.map((x) => (x.id === ph.id ? { ...x, label: val } : x))
                            );
                          }}
                          className="px-2 py-0.5 rounded border border-slate-200 bg-white font-bold text-slate-900 text-[11px] w-44"
                        />
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-semibold">
                          {ph.placements?.length || 0} placed
                        </span>
                      </div>

                      <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                        {detectedPdfFields.length > 0 && (
                          <select
                            value={ph.pdfFieldName || ""}
                            onChange={(e) => {
                              const val = e.target.value;
                              setPlaceholders((prev) =>
                                prev.map((x) =>
                                  x.id === ph.id ? { ...x, pdfFieldName: val || undefined } : x
                                )
                              );
                            }}
                            className="px-1.5 py-0.5 rounded border border-slate-200 bg-white text-[10px]"
                            title="Optional PDF AcroForm field name"
                          >
                            <option value="">Click-to-place</option>
                            {detectedPdfFields.map((fn) => (
                              <option key={fn} value={fn}>
                                PDF Field: {fn}
                              </option>
                            ))}
                          </select>
                        )}
                        <label className="flex items-center gap-1 text-[10px] font-semibold text-slate-600 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(ph.required)}
                            onChange={(e) => {
                              const chk = e.target.checked;
                              setPlaceholders((prev) =>
                                prev.map((x) => (x.id === ph.id ? { ...x, required: chk } : x))
                              );
                            }}
                          />
                          <span>Required</span>
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            setPlaceholders((prev) => prev.filter((x) => x.id !== ph.id))
                          }
                          className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                          title="Remove field"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {fileUrl ? (
              <PdfPlaceholderMapper
                fileUrl={fileUrl}
                placeholders={placeholders}
                activeFieldId={activeFieldId}
                onSelectField={setActiveFieldId}
                onAddPlacement={handleAddPlacement}
                onMovePlacement={handleMovePlacement}
                onRemovePlacement={handleRemovePlacement}
                sampleSignatureDataUrl={activeSampleSig}
              />
            ) : (
              <div className="p-10 rounded-xl border border-dashed border-slate-300 bg-slate-50 text-center text-slate-500 text-xs">
                Upload a PDF above to preview its pages and click-to-place your placeholders &amp; signature.
              </div>
            )}
          </form>
        </div>
      ) : subTab === "brands" ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {brandSetups.map((setup) => (
            <div
              key={setup.brandId}
              className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-3 shadow-2xs text-xs"
            >
              <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900">{setup.brandName}</h3>
                  <p className="text-[11px] text-slate-500">
                    {setup.brandLegalEntity || setup.brandName}
                    {setup.brandAddress ? ` • ${setup.brandAddress}` : ""}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={savingBrandId === setup.brandId}
                  onClick={() => handleSaveBrandSetup(setup)}
                  className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  {savingBrandId === setup.brandId ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Save className="w-3 h-3 text-emerald-400" />
                  )}
                  <span>Save Setup</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Rep Pseudonym *</label>
                  <input
                    type="text"
                    value={setup.repPseudonym}
                    onChange={(e) =>
                      handleUpdateBrandSetupField(setup.brandId, { repPseudonym: e.target.value })
                    }
                    placeholder="e.g. Taylor Vance"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white font-semibold text-slate-900"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Signer Title</label>
                  <input
                    type="text"
                    value={setup.repTitle}
                    onChange={(e) =>
                      handleUpdateBrandSetupField(setup.brandId, { repTitle: e.target.value })
                    }
                    placeholder="Senior Acquisitions Director"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-slate-900"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Brand Email</label>
                  <input
                    type="email"
                    value={setup.repEmail}
                    onChange={(e) =>
                      handleUpdateBrandSetupField(setup.brandId, { repEmail: e.target.value })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-slate-900"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Direct Phone / DID</label>
                  <input
                    type="text"
                    value={setup.repPhone}
                    onChange={(e) =>
                      handleUpdateBrandSetupField(setup.brandId, { repPhone: e.target.value })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-slate-900"
                  />
                </div>
              </div>

              <div className="pt-1 space-y-1.5">
                <label className="block font-bold text-slate-700">
                  Rep Signature for {setup.brandName}
                </label>
                <SignaturePadInput
                  signatureDataUrl={setup.signatureDataUrl}
                  signatureText={setup.signatureText}
                  onChange={({ signatureDataUrl, signatureText }) =>
                    handleUpdateBrandSetupField(setup.brandId, {
                      signatureDataUrl,
                      signatureText,
                    })
                  }
                />
              </div>

              {isLeaderOrOwner && (
                <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={Boolean(applyDefaultByBrand[setup.brandId])}
                    onChange={(e) =>
                      setApplyDefaultByBrand((prev) => ({
                        ...prev,
                        [setup.brandId]: e.target.checked,
                      }))
                    }
                  />
                  <span>Also save as fallback Brand Default for team reps without a custom signature</span>
                </label>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs text-xs">
          {dispatches.length === 0 ? (
            <div className="p-10 text-center text-slate-400">
              No contracts have been generated or sent yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase tracking-wider text-slate-500">
                    <th className="px-4 py-2.5">Date</th>
                    <th className="px-4 py-2.5">Contract</th>
                    <th className="px-4 py-2.5">Client</th>
                    <th className="px-4 py-2.5">Brand / Rep Pseudonym</th>
                    <th className="px-4 py-2.5">Channel</th>
                    <th className="px-4 py-2.5">Custom Terms</th>
                    <th className="px-4 py-2.5 text-right">PDF</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {dispatches.map((d) => (
                    <tr key={d.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap">
                        {new Date(d.sentAt).toLocaleString([], {
                          month: "short",
                          day: "numeric",
                          hour: "numeric",
                          minute: "2-digit",
                        })}
                      </td>
                      <td className="px-4 py-2.5 font-bold text-slate-900">{d.contractTitle}</td>
                      <td className="px-4 py-2.5">
                        <div className="font-semibold text-slate-800">{d.recipientName}</div>
                        {d.recipientEmail && (
                          <div className="text-[10px] text-slate-500">{d.recipientEmail}</div>
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="font-semibold text-indigo-700">{d.brandName}</div>
                        <div className="text-[10px] text-slate-600">{d.repPseudonym}</div>
                      </td>
                      <td className="px-4 py-2.5 uppercase font-bold text-[10px] text-slate-600">
                        {d.channel}
                      </td>
                      <td className="px-4 py-2.5 max-w-[220px]">
                        {d.customTermsApplied ? (
                          <span className="text-[11px] text-slate-700 line-clamp-2">
                            {d.customTermsApplied}
                          </span>
                        ) : (
                          <span className="text-[10px] text-slate-400">Standard terms</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <a
                          href={d.generatedPdfUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-[11px]"
                        >
                          <Download className="w-3 h-3" />
                          <span>PDF</span>
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <SendContractModal
        isOpen={isSendModalOpen}
        onClose={() => setIsSendModalOpen(false)}
        mode="general"
        initialContractId={sendModalContractId}
        onDispatched={() => fetchContractsData(editingId)}
      />
    </div>
  );
}
