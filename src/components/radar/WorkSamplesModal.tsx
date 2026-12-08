"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  ChatFileAttachment,
  WorkSampleCategoryItem,
  WorkSampleItem,
} from "@/types/radar";
import { Portal } from "@/components/common/Portal";
import { extractApiErrorMessage, getFriendlyErrorMessage, safeParseResponseJson } from "@/lib/clientError";
import {
  Paperclip,
  X,
  FileText,
  Upload,
  Send,
  FolderPlus,
  Plus,
  Trash2,
  Download,
  ExternalLink,
  Image as ImageIcon,
  FileType,
  FolderOpen,
  Loader2,
} from "lucide-react";

interface WorkSamplesModalProps {
  isOpen: boolean;
  onClose: () => void;
  authorName: string;
  brandName: string;
  onSendAttachment: (attachment: ChatFileAttachment, companionText?: string) => void;
}

export function WorkSamplesModal({
  isOpen,
  onClose,
  authorName,
  onSendAttachment,
}: WorkSamplesModalProps) {
  const [categories, setCategories] = useState<WorkSampleCategoryItem[]>([]);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>("all");
  const [isLoading, setIsLoading] = useState(false);
  const [deletingCategoryId, setDeletingCategoryId] = useState<string | null>(null);
  const [deletingSampleId, setDeletingSampleId] = useState<string | null>(null);

  // Create category form
  const [isCreatingCategory, setIsCreatingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [isSavingCategory, setIsSavingCategory] = useState(false);

  // Create work sample form
  const [isAddingSample, setIsAddingSample] = useState(false);
  const [sampleTitle, setSampleTitle] = useState("");
  const [sampleCategoryId, setSampleCategoryId] = useState("");
  const [sampleMode, setSampleMode] = useState<"file" | "text">("file");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [sampleTextContent, setSampleTextContent] = useState("");
  const [isSavingSample, setIsSavingSample] = useState(false);

  // Direct send one-off file/text tab
  const [activeTab, setActiveTab] = useState<"library" | "quick_send">("library");
  const [quickFile, setQuickFile] = useState<File | null>(null);
  const [quickSending, setQuickSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const quickFileInputRef = useRef<HTMLInputElement>(null);

  const loadWorkSamples = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/work-samples");
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        setErrorMsg(await extractApiErrorMessage(res, "Failed to load your work samples.", data));
        return;
      }
      if (Array.isArray(data.categories)) {
        setCategories(data.categories);
        if (data.categories.length > 0 && !sampleCategoryId) {
          setSampleCategoryId(data.categories[0].id);
        }
      }
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err, "Failed to load your work samples."));
    } finally {
      setIsLoading(false);
    }
  }, [sampleCategoryId]);

  useEffect(() => {
    if (isOpen) {
      loadWorkSamples();
    }
  }, [isOpen, loadWorkSamples]);

  if (!isOpen) return null;

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCategoryName.trim() || isSavingCategory) return;
    setIsSavingCategory(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/work-samples", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "create_category", name: newCategoryName.trim() }),
      });
      const data = await safeParseResponseJson(res);
      if (res.ok && data?.success && data?.category) {
        setCategories(prev => [...prev, data.category]);
        setSelectedCategoryId(data.category.id);
        setSampleCategoryId(data.category.id);
        setNewCategoryName("");
        setIsCreatingCategory(false);
      } else {
        setErrorMsg(await extractApiErrorMessage(res, "Could not create category.", data));
      }
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err, "Failed to create category."));
    } finally {
      setIsSavingCategory(false);
    }
  };

  const handleCreateSample = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetCatId = sampleCategoryId || (selectedCategoryId !== "all" ? selectedCategoryId : "");
    if (!targetCatId || !sampleTitle.trim() || isSavingSample) return;

    setIsSavingSample(true);
    setErrorMsg(null);
    try {
      let fileName = "";
      let fileSize = "";
      let fileType = "";
      let fileUrl = "";

      if (sampleMode === "file") {
        if (!selectedFile) {
          setErrorMsg("Please choose a file to upload.");
          setIsSavingSample(false);
          return;
        }
        const formData = new FormData();
        formData.append("file", selectedFile);
        const upRes = await fetch("/api/upload", { method: "POST", body: formData });
        const upData = await safeParseResponseJson(upRes);
        if (!upRes.ok || !upData?.success) {
          throw new Error(await extractApiErrorMessage(upRes, "Upload failed.", upData));
        }
        fileName = upData.fileName;
        fileSize = upData.fileSize;
        fileType = upData.fileType;
        fileUrl = upData.url;
      }

      const res = await fetch("/api/work-samples", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "create_sample",
          categoryId: targetCatId,
          title: sampleTitle.trim(),
          sampleType: sampleMode,
          fileName,
          fileSize,
          fileType,
          fileUrl,
          textContent: sampleMode === "text" ? sampleTextContent : undefined,
        }),
      });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        throw new Error(await extractApiErrorMessage(res, "Failed to create work sample.", data));
      }

      await loadWorkSamples();
      setSampleTitle("");
      setSelectedFile(null);
      setSampleTextContent("");
      setIsAddingSample(false);
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err, "Failed to save work sample."));
    } finally {
      setIsSavingSample(false);
    }
  };

  const handleDeleteCategory = async (categoryId: string) => {
    setDeletingCategoryId(categoryId);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/work-samples?type=category&id=${categoryId}`, { method: "DELETE" });
      if (res.ok) {
        setCategories(prev => prev.filter(c => c.id !== categoryId));
        if (selectedCategoryId === categoryId) setSelectedCategoryId("all");
      } else {
        setErrorMsg(await extractApiErrorMessage(res, "Failed to delete category."));
      }
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err, "Unable to delete category."));
    } finally {
      setDeletingCategoryId(null);
    }
  };

  const handleDeleteSample = async (sampleId: string) => {
    setDeletingSampleId(sampleId);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/work-samples?type=sample&id=${sampleId}`, { method: "DELETE" });
      if (res.ok) {
        setCategories(prev =>
          prev.map(cat => ({
            ...cat,
            samples: cat.samples.filter(s => s.id !== sampleId),
          }))
        );
      } else {
        setErrorMsg(await extractApiErrorMessage(res, "Failed to delete sample."));
      }
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err, "Unable to delete sample."));
    } finally {
      setDeletingSampleId(null);
    }
  };

  // Send straight into chat with NO forced message text
  const handleSendSampleToChat = (sample: WorkSampleItem, categoryName: string) => {
    const attachment: ChatFileAttachment = {
      fileName: sample.fileName,
      fileSize: sample.fileSize,
      fileType: sample.fileType,
      category: categoryName,
      previewUrl: sample.fileUrl,
    };
    onSendAttachment(attachment, "");
    onClose();
  };

  const handleQuickSendSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickFile || quickSending) return;
    setQuickSending(true);
    setErrorMsg(null);
    try {
      const formData = new FormData();
      formData.append("file", quickFile);
      const res = await fetch("/api/upload", { method: "POST", body: formData });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        throw new Error(await extractApiErrorMessage(res, "Upload failed.", data));
      }
      onSendAttachment(
        {
          fileName: data.fileName,
          fileSize: data.fileSize,
          fileType: data.fileType,
          previewUrl: data.url,
        },
        ""
      );
      onClose();
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err, "Failed to send file."));
    } finally {
      setQuickSending(false);
    }
  };

  const visibleSamples: Array<{ sample: WorkSampleItem; categoryName: string }> = [];
  for (const cat of categories) {
    if (selectedCategoryId !== "all" && cat.id !== selectedCategoryId) continue;
    for (const s of cat.samples || []) {
      visibleSamples.push({ sample: s, categoryName: cat.name });
    }
  }

  return (
    <Portal>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs animate-in fade-in">
        <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-2xl w-full flex flex-col max-h-[85vh] text-left animate-in zoom-in-95 overflow-hidden">
          {/* Header */}
          <div className="h-16 px-6 border-b border-slate-200 flex items-center justify-between shrink-0 bg-white">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-indigo-50 border border-indigo-200 flex items-center justify-center text-indigo-600 shadow-xs">
                <Paperclip className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  Private Work Samples &amp; Files
                </h3>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Tab Bar */}
          <div className="px-6 pt-3 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between text-xs font-bold shrink-0">
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={() => setActiveTab("library")}
                className={`pb-2.5 transition flex items-center gap-1.5 cursor-pointer border-b-2 ${
                  activeTab === "library"
                    ? "text-indigo-600 border-indigo-600"
                    : "text-slate-500 border-transparent hover:text-slate-800"
                }`}
              >
                <FolderOpen className="w-4 h-4" />
                <span>My Work Samples ({categories.reduce((sum, c) => sum + (c.samples?.length || 0), 0)})</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("quick_send")}
                className={`pb-2.5 transition flex items-center gap-1.5 cursor-pointer border-b-2 ${
                  activeTab === "quick_send"
                    ? "text-indigo-600 border-indigo-600"
                    : "text-slate-500 border-transparent hover:text-slate-800"
                }`}
              >
                <Upload className="w-4 h-4" />
                <span>Send Any File One-Time</span>
              </button>
            </div>

            {activeTab === "library" && (
              <div className="flex items-center gap-1.5 pb-2">
                <button
                  type="button"
                  onClick={() => setIsCreatingCategory(prev => !prev)}
                  className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 font-bold text-[11px] flex items-center gap-1 cursor-pointer transition"
                >
                  <FolderPlus className="w-3.5 h-3.5 text-indigo-600" />
                  <span>New Category</span>
                </button>
                {categories.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      if (!sampleCategoryId) {
                        setSampleCategoryId(selectedCategoryId !== "all" ? selectedCategoryId : categories[0].id);
                      }
                      setIsAddingSample(prev => !prev);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-[11px] flex items-center gap-1 cursor-pointer transition"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Work Sample</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {errorMsg && (
            <div className="mx-6 mt-3 px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700 flex items-center justify-between">
              <span>{errorMsg}</span>
              <button type="button" onClick={() => setErrorMsg(null)} className="text-rose-500 hover:text-rose-800 cursor-pointer">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Modal Body */}
          <div className="flex-1 overflow-y-auto p-6 space-y-4">
            {activeTab === "library" ? (
              <>
                {/* Inline Create Category Form */}
                {isCreatingCategory && (
                  <form
                    onSubmit={handleCreateCategory}
                    className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex items-center gap-2 animate-in fade-in"
                  >
                    <input
                      type="text"
                      required
                      placeholder="Category name (e.g. Covers, Agreements, Writing Samples)"
                      value={newCategoryName}
                      onChange={e => setNewCategoryName(e.target.value)}
                      className="flex-1 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                    />
                    <button
                      type="submit"
                      disabled={isSavingCategory}
                      className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs cursor-pointer transition disabled:opacity-50"
                    >
                      {isSavingCategory ? "Saving..." : "Create"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsCreatingCategory(false)}
                      className="px-2.5 py-2 rounded-xl text-slate-500 hover:text-slate-700 text-xs font-semibold cursor-pointer"
                    >
                      Cancel
                    </button>
                  </form>
                )}

                {/* Inline Add Work Sample Form */}
                {isAddingSample && categories.length > 0 && (
                  <form
                    onSubmit={handleCreateSample}
                    className="p-4 rounded-2xl bg-indigo-50/50 border-2 border-indigo-200 space-y-3 animate-in fade-in"
                  >
                    <div className="flex items-center justify-between pb-2 border-b border-indigo-100">
                      <span className="text-xs font-bold text-indigo-950">Add Private Work Sample</span>
                      <button
                        type="button"
                        onClick={() => setIsAddingSample(false)}
                        className="text-xs text-slate-500 hover:text-slate-700 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">
                          Sample Title *
                        </label>
                        <input
                          type="text"
                          required
                          placeholder="e.g. Portfolio Cover Mockup"
                          value={sampleTitle}
                          onChange={e => setSampleTitle(e.target.value)}
                          className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">
                          Category *
                        </label>
                        <select
                          value={sampleCategoryId}
                          onChange={e => setSampleCategoryId(e.target.value)}
                          className="w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-medium"
                        >
                          {categories.map(c => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {/* Mode Selector: Any File vs Written Text File */}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setSampleMode("file")}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition cursor-pointer flex items-center gap-1.5 ${
                          sampleMode === "file"
                            ? "bg-indigo-600 text-white border-indigo-600"
                            : "bg-white text-slate-600 border-slate-200"
                        }`}
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>Upload Any File (Image, PDF, Doc, etc.)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setSampleMode("text")}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition cursor-pointer flex items-center gap-1.5 ${
                          sampleMode === "text"
                            ? "bg-indigo-600 text-white border-indigo-600"
                            : "bg-white text-slate-600 border-slate-200"
                        }`}
                      >
                        <FileType className="w-3.5 h-3.5" />
                        <span>Create Text Sample File (.txt)</span>
                      </button>
                    </div>

                    {sampleMode === "file" ? (
                      <div
                        onClick={() => fileInputRef.current?.click()}
                        className="p-4 border-2 border-dashed border-slate-300 rounded-xl bg-white hover:border-indigo-400 transition text-center cursor-pointer space-y-1"
                      >
                        <input
                          ref={fileInputRef}
                          type="file"
                          className="hidden"
                          onChange={e => {
                            const f = e.target.files?.[0] || null;
                            setSelectedFile(f);
                            if (f && !sampleTitle.trim()) {
                              setSampleTitle(f.name.replace(/\.[^.]+$/, ""));
                            }
                          }}
                        />
                        <p className="text-xs font-bold text-slate-800">
                          {selectedFile ? selectedFile.name : "Click to select any file (photo, PDF, doc, txt, zip...)"}
                        </p>
                        <p className="text-[10px] text-slate-400">
                          {selectedFile ? `${(selectedFile.size / 1024).toFixed(1)} KB` : "Any file format supported"}
                        </p>
                      </div>
                    ) : (
                      <textarea
                        rows={4}
                        required
                        placeholder="Write your text work sample here — saved as a downloadable .txt file you can open and send directly..."
                        value={sampleTextContent}
                        onChange={e => setSampleTextContent(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-indigo-500 leading-relaxed"
                      />
                    )}

                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={isSavingSample}
                        className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs cursor-pointer transition disabled:opacity-50"
                      >
                        {isSavingSample ? "Saving File..." : "Save to My Work Samples"}
                      </button>
                    </div>
                  </form>
                )}

                {/* Category Filter Pills (Only user's created categories) */}
                {categories.length > 0 && (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setSelectedCategoryId("all")}
                      className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                        selectedCategoryId === "all"
                          ? "bg-slate-900 text-white"
                          : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                      }`}
                    >
                      All
                    </button>
                    {categories.map(cat => (
                      <div key={cat.id} className="inline-flex items-center gap-1 bg-slate-100 rounded-lg pr-1">
                        <button
                          type="button"
                          onClick={() => setSelectedCategoryId(cat.id)}
                          className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                            selectedCategoryId === cat.id
                              ? "bg-indigo-600 text-white"
                              : "text-slate-700 hover:bg-slate-200"
                          }`}
                        >
                          {cat.name} ({cat.samples?.length || 0})
                        </button>
                        <button
                          type="button"
                          disabled={deletingCategoryId === cat.id}
                          onClick={() => handleDeleteCategory(cat.id)}
                          title={deletingCategoryId === cat.id ? "Deleting category..." : `Delete category "${cat.name}"`}
                          className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer disabled:opacity-100 disabled:cursor-wait"
                        >
                          {deletingCategoryId === cat.id ? (
                            <Loader2 className="w-3 h-3 animate-spin text-rose-600" />
                          ) : (
                            <Trash2 className="w-3 h-3" />
                          )}
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {/* Empty State OR Samples Grid */}
                {isLoading ? (
                  <p className="text-xs text-slate-400 py-8 text-center">Loading your work samples...</p>
                ) : categories.length === 0 ? (
                  <div className="py-12 px-6 text-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 space-y-3">
                    <FolderPlus className="w-9 h-9 text-slate-300 mx-auto" />
                    <div className="space-y-1">
                      <h4 className="text-sm font-bold text-slate-800">No Work Samples Yet</h4>
                      <p className="text-xs text-slate-500 max-w-sm mx-auto">
                        Create your own private categories and upload files, photos, or text samples. Your samples are visible only to you.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsCreatingCategory(true)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs cursor-pointer transition"
                    >
                      <FolderPlus className="w-4 h-4" />
                      <span>Create First Category</span>
                    </button>
                  </div>
                ) : visibleSamples.length === 0 ? (
                  <div className="py-10 px-6 text-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 space-y-2.5">
                    <FileText className="w-8 h-8 text-slate-300 mx-auto" />
                    <p className="text-xs font-semibold text-slate-600">
                      No work samples inside this category yet.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setSampleCategoryId(selectedCategoryId !== "all" ? selectedCategoryId : categories[0].id);
                        setIsAddingSample(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs cursor-pointer transition"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Work Sample</span>
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3">
                    {visibleSamples.map(({ sample, categoryName }) => {
                      const isImage = ["png", "jpg", "jpeg", "gif", "webp", "svg"].includes(
                        (sample.fileType || "").toLowerCase()
                      );
                      const downloadHref = `${sample.fileUrl}?download=1&name=${encodeURIComponent(sample.fileName)}`;
                      return (
                        <div
                          key={sample.id}
                          className="p-3.5 rounded-2xl border border-slate-200 bg-white hover:border-indigo-300 transition flex items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            {isImage ? (
                              <a href={sample.fileUrl} target="_blank" rel="noreferrer" className="w-11 h-11 rounded-xl overflow-hidden border border-slate-200 shrink-0 bg-slate-50 flex items-center justify-center">
                                <img src={sample.fileUrl} alt={sample.title} className="w-full h-full object-cover" />
                              </a>
                            ) : (
                              <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                                {sample.sampleType === "text" ? <FileType className="w-5 h-5" /> : <FileText className="w-5 h-5" />}
                              </div>
                            )}

                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-bold text-slate-900 truncate">{sample.title}</span>
                                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 shrink-0">
                                  {categoryName}
                                </span>
                              </div>
                              <p className="text-[10px] font-mono text-slate-400 truncate mt-0.5">
                                {sample.fileName} &bull; {sample.fileSize} &bull; .{sample.fileType}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <a
                              href={sample.fileUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 transition"
                              title="Open file"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                            <a
                              href={downloadHref}
                              download={sample.fileName}
                              className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 transition"
                              title="Download file"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </a>
                            <button
                              type="button"
                              disabled={deletingSampleId === sample.id}
                              onClick={() => handleDeleteSample(sample.id)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer disabled:opacity-100 disabled:cursor-wait"
                              title={deletingSampleId === sample.id ? "Deleting sample..." : "Delete sample"}
                            >
                              {deletingSampleId === sample.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin text-rose-600" />
                              ) : (
                                <Trash2 className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSendSampleToChat(sample, categoryName)}
                              className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer transition shadow-xs"
                              title="Send file directly to chat without text message"
                            >
                              <Send className="w-3 h-3" />
                              <span>Send File</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            ) : (
              /* One-time file upload & direct send (no text message required) */
              <form onSubmit={handleQuickSendSubmit} className="space-y-4">
                <div
                  onClick={() => quickFileInputRef.current?.click()}
                  className="p-8 border-2 border-dashed border-slate-200 rounded-2xl bg-slate-50/70 hover:bg-indigo-50/30 hover:border-indigo-300 transition text-center space-y-2 cursor-pointer"
                >
                  <input
                    ref={quickFileInputRef}
                    type="file"
                    className="hidden"
                    onChange={e => setQuickFile(e.target.files?.[0] || null)}
                  />
                  <div className="w-12 h-12 rounded-2xl bg-white border border-slate-200 text-indigo-600 flex items-center justify-center mx-auto shadow-xs">
                    {quickFile && /\.(png|jpg|jpeg|gif|webp|svg)$/i.test(quickFile.name) ? (
                      <ImageIcon className="w-6 h-6" />
                    ) : (
                      <Upload className="w-6 h-6" />
                    )}
                  </div>
                  <p className="text-xs font-bold text-slate-900">
                    {quickFile ? quickFile.name : "Click to choose any file to send directly to chat"}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    {quickFile
                      ? `${(quickFile.size / 1024).toFixed(1)} KB • Sends directly as a downloadable attachment without extra message text`
                      : "Photos, PDFs, Word Docs, Text files, ZIP archives — anything supported"}
                  </p>
                </div>

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={!quickFile || quickSending}
                    className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{quickSending ? "Uploading..." : "Send File Directly"}</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </Portal>
  );
}
