"use client";

import React, { useState, useEffect } from "react";
import {
  DEFAULT_GENRES,
  DEFAULT_PUBLISHING_FORMATS,
  DEFAULT_PUBLISHING_PLATFORMS,
  DEFAULT_BOOK_STAGE_CATEGORIES,
  DEFAULT_PUBLISHING_SERVICES,
  DEFAULT_PURCHASE_INTENT_OPTIONS,
  DEFAULT_PIPELINE_STAGES,
  BookStageCategoryItem,
  PurchaseIntentOptionItem,
  PipelineStageConfigItem,
  parseGenres,
  parsePublishingFormats,
  parsePublishingPlatforms,
  parseBookStageCategories,
  parsePublishingServices,
  parsePurchaseIntentOptions,
  parsePipelineStages,
} from "@/lib/taxonomies";
import { broadcastTaxonomiesUpdated } from "@/hooks/useTaxonomies";
import { ConfirmModal } from "@/components/common/ConfirmModal";
import { extractApiErrorMessage, getFriendlyErrorMessage, safeParseResponseJson } from "@/lib/clientError";
import {
  BookOpen,
  Plus,
  Trash2,
  Save,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  Layers,
  Sparkles,
  Briefcase,
  GitPullRequest,
  Check,
  X,
  Info,
  Globe,
  ListChecks,
  Edit2,
  CalendarDays,
  MessageSquareText,
  ShoppingCart,
} from "lucide-react";

function EditableChip({
  value,
  colorClass,
  onSave,
  onRemove,
  disabled,
}: {
  value: string;
  colorClass?: string;
  onSave: (nextValue: string) => void;
  onRemove: () => void;
  disabled?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);

  useEffect(() => {
    setDraft(value);
  }, [value]);

  if (editing) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white border border-indigo-400 shadow-2xs">
        <input
          type="text"
          value={draft}
          autoFocus
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (draft.trim()) onSave(draft.trim());
              setEditing(false);
            } else if (e.key === "Escape") {
              setDraft(value);
              setEditing(false);
            }
          }}
          className="text-xs font-medium text-slate-900 bg-transparent focus:outline-none w-36"
        />
        <button
          type="button"
          onClick={() => {
            if (draft.trim()) onSave(draft.trim());
            setEditing(false);
          }}
          className="w-4 h-4 rounded hover:bg-emerald-100 text-emerald-600 inline-flex items-center justify-center cursor-pointer"
          title="Save edit"
        >
          <Check className="w-3 h-3" />
        </button>
        <button
          type="button"
          onClick={() => {
            setDraft(value);
            setEditing(false);
          }}
          className="w-4 h-4 rounded hover:bg-slate-200 text-slate-500 inline-flex items-center justify-center cursor-pointer"
          title="Cancel edit"
        >
          <X className="w-3 h-3" />
        </button>
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium ${
        colorClass || "bg-slate-100/80 border-slate-200 text-slate-800"
      }`}
    >
      <span>{value}</span>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setEditing(true)}
        className="w-4 h-4 rounded hover:bg-slate-200/80 text-slate-400 hover:text-indigo-700 inline-flex items-center justify-center transition cursor-pointer disabled:opacity-40"
        title={`Edit ${value}`}
      >
        <Edit2 className="w-2.5 h-2.5" />
      </button>
      <button
        type="button"
        disabled={disabled}
        onClick={onRemove}
        className="w-4 h-4 rounded hover:bg-rose-100 text-slate-400 hover:text-rose-700 inline-flex items-center justify-center transition cursor-pointer disabled:opacity-40"
        title={`Remove ${value}`}
      >
        <X className="w-3 h-3" />
      </button>
    </span>
  );
}

export function LeadIntakeTaxonomiesTab({ isOwner = true }: { isOwner?: boolean }) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [genreSaving, setGenreSaving] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Taxonomies State
  const [genres, setGenres] = useState<string[]>(DEFAULT_GENRES);
  const [formats, setFormats] = useState<string[]>(DEFAULT_PUBLISHING_FORMATS);
  const [platforms, setPlatforms] = useState<string[]>(DEFAULT_PUBLISHING_PLATFORMS);
  const [bookStageCategories, setBookStageCategories] = useState<BookStageCategoryItem[]>(DEFAULT_BOOK_STAGE_CATEGORIES);
  const [services, setServices] = useState<string[]>(DEFAULT_PUBLISHING_SERVICES);
  const [purchaseIntentOptions, setPurchaseIntentOptions] = useState<PurchaseIntentOptionItem[]>(DEFAULT_PURCHASE_INTENT_OPTIONS);
  const [pipelineStages, setPipelineStages] = useState<PipelineStageConfigItem[]>(DEFAULT_PIPELINE_STAGES);

  // Add inputs state
  const [newGenreInput, setNewGenreInput] = useState("");
  const [newFormatInput, setNewFormatInput] = useState("");
  const [newPlatformInput, setNewPlatformInput] = useState("");
  const [newServiceInput, setNewServiceInput] = useState("");

  // Book Stage Category builder state
  const [newCategoryName, setNewCategoryName] = useState("");
  const [newOptionByCatId, setNewOptionByCatId] = useState<Record<string, string>>({});
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [editingCatName, setEditingCatName] = useState("");

  // Purchase Intent builder state
  const [newIntentLabel, setNewIntentLabel] = useState("");
  const [newIntentDesc, setNewIntentDesc] = useState("");
  const [newIntentRequiresDate, setNewIntentRequiresDate] = useState(false);
  const [newIntentDateLabel, setNewIntentDateLabel] = useState("Expected Purchase Date");
  const [newIntentRequiresNote, setNewIntentRequiresNote] = useState(true);
  const [newIntentNoteLabel, setNewIntentNoteLabel] = useState("Reason / Note");
  const [newIntentTone, setNewIntentTone] = useState<PurchaseIntentOptionItem["tone"]>("amber");
  const [editingIntentId, setEditingIntentId] = useState<string | null>(null);
  const [editingIntentDraft, setEditingIntentDraft] = useState<PurchaseIntentOptionItem | null>(null);

  // Pipeline Stages builder state
  const [newStageName, setNewStageName] = useState("");
  const [newStageCategory, setNewStageCategory] = useState<"active" | "snooze" | "won">("active");

  // Reset confirmation
  const [showResetConfirm, setShowResetConfirm] = useState(false);

  useEffect(() => {
    fetchSettings();
  }, []);

  const fetchSettings = async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const res = await fetch("/api/settings/chat");
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        setErrorMessage(await extractApiErrorMessage(res, "Failed to load custom taxonomies from server. Using local defaults.", data));
        return;
      }
      if (data.settings) {
        setGenres(parseGenres(data.settings.customGenres));
        setFormats(parsePublishingFormats(data.settings.customPublishingFormats));
        setPlatforms(parsePublishingPlatforms(data.settings.customPublishingPlatforms));
        setBookStageCategories(parseBookStageCategories(data.settings.customBookStageCategories));
        setServices(parsePublishingServices(data.settings.customPublishingServices));
        setPurchaseIntentOptions(parsePurchaseIntentOptions(data.settings.customPurchaseIntentOptions));
        setPipelineStages(parsePipelineStages(data.settings.customPipelineStages));
      }
      setHasUnsavedChanges(false);
    } catch (err) {
      setErrorMessage(getFriendlyErrorMessage(err, "Failed to load custom taxonomies from server. Using local defaults."));
    } finally {
      setLoading(false);
    }
  };

  const buildSnapshot = (overrideGenres?: string[]) => ({
    customGenres: JSON.stringify(overrideGenres || genres),
    customPublishingFormats: JSON.stringify(formats),
    customPublishingPlatforms: JSON.stringify(platforms),
    customBookStageCategories: JSON.stringify(bookStageCategories),
    customPublishingServices: JSON.stringify(services),
    customPurchaseIntentOptions: JSON.stringify(purchaseIntentOptions),
    customPipelineStages: JSON.stringify(pipelineStages),
  });

  const persistGenresImmediately = async (nextGenres: string[], actionNotice: string) => {
    setGenreSaving(true);
    setErrorMessage(null);

    const nextGenresJson = JSON.stringify(nextGenres);
    const fullSnapshot = buildSnapshot(nextGenres);

    try {
      broadcastTaxonomiesUpdated(fullSnapshot);
      const res = await fetch("/api/settings/chat", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customGenres: nextGenresJson }),
      });
      const data = await safeParseResponseJson(res);
      if (res.ok && data?.success) {
        setSuccessMessage(actionNotice);
        setTimeout(() => setSuccessMessage(null), 3000);
      } else {
        setErrorMessage(await extractApiErrorMessage(res, "Failed to save genre change to server.", data));
      }
    } catch (err) {
      setErrorMessage(getFriendlyErrorMessage(err, "Unable to save genres right now."));
    } finally {
      setGenreSaving(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    const snapshot = buildSnapshot();
    const payload = isOwner
      ? snapshot
      : {
          customGenres: JSON.stringify(genres),
        };

    try {
      broadcastTaxonomiesUpdated(snapshot);

      const res = await fetch("/api/settings/chat", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await safeParseResponseJson(res);
      if (res.ok && data?.success) {
        setHasUnsavedChanges(false);
        setSuccessMessage(
          isOwner
            ? "All Lead Intake options, stages, platforms, services & purchase intent rules saved!"
            : "Manuscript genres saved successfully!"
        );
        setTimeout(() => setSuccessMessage(null), 3500);
      } else {
        setErrorMessage(await extractApiErrorMessage(res, "Failed to save settings to server.", data));
      }
    } catch (err) {
      setErrorMessage(getFriendlyErrorMessage(err, "Unable to save settings right now."));
    } finally {
      setSaving(false);
    }
  };

  const handleResetToDefaults = async () => {
    setGenres(DEFAULT_GENRES);
    if (isOwner) {
      setFormats(DEFAULT_PUBLISHING_FORMATS);
      setPlatforms(DEFAULT_PUBLISHING_PLATFORMS);
      setBookStageCategories(DEFAULT_BOOK_STAGE_CATEGORIES);
      setServices(DEFAULT_PUBLISHING_SERVICES);
      setPurchaseIntentOptions(DEFAULT_PURCHASE_INTENT_OPTIONS);
      setPipelineStages(DEFAULT_PIPELINE_STAGES);
      setHasUnsavedChanges(true);
    }
    setShowResetConfirm(false);
    await persistGenresImmediately(
      DEFAULT_GENRES,
      isOwner
        ? "Genres reset immediately. Click 'Save Changes' to persist all other restored defaults."
        : "Manuscript genres restored to defaults."
    );
  };

  // Genre helpers
  const handleAddGenre = async () => {
    const trimmed = newGenreInput.trim();
    if (!trimmed) return;
    if (genres.some((g) => g.toLowerCase() === trimmed.toLowerCase())) {
      setErrorMessage(`Genre "${trimmed}" already exists in the list.`);
      return;
    }
    const nextGenres = [...genres, trimmed];
    setGenres(nextGenres);
    setNewGenreInput("");
    await persistGenresImmediately(nextGenres, `Added genre "${trimmed}" and synced across all dropdowns.`);
  };

  const handleEditGenre = async (index: number, nextValue: string) => {
    const nextGenres = genres.map((g, i) => (i === index ? nextValue : g));
    setGenres(nextGenres);
    await persistGenresImmediately(nextGenres, `Renamed genre to "${nextValue}".`);
  };

  const handleRemoveGenre = async (index: number) => {
    if (genres.length <= 1) {
      setErrorMessage("At least one manuscript genre must remain configured.");
      return;
    }
    const removed = genres[index];
    const nextGenres = genres.filter((_, i) => i !== index);
    setGenres(nextGenres);
    await persistGenresImmediately(nextGenres, `Removed genre "${removed}" and synced across all dropdowns.`);
  };

  // Format helpers
  const handleAddFormat = () => {
    const trimmed = newFormatInput.trim();
    if (!trimmed) return;
    if (formats.some((f) => f.toLowerCase() === trimmed.toLowerCase())) {
      setErrorMessage(`Format "${trimmed}" already exists.`);
      return;
    }
    setFormats([...formats, trimmed]);
    setNewFormatInput("");
    setHasUnsavedChanges(true);
    setErrorMessage(null);
  };

  // Platform helpers
  const handleAddPlatform = () => {
    const trimmed = newPlatformInput.trim();
    if (!trimmed) return;
    if (platforms.some((p) => p.toLowerCase() === trimmed.toLowerCase())) {
      setErrorMessage(`Publishing platform "${trimmed}" already exists.`);
      return;
    }
    setPlatforms([...platforms, trimmed]);
    setNewPlatformInput("");
    setHasUnsavedChanges(true);
    setErrorMessage(null);
  };

  // Service helpers
  const handleAddService = () => {
    const trimmed = newServiceInput.trim();
    if (!trimmed) return;
    if (services.some((s) => s.toLowerCase() === trimmed.toLowerCase())) {
      setErrorMessage(`Service "${trimmed}" already exists.`);
      return;
    }
    setServices([...services, trimmed]);
    setNewServiceInput("");
    setHasUnsavedChanges(true);
    setErrorMessage(null);
  };

  // Book Stage Category helpers
  const handleAddBookStageCategory = () => {
    const name = newCategoryName.trim();
    if (!name) return;
    if (bookStageCategories.some((c) => c.name.toLowerCase() === name.toLowerCase())) {
      setErrorMessage(`Category "${name}" already exists.`);
      return;
    }
    const id = `cat_${Date.now()}_${name.toLowerCase().replace(/\W+/g, "_")}`;
    setBookStageCategories([...bookStageCategories, { id, name, options: [] }]);
    setNewCategoryName("");
    setHasUnsavedChanges(true);
    setErrorMessage(null);
  };

  const handleRenameCategory = (catId: string) => {
    const next = editingCatName.trim();
    if (!next) {
      setEditingCatId(null);
      return;
    }
    setBookStageCategories((prev) => prev.map((c) => (c.id === catId ? { ...c, name: next } : c)));
    setEditingCatId(null);
    setHasUnsavedChanges(true);
  };

  const handleRemoveCategory = (catId: string) => {
    setBookStageCategories((prev) => prev.filter((c) => c.id !== catId));
    setHasUnsavedChanges(true);
  };

  const handleAddCategoryOption = (catId: string) => {
    const val = (newOptionByCatId[catId] || "").trim();
    if (!val) return;
    setBookStageCategories((prev) =>
      prev.map((c) => {
        if (c.id !== catId) return c;
        if (c.options.some((o) => o.toLowerCase() === val.toLowerCase())) return c;
        return { ...c, options: [...c.options, val] };
      })
    );
    setNewOptionByCatId((prev) => ({ ...prev, [catId]: "" }));
    setHasUnsavedChanges(true);
  };

  const handleEditCategoryOption = (catId: string, optIdx: number, nextVal: string) => {
    setBookStageCategories((prev) =>
      prev.map((c) =>
        c.id === catId
          ? { ...c, options: c.options.map((o, i) => (i === optIdx ? nextVal : o)) }
          : c
      )
    );
    setHasUnsavedChanges(true);
  };

  const handleRemoveCategoryOption = (catId: string, optIdx: number) => {
    setBookStageCategories((prev) =>
      prev.map((c) =>
        c.id === catId ? { ...c, options: c.options.filter((_, i) => i !== optIdx) } : c
      )
    );
    setHasUnsavedChanges(true);
  };

  // Purchase Intent Option helpers
  const handleAddPurchaseIntentOption = () => {
    const label = newIntentLabel.trim();
    if (!label) return;
    if (purchaseIntentOptions.some((o) => o.label.toLowerCase() === label.toLowerCase())) {
      setErrorMessage(`Purchase intent option "${label}" already exists.`);
      return;
    }
    const newOpt: PurchaseIntentOptionItem = {
      id: `intent_${Date.now()}`,
      label,
      description: newIntentDesc.trim() || undefined,
      requiresDate: newIntentRequiresDate,
      dateLabel: newIntentDateLabel.trim() || "Target Date",
      requiresNote: newIntentRequiresNote,
      noteLabel: newIntentNoteLabel.trim() || "Reason / Note",
      notePlaceholder: "Enter reason or timeline details...",
      tone: newIntentTone,
    };
    setPurchaseIntentOptions([...purchaseIntentOptions, newOpt]);
    setNewIntentLabel("");
    setNewIntentDesc("");
    setNewIntentRequiresDate(false);
    setNewIntentRequiresNote(true);
    setHasUnsavedChanges(true);
    setErrorMessage(null);
  };

  const handleSaveEditedIntent = () => {
    if (!editingIntentDraft || !editingIntentDraft.label.trim()) return;
    setPurchaseIntentOptions((prev) =>
      prev.map((o) =>
        o.id === editingIntentDraft.id
          ? { ...editingIntentDraft, label: editingIntentDraft.label.trim() }
          : o
      )
    );
    setEditingIntentId(null);
    setEditingIntentDraft(null);
    setHasUnsavedChanges(true);
  };

  const handleRemovePurchaseIntentOption = (id: string) => {
    if (purchaseIntentOptions.length <= 1) {
      setErrorMessage("At least one Purchase Intent option must remain.");
      return;
    }
    setPurchaseIntentOptions((prev) => prev.filter((o) => o.id !== id));
    setHasUnsavedChanges(true);
  };

  // Pipeline Stage helpers
  const handleAddStage = () => {
    const name = newStageName.trim();
    if (!name) return;
    if (pipelineStages.some((s) => s.id.toLowerCase() === name.toLowerCase() || s.label.toLowerCase() === name.toLowerCase())) {
      setErrorMessage(`Stage "${name}" already exists.`);
      return;
    }

    const color =
      newStageCategory === "won"
        ? "bg-emerald-50 text-emerald-700 border-emerald-200"
        : newStageCategory === "snooze"
        ? "bg-slate-100 text-slate-700 border-slate-300"
        : "bg-indigo-50 text-indigo-700 border-indigo-200";

    setPipelineStages([
      ...pipelineStages,
      {
        id: name,
        label: name,
        category: newStageCategory,
        color,
      },
    ]);
    setNewStageName("");
    setHasUnsavedChanges(true);
    setErrorMessage(null);
  };

  const handleRemoveStage = (index: number) => {
    if (pipelineStages.length <= 1) {
      setErrorMessage("At least one pipeline stage must remain configured.");
      return;
    }
    setPipelineStages(pipelineStages.filter((_, i) => i !== index));
    setHasUnsavedChanges(true);
  };

  return (
    <div className="space-y-6">
      {/* 1. Header Banner */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs sticky top-2 z-20">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-200 flex items-center justify-center text-indigo-600 shrink-0">
                <Layers className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900 tracking-tight">
                  {isOwner ? "Genres & Lead Intake Form Options" : "Manuscript Genres & Categories"}
                </h2>
                {hasUnsavedChanges && isOwner && (
                  <p className="text-[11px] font-semibold text-amber-600">
                    You have unsaved changes. Click &ldquo;Save Changes&rdquo; to publish to all reps.
                  </p>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowResetConfirm(true)}
              disabled={loading || saving || genreSaving}
              className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold border border-slate-200 transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5 text-slate-400" />
              <span>Reset Defaults</span>
            </button>

            {isOwner && (
              <button
                type="button"
                onClick={handleSave}
                disabled={loading || saving || genreSaving}
                className={`px-4 py-1.5 rounded-lg text-white text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-xs disabled:opacity-50 ${
                  hasUnsavedChanges
                    ? "bg-indigo-600 hover:bg-indigo-700 ring-2 ring-indigo-500/20"
                    : "bg-slate-900 hover:bg-black"
                }`}
              >
                {saving ? (
                  <>
                    <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    <span>Saving...</span>
                  </>
                ) : (
                  <>
                    <Save className="w-3.5 h-3.5 text-indigo-300" />
                    <span>{hasUnsavedChanges ? "Save Changes *" : "Save Changes"}</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {/* Notices */}
        {successMessage && (
          <div className="mt-4 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-semibold flex items-center gap-2 animate-in fade-in">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{successMessage}</span>
          </div>
        )}

        {errorMessage && (
          <div className="mt-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-semibold flex items-center gap-2 animate-in fade-in">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}
      </div>

      {/* 2. Manuscript Genres & Niches */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-indigo-600" />
            <h3 className="text-sm font-bold text-slate-900">Manuscript Genres &amp; Niches</h3>
          </div>
          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
            {genres.length} Active
          </span>
        </div>

        <div className="flex flex-wrap gap-2">
          {genres.map((genre, idx) => (
            <EditableChip
              key={`${genre}-${idx}`}
              value={genre}
              disabled={genreSaving}
              onSave={(val) => handleEditGenre(idx, val)}
              onRemove={() => handleRemoveGenre(idx)}
            />
          ))}
        </div>

        <div className="flex items-center gap-2 max-w-md pt-2">
          <input
            type="text"
            value={newGenreInput}
            onChange={(e) => setNewGenreInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleAddGenre();
              }
            }}
            placeholder="Add new genre (e.g. Nursing, Medical Memoir, True Crime)..."
            className="flex-1 px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-slate-900 focus:bg-white"
          />
          <button
            type="button"
            disabled={genreSaving || !newGenreInput.trim()}
            onClick={handleAddGenre}
            className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-black text-white text-xs font-bold transition flex items-center gap-1 cursor-pointer disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{genreSaving ? "Saving..." : "Add Genre"}</span>
          </button>
        </div>
      </div>

      {isOwner && (
        <>
          {/* 3. Publishing Platforms */}
          <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-indigo-600" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Publishing Platforms</h3>
                  <p className="text-[11px] text-slate-500">
                    Reps can select any number of platforms from this list inside the Add/Edit Lead form.
                  </p>
                </div>
              </div>
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                {platforms.length} Platforms
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              {platforms.map((plat, idx) => (
                <EditableChip
                  key={`${plat}-${idx}`}
                  value={plat}
                  colorClass="bg-sky-50/70 border-sky-200 text-sky-900"
                  onSave={(nextVal) => {
                    setPlatforms((prev) => prev.map((p, i) => (i === idx ? nextVal : p)));
                    setHasUnsavedChanges(true);
                  }}
                  onRemove={() => {
                    setPlatforms((prev) => prev.filter((_, i) => i !== idx));
                    setHasUnsavedChanges(true);
                  }}
                />
              ))}
            </div>

            <div className="flex items-center gap-2 max-w-md pt-2">
              <input
                type="text"
                value={newPlatformInput}
                onChange={(e) => setNewPlatformInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddPlatform();
                  }
                }}
                placeholder="Add publishing platform (e.g. Smashwords, BookBaby, Direct Shopify)..."
                className="flex-1 px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-slate-900 focus:bg-white"
              />
              <button
                type="button"
                onClick={handleAddPlatform}
                className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-black text-white text-xs font-bold transition flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Platform</span>
              </button>
            </div>
          </div>

          {/* 4. Book Stage Categories & Options */}
          <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <ListChecks className="w-4 h-4 text-indigo-600" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Book Stage Categories &amp; Selection Options</h3>
                  <p className="text-[11px] text-slate-500">
                    Create stage categories (e.g. Writing &amp; Manuscript Stage, Book Cover, Editing Status) and add selectable options inside each category.
                  </p>
                </div>
              </div>
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                {bookStageCategories.length} Categories
              </span>
            </div>

            <div className="space-y-3">
              {bookStageCategories.map((cat) => (
                <div key={cat.id} className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    {editingCatId === cat.id ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={editingCatName}
                          autoFocus
                          onChange={(e) => setEditingCatName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              handleRenameCategory(cat.id);
                            } else if (e.key === "Escape") {
                              setEditingCatId(null);
                            }
                          }}
                          className="px-2.5 py-1 text-xs font-bold bg-white border border-indigo-400 rounded-lg text-slate-900"
                        />
                        <button
                          type="button"
                          onClick={() => handleRenameCategory(cat.id)}
                          className="p-1 rounded bg-emerald-600 text-white cursor-pointer"
                          title="Save category name"
                        >
                          <Check className="w-3 h-3" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <h4 className="text-xs font-extrabold text-slate-900">{cat.name}</h4>
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-500">
                          {cat.options.length} options
                        </span>
                      </div>
                    )}

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCatId(cat.id);
                          setEditingCatName(cat.name);
                        }}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-white transition cursor-pointer"
                        title="Rename category"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveCategory(cat.id)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                        title="Delete category"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Options inside category */}
                  <div className="flex flex-wrap gap-2">
                    {cat.options.length === 0 ? (
                      <span className="text-[11px] text-slate-400 italic">No options added yet. Add options below.</span>
                    ) : (
                      cat.options.map((opt, optIdx) => (
                        <EditableChip
                          key={`${cat.id}-${optIdx}`}
                          value={opt}
                          colorClass="bg-white border-slate-200 text-slate-800"
                          onSave={(val) => handleEditCategoryOption(cat.id, optIdx, val)}
                          onRemove={() => handleRemoveCategoryOption(cat.id, optIdx)}
                        />
                      ))
                    )}
                  </div>

                  {/* Add option to this category */}
                  <div className="flex items-center gap-2 max-w-md pt-1">
                    <input
                      type="text"
                      value={newOptionByCatId[cat.id] || ""}
                      onChange={(e) =>
                        setNewOptionByCatId((prev) => ({ ...prev, [cat.id]: e.target.value }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleAddCategoryOption(cat.id);
                        }
                      }}
                      placeholder={`Add option inside "${cat.name}"...`}
                      className="flex-1 px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-slate-900"
                    />
                    <button
                      type="button"
                      onClick={() => handleAddCategoryOption(cat.id)}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-black text-white text-xs font-bold transition flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Option</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Create New Book Stage Category */}
            <div className="pt-2 border-t border-slate-100 space-y-2">
              <label className="text-xs font-semibold text-slate-700 block">Create New Stage Category:</label>
              <div className="flex items-center gap-2 max-w-md">
                <input
                  type="text"
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddBookStageCategory();
                    }
                  }}
                  placeholder="Category Name (e.g. Editing Status, Illustrations, Formatting)..."
                  className="flex-1 px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-slate-900 focus:bg-white"
                />
                <button
                  type="button"
                  onClick={handleAddBookStageCategory}
                  className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Category</span>
                </button>
              </div>
            </div>
          </div>

          {/* 5. Publishing Formats & Editions */}
          <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-indigo-600" />
                <h3 className="text-sm font-bold text-slate-900">Publishing Formats &amp; Editions</h3>
              </div>
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                {formats.length} Configured
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              {formats.map((fmt, idx) => (
                <EditableChip
                  key={`${fmt}-${idx}`}
                  value={fmt}
                  colorClass="bg-indigo-50/70 border-indigo-200/80 text-indigo-900"
                  onSave={(nextVal) => {
                    setFormats((prev) => prev.map((f, i) => (i === idx ? nextVal : f)));
                    setHasUnsavedChanges(true);
                  }}
                  onRemove={() => {
                    setFormats((prev) => prev.filter((_, i) => i !== idx));
                    setHasUnsavedChanges(true);
                  }}
                />
              ))}
            </div>

            <div className="flex items-center gap-2 max-w-md pt-2">
              <input
                type="text"
                value={newFormatInput}
                onChange={(e) => setNewFormatInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddFormat();
                  }
                }}
                placeholder="Add publishing format (e.g. Deluxe Leatherbound, Large Print)..."
                className="flex-1 px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-slate-900 focus:bg-white"
              />
              <button
                type="button"
                onClick={handleAddFormat}
                className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-black text-white text-xs font-bold transition flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </div>
          </div>

          {/* 6. Services (Add / Edit / Delete) */}
          <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Briefcase className="w-4 h-4 text-indigo-600" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Services</h3>
                  <p className="text-[11px] text-slate-500">
                    Add, edit, or delete services selectable by reps on each lead.
                  </p>
                </div>
              </div>
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                {services.length} Services
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              {services.map((svc, idx) => (
                <EditableChip
                  key={`${svc}-${idx}`}
                  value={svc}
                  onSave={(nextVal) => {
                    setServices((prev) => prev.map((s, i) => (i === idx ? nextVal : s)));
                    setHasUnsavedChanges(true);
                  }}
                  onRemove={() => {
                    setServices((prev) => prev.filter((_, i) => i !== idx));
                    setHasUnsavedChanges(true);
                  }}
                />
              ))}
            </div>

            <div className="flex items-center gap-2 max-w-md pt-2">
              <input
                type="text"
                value={newServiceInput}
                onChange={(e) => setNewServiceInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddService();
                  }
                }}
                placeholder="Add service (e.g. Audiobook Narration, Press Release Distribution)..."
                className="flex-1 px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-slate-900 focus:bg-white"
              />
              <button
                type="button"
                onClick={handleAddService}
                className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-black text-white text-xs font-bold transition flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </div>
          </div>

          {/* 7. Purchase Intent Options (Editable with Date & Note switches) */}
          <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <ShoppingCart className="w-4 h-4 text-indigo-600" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Purchase Intent Options</h3>
                  <p className="text-[11px] text-slate-500">
                    Configure Ready to Buy, Buy Later reasons, and whether each choice prompts the rep for a Date and/or Reason Note.
                  </p>
                </div>
              </div>
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                {purchaseIntentOptions.length} Options
              </span>
            </div>

            <div className="space-y-2.5">
              {purchaseIntentOptions.map((item) => {
                const isEditing = editingIntentId === item.id && editingIntentDraft;
                return (
                  <div
                    key={item.id}
                    className="p-3 rounded-xl border border-slate-200/90 bg-slate-50/50 space-y-2"
                  >
                    {isEditing && editingIntentDraft ? (
                      <div className="space-y-2.5 bg-white p-3 rounded-lg border border-indigo-200">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[10px] font-bold text-slate-600 mb-1">Option Label *</label>
                            <input
                              type="text"
                              value={editingIntentDraft.label}
                              onChange={(e) =>
                                setEditingIntentDraft({ ...editingIntentDraft, label: e.target.value })
                              }
                              className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-slate-600 mb-1">Helper Description</label>
                            <input
                              type="text"
                              value={editingIntentDraft.description || ""}
                              onChange={(e) =>
                                setEditingIntentDraft({ ...editingIntentDraft, description: e.target.value })
                              }
                              className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div className="p-2 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5">
                            <label className="flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={editingIntentDraft.requiresDate}
                                onChange={(e) =>
                                  setEditingIntentDraft({ ...editingIntentDraft, requiresDate: e.target.checked })
                                }
                              />
                              <span>Show Date Picker Field</span>
                            </label>
                            {editingIntentDraft.requiresDate && (
                              <input
                                type="text"
                                value={editingIntentDraft.dateLabel || ""}
                                onChange={(e) =>
                                  setEditingIntentDraft({ ...editingIntentDraft, dateLabel: e.target.value })
                                }
                                placeholder="Date field label..."
                                className="w-full px-2 py-1 text-[11px] bg-white border border-slate-200 rounded"
                              />
                            )}
                          </div>

                          <div className="p-2 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5">
                            <label className="flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={editingIntentDraft.requiresNote}
                                onChange={(e) =>
                                  setEditingIntentDraft({ ...editingIntentDraft, requiresNote: e.target.checked })
                                }
                              />
                              <span>Show Reason / Note Text Field</span>
                            </label>
                            {editingIntentDraft.requiresNote && (
                              <input
                                type="text"
                                value={editingIntentDraft.noteLabel || ""}
                                onChange={(e) =>
                                  setEditingIntentDraft({ ...editingIntentDraft, noteLabel: e.target.value })
                                }
                                placeholder="Note field label..."
                                className="w-full px-2 py-1 text-[11px] bg-white border border-slate-200 rounded"
                              />
                            )}
                          </div>
                        </div>

                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingIntentId(null);
                              setEditingIntentDraft(null);
                            }}
                            className="px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={handleSaveEditedIntent}
                            className="px-3 py-1 text-xs font-bold bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 cursor-pointer"
                          >
                            Update Option
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-bold text-slate-900">{item.label}</span>
                            {item.requiresDate && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                                <CalendarDays className="w-3 h-3" />
                                <span>Date Input: {item.dateLabel || "Target Date"}</span>
                              </span>
                            )}
                            {item.requiresNote && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                                <MessageSquareText className="w-3 h-3" />
                                <span>Text Note: {item.noteLabel || "Reason"}</span>
                              </span>
                            )}
                            {!item.requiresDate && !item.requiresNote && (
                              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                                Quick Select (No extra inputs)
                              </span>
                            )}
                          </div>
                          {item.description && (
                            <p className="text-[11px] text-slate-500">{item.description}</p>
                          )}
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingIntentId(item.id);
                              setEditingIntentDraft({ ...item });
                            }}
                            className="p-1.5 rounded text-slate-400 hover:text-indigo-600 hover:bg-white transition cursor-pointer"
                            title="Edit option"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemovePurchaseIntentOption(item.id)}
                            className="p-1.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                            title="Remove option"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Add Purchase Intent Option */}
            <div className="pt-3 border-t border-slate-100 space-y-2.5">
              <div className="text-xs font-semibold text-slate-700">Add New Purchase Intent Option:</div>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <div className="sm:col-span-5">
                  <input
                    type="text"
                    value={newIntentLabel}
                    onChange={(e) => setNewIntentLabel(e.target.value)}
                    placeholder="Option Title (e.g. Buy Later — Waiting Tax Refund)"
                    className="w-full px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-slate-900 focus:bg-white"
                  />
                </div>
                <div className="sm:col-span-5">
                  <input
                    type="text"
                    value={newIntentDesc}
                    onChange={(e) => setNewIntentDesc(e.target.value)}
                    placeholder="Short Description (Optional)"
                    className="w-full px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-slate-900 focus:bg-white"
                  />
                </div>
                <div className="sm:col-span-2">
                  <select
                    value={newIntentTone || "amber"}
                    onChange={(e) => setNewIntentTone(e.target.value as any)}
                    className="w-full px-2 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800"
                  >
                    <option value="emerald">Green (Ready)</option>
                    <option value="indigo">Blue (Scheduled)</option>
                    <option value="amber">Amber (Later)</option>
                    <option value="slate">Gray (Neutral)</option>
                    <option value="rose">Rose (Blocker)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                <div className="sm:col-span-5 flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5">
                  <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      checked={newIntentRequiresDate}
                      onChange={(e) => setNewIntentRequiresDate(e.target.checked)}
                    />
                    <span>Include Date Field</span>
                  </label>
                  {newIntentRequiresDate && (
                    <input
                      type="text"
                      value={newIntentDateLabel}
                      onChange={(e) => setNewIntentDateLabel(e.target.value)}
                      placeholder="Date Label"
                      className="flex-1 min-w-0 px-2 py-0.5 text-[11px] bg-white border border-slate-200 rounded"
                    />
                  )}
                </div>

                <div className="sm:col-span-5 flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5">
                  <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      checked={newIntentRequiresNote}
                      onChange={(e) => setNewIntentRequiresNote(e.target.checked)}
                    />
                    <span>Include Reason Text Field</span>
                  </label>
                  {newIntentRequiresNote && (
                    <input
                      type="text"
                      value={newIntentNoteLabel}
                      onChange={(e) => setNewIntentNoteLabel(e.target.value)}
                      placeholder="Note Label"
                      className="flex-1 min-w-0 px-2 py-0.5 text-[11px] bg-white border border-slate-200 rounded"
                    />
                  )}
                </div>

                <div className="sm:col-span-2">
                  <button
                    type="button"
                    onClick={handleAddPurchaseIntentOption}
                    className="w-full py-1.5 px-3 rounded-lg bg-slate-900 hover:bg-black text-white text-xs font-bold transition flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* 8. Pipeline Lifecycle Stages */}
          <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <GitPullRequest className="w-4 h-4 text-indigo-600" />
                <h3 className="text-sm font-bold text-slate-900">Pipeline Lifecycle Stages</h3>
              </div>
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                {pipelineStages.length} Stages
              </span>
            </div>
            <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200/80 text-[11px] text-blue-900 flex items-start gap-2">
              <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
              <span>
                <strong>System Safeguard:</strong> Each stage maps to Active Follow-up, Cold Snooze, or Closed-Won so follow-up SLAs and archival work seamlessly.
              </span>
            </div>

            <div className="space-y-2">
              {pipelineStages.map((stage, idx) => (
                <div
                  key={idx}
                  className="p-3 rounded-xl border border-slate-200/90 bg-white flex items-center justify-between gap-3 shadow-2xs"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className={`text-xs font-bold px-2.5 py-1 rounded-lg border ${stage.color || "bg-slate-50 text-slate-700 border-slate-200"}`}>
                      {stage.label}
                    </span>
                    <span className="text-[11px] text-slate-500">
                      Mapped to:{" "}
                      <strong className="text-slate-700">
                        {stage.category === "won" ? "Closed-Won" : stage.category === "snooze" ? "Drafting / Cold Snooze" : "Active Follow-up"}
                      </strong>
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveStage(idx)}
                    className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer shrink-0"
                    title="Remove stage"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <div className="pt-2 border-t border-slate-100 space-y-2">
              <div className="text-xs font-semibold text-slate-700">Add Custom Stage:</div>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <div className="sm:col-span-6">
                  <input
                    type="text"
                    value={newStageName}
                    onChange={(e) => setNewStageName(e.target.value)}
                    placeholder="Stage Label (e.g. Contract Out for Review)"
                    className="w-full px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-slate-900 focus:bg-white"
                  />
                </div>
                <div className="sm:col-span-4">
                  <select
                    value={newStageCategory}
                    onChange={(e) => setNewStageCategory(e.target.value as any)}
                    className="w-full px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-1 focus:ring-slate-900 focus:bg-white"
                  >
                    <option value="active">Active Follow-up (Follow-up SLAs apply)</option>
                    <option value="snooze">Drafting / Cold Snooze (Snoozed)</option>
                    <option value="won">Closed-Won (Converted revenue)</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <button
                    type="button"
                    onClick={handleAddStage}
                    className="w-full py-1.5 px-3 rounded-lg bg-slate-900 hover:bg-black text-white text-xs font-bold transition flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Reset Confirmation Modal */}
      <ConfirmModal
        isOpen={showResetConfirm}
        title={isOwner ? "Reset All Intake Taxonomies to Defaults?" : "Reset Manuscript Genres to Defaults?"}
        message={
          isOwner
            ? "This will restore default genres, publishing platforms, book stage categories, services, purchase intent options, formats, and pipeline stages."
            : "This will restore the default list of manuscript genres."
        }
        confirmText="Reset to Defaults"
        variant="danger"
        icon="reset"
        onConfirm={handleResetToDefaults}
        onClose={() => setShowResetConfirm(false)}
      />
    </div>
  );
}
