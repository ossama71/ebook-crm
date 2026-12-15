"use client";

import React, { useState, useEffect, useRef } from "react";
import type { Editor } from "@tiptap/react";
import { Portal } from "@/components/common/Portal";
import { extractApiErrorMessage, getFriendlyErrorMessage, safeParseResponseJson } from "@/lib/clientError";
import TipTapEmailEditor from "@/components/emails/TipTapEmailEditor";
import { CampaignCategoryItem, OutreachCampaignItem } from "@/types/radar";
import { BrandInfo } from "@/types/auth";
import { useAuth } from "@/context/AuthContext";
import type { EmailAiTone, EmailAiLength } from "@/lib/aiPrompts";
import {
  Phone,
  MessageSquare,
  Mail,
  X,
  Check,
  Loader2,
  Sparkles,
  Plus,
  Trash2,
  Paperclip,
  Save,
  FileText,
  UserCheck,
} from "lucide-react";
import {
  LEAD_MERGE_FIELD_GROUPS,
  ALL_LEAD_MERGE_FIELDS,
} from "@/utils/campaignSegmentation";

interface CreateCampaignModalProps {
  isOpen: boolean;
  onClose: () => void;
  categories: CampaignCategoryItem[];
  defaultCategoryId: string | null;
  brands: BrandInfo[];
  editingCampaign?: OutreachCampaignItem | null;
  onCreated: (campaign: OutreachCampaignItem) => void;
}

interface EmailPresetItem {
  id: string;
  label: string;
  subject: string;
  body: string;
}

interface DbEmailTemplateItem {
  id: string;
  category: string;
  title: string;
  subject: string;
  bodyHtml: string;
  defaultAttachmentsJson?: string | null;
  isSystem?: boolean;
}

interface CampaignEmailAttachment {
  name: string;
  size: string;
  type?: string;
  dataUrl?: string;
  fileUrl?: string;
  isOfficial?: boolean;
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
  sampleType: "file" | "text";
  fileUrl?: string;
  fileName?: string;
  fileSize?: string;
  fileType?: string;
  textContent?: string;
}

const TEMPLATE_CATEGORIES = [
  "Custom",
  "Campaign Preset",
  "Sales Pitches & Scope",
  "Legal & NDA",
  "Deposits & Invoicing",
  "Onboarding",
];

function stripHtml(html: string): string {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function plainTextToHtml(text: string): string {
  if (!text) return "";
  if (/<[a-z][\s\S]*>/i.test(text)) return text;
  const escaped = text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return escaped
    .split(/\n{2,}/)
    .map((block) => `<p>${block.replace(/\n/g, "<br/>")}</p>`)
    .join("");
}

const EMAIL_PRESETS: EmailPresetItem[] = [
  {
    id: "custom",
    label: "Custom Blank",
    subject: "Following up on '{{book_title}}' — {{brand_name}}",
    body: "Hello {{author_first_name}},\n\nI wanted to check in regarding '{{book_title}}' ({{genre}}).\n\nLet me know a good time to reconnect this week.\n\nBest regards,\n{{closer_persona}}\n{{brand_name}}\n{{closer_did}}",
  },
  {
    id: "manuscript",
    label: "Manuscript & Publishing Platforms Check-in",
    subject: "Publishing roadmap for '{{book_title}}' ({{publishing_platforms}})",
    body: "Hello {{author_first_name}},\n\nI reviewed your notes for '{{book_title}}' ({{genre}}) and our team has open capacity this week for {{services}}.\n\nWhether you are finalizing your manuscript or preparing distribution across {{publishing_platforms}}, reply here and I'll send over a tailored timeline.\n\nBest regards,\n{{closer_persona}}\n{{brand_name}}\n{{closer_did}}",
  },
  {
    id: "milestone",
    label: "Payment Plan & Milestone Offer",
    subject: "Flexible milestone plan ({{payment_plan_tenure}}) for '{{book_title}}'",
    body: "Hello {{author_first_name}},\n\nTo make getting started easier on '{{book_title}}', we structured your {{deal_value}} scope as a {{payment_type}} option starting at {{deposit_amount}} upfront ({{payment_plan_milestones}} over {{payment_plan_tenure}}).\n\nWould you like me to send over the updated agreement?\n\nBest regards,\n{{closer_persona}}\n{{brand_name}}",
  },
  {
    id: "revival",
    label: "Purchase Intent / Cold Revival",
    subject: "Checking back in on '{{book_title}}', {{author_first_name}}",
    body: "Hi {{author_first_name}},\n\nEarlier you noted '{{purchase_intent}}' regarding publishing '{{book_title}}' under {{brand_name}}. Are you ready to pick things back up for your timeline ({{expected_purchase_date}}), or should I check in later?\n\nJust hit reply and let me know.\n\nWarmly,\n{{closer_persona}}",
  },
];

type EmailFieldTarget = "subject" | "body";

const EMAIL_TARGET_LABELS: Record<EmailFieldTarget, string> = {
  subject: "Subject Line",
  body: "Email Body",
};

export function CreateCampaignModal({
  isOpen,
  onClose,
  categories,
  defaultCategoryId,
  brands,
  editingCampaign,
  onCreated,
}: CreateCampaignModalProps) {
  const { currentUser } = useAuth();
  const canManageTemplates = currentUser?.role === "owner" || currentUser?.role === "sales_lead";
  const canDeleteTemplates = currentUser?.role === "owner";

  const [name, setName] = useState("");
  const [channel, setChannel] = useState<"call" | "text" | "email">("call");
  const [categoryId, setCategoryId] = useState<string>("unassigned");
  const [brandId, setBrandId] = useState<string>("all");
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // ---------------- CALL CAMPAIGN OPTIONS ----------------
  const [autoAdvanceNextLead, setAutoAdvanceNextLead] = useState(true);
  const [autoPromoteOnPositiveCall, setAutoPromoteOnPositiveCall] = useState(true);

  // ---------------- TEXT / SMS CAMPAIGN OPTIONS ----------------
  const [smsExecutionMode, setSmsExecutionMode] = useState<"auto_app_handoff" | "manual_copy">(
    "auto_app_handoff"
  );
  const [smsIntervalSeconds, setSmsIntervalSeconds] = useState(15);
  const [smsMessageGapSeconds, setSmsMessageGapSeconds] = useState(3);
  const [smsMessages, setSmsMessages] = useState<string[]>([
    "Hello {{author_first_name}}",
    "This is {{closer_persona}} from {{brand_name}} regarding {{book_title}}.",
  ]);
  const [activeSmsIdx, setActiveSmsIdx] = useState(0);
  const [showPlaceholderPicker, setShowPlaceholderPicker] = useState(false);
  const [selectAllPlaceholders, setSelectAllPlaceholders] = useState(false);
  const [placeholderRows, setPlaceholderRows] = useState<string[]>([
    "{{author_first_name}}",
  ]);

  // ---------------- EMAIL CAMPAIGN OPTIONS ----------------
  const [dbTemplates, setDbTemplates] = useState<DbEmailTemplateItem[]>([]);
  const [cannedScripts, setCannedScripts] = useState<CannedScriptOption[]>([]);
  const [workSamples, setWorkSamples] = useState<WorkSampleOption[]>([]);
  const [emailPreset, setEmailPreset] = useState("preset::manuscript");
  const [showCreatePreset, setShowCreatePreset] = useState(false);
  const [newPresetName, setNewPresetName] = useState("");
  const [newTemplateCategory, setNewTemplateCategory] = useState("Custom");
  const [isSavingPreset, setIsSavingPreset] = useState(false);
  const [isDeletingPreset, setIsDeletingPreset] = useState(false);
  const [templateNotice, setTemplateNotice] = useState<string | null>(null);
  const [subject, setSubject] = useState(EMAIL_PRESETS[1].subject);
  const [body, setBody] = useState(() => plainTextToHtml(EMAIL_PRESETS[1].body));
  const [emailAttachments, setEmailAttachments] = useState<CampaignEmailAttachment[]>([]);
  const [emailMode, setEmailMode] = useState<"template" | "ai_personalized">("template");
  const [aiCampaignPurpose, setAiCampaignPurpose] = useState("");
  const [aiTone, setAiTone] = useState<EmailAiTone>("consultative");
  const [aiLength, setAiLength] = useState<EmailAiLength>("standard");
  const [activeEmailTarget, setActiveEmailTarget] = useState<EmailFieldTarget>("body");
  const emailEditorRef = useRef<Editor | null>(null);

  const loadEmailLibrary = async () => {
    try {
      const [tplRes, scrRes, wsRes] = await Promise.all([
        fetch("/api/emails/templates", { cache: "no-store" }),
        fetch("/api/scripts", { cache: "no-store" }),
        fetch("/api/work-samples", { cache: "no-store" }),
      ]);
      const tplData = await tplRes.json().catch(() => ({}));
      if (tplRes.ok && tplData.success && Array.isArray(tplData.templates)) {
        setDbTemplates(tplData.templates);
      }
      const scrData = await scrRes.json().catch(() => ({}));
      if (scrRes.ok && scrData.success && Array.isArray(scrData.scripts)) {
        setCannedScripts(scrData.scripts);
      }
      const wsData = await wsRes.json().catch(() => ({}));
      if (wsRes.ok && wsData.success && Array.isArray(wsData.categories)) {
        setWorkSamples(wsData.categories.flatMap((c: any) => c.samples || []));
      }
    } catch {}
  };

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    setTemplateNotice(null);
    setShowCreatePreset(false);
    setShowPlaceholderPicker(false);
    setActiveSmsIdx(0);
    setNewPresetName("");
    setNewTemplateCategory("Custom");
    loadEmailLibrary();

    if (editingCampaign) {
      const cfg = editingCampaign.config || {};
      setName(editingCampaign.name);
      setChannel(editingCampaign.channel);
      setCategoryId(editingCampaign.categoryId || "unassigned");
      setBrandId(editingCampaign.brandId || "all");

      // Hydrate Call config
      setAutoAdvanceNextLead(cfg.autoAdvanceNextLead !== undefined ? Boolean(cfg.autoAdvanceNextLead) : true);
      setAutoPromoteOnPositiveCall(cfg.autoPromoteOnPositiveCall !== undefined ? Boolean(cfg.autoPromoteOnPositiveCall) : true);

      // Hydrate Text config (supporting both multi-message arrays and legacy single template)
      if (cfg.smsExecutionMode === "manual_copy" || cfg.smsExecutionMode === "manual_step") {
        setSmsExecutionMode("manual_copy");
      } else {
        setSmsExecutionMode("auto_app_handoff");
      }
      setSmsIntervalSeconds(cfg.sendIntervalSeconds && editingCampaign.channel === "text" ? Number(cfg.sendIntervalSeconds) : 15);
      setSmsMessageGapSeconds(cfg.smsMessageGapSeconds !== undefined ? Number(cfg.smsMessageGapSeconds) : 3);
      if (Array.isArray(cfg.smsMessages) && cfg.smsMessages.length > 0) {
        setSmsMessages(cfg.smsMessages.map((m: unknown) => String(m || "")));
      } else if (cfg.messageTemplate) {
        setSmsMessages([String(cfg.messageTemplate)]);
      } else {
        setSmsMessages([
          "Hello {{author_first_name}}",
          "This is {{closer_persona}} from {{brand_name}} regarding {{book_title}}.",
        ]);
      }

      // Hydrate Email config (reset defaults cleanly if not set on campaign)
      setEmailPreset("preset::custom");
      setSubject(typeof cfg.subject === "string" ? cfg.subject : "");
      setBody(typeof cfg.body === "string" ? plainTextToHtml(cfg.body) : "");
      setEmailAttachments(Array.isArray(cfg.attachments) ? cfg.attachments : []);
      setEmailMode(cfg.emailMode === "ai_personalized" ? "ai_personalized" : "template");
      setAiCampaignPurpose(typeof cfg.aiPurpose === "string" ? cfg.aiPurpose : "");
      setAiTone((cfg.aiTone as EmailAiTone) || "consultative");
      setAiLength((cfg.aiLength as EmailAiLength) || "standard");
    } else {
      setName("");
      setChannel("call");
      setCategoryId(defaultCategoryId || "unassigned");
      setBrandId("all");
      setAutoAdvanceNextLead(true);
      setAutoPromoteOnPositiveCall(true);
      setSmsExecutionMode("auto_app_handoff");
      setSmsIntervalSeconds(15);
      setSmsMessageGapSeconds(3);
      setSmsMessages([
        "Hello {{author_first_name}}",
        "This is {{closer_persona}} from {{brand_name}} regarding {{book_title}}.",
      ]);
      setActiveSmsIdx(0);
      setShowPlaceholderPicker(false);
      setSelectAllPlaceholders(false);
      setPlaceholderRows(["{{author_first_name}}"]);
      setActiveEmailTarget("body");
      setEmailPreset("preset::manuscript");
      setSubject(EMAIL_PRESETS[1].subject);
      setBody(plainTextToHtml(EMAIL_PRESETS[1].body));
      setEmailAttachments([]);
      setEmailMode("template");
      setAiCampaignPurpose("");
      setAiTone("consultative");
      setAiLength("standard");
    }
  }, [isOpen, defaultCategoryId, editingCampaign]);

  if (!isOpen) return null;

  const appendSnippet = (prev: string, snippet: string) =>
    `${prev}${prev && !prev.endsWith(" ") && !prev.endsWith("\n") ? " " : ""}${snippet}`;

  const insertIntoEmailTarget = (snippet: string, target: EmailFieldTarget = activeEmailTarget) => {
    if (target === "subject") {
      setSubject((p) => appendSnippet(p, snippet));
      return;
    }
    if (target === "body") {
      if (emailEditorRef.current) {
        const htmlSnippet = snippet.includes("\n")
          ? snippet.replace(/\n/g, "<br/>")
          : snippet;
        emailEditorRef.current.chain().focus().insertContent(`${htmlSnippet} `).run();
      } else {
        setBody((p) => appendSnippet(p, snippet));
      }
    }
  };

  const readFilesAsAttachments = async (files: FileList | null): Promise<CampaignEmailAttachment[]> => {
    if (!files || files.length === 0) return [];
    const out: CampaignEmailAttachment[] = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      if (f.size > 8 * 1024 * 1024) {
        setErrorMsg(`${f.name} exceeds 8 MB attachment limit.`);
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

  const insertIntoSmsMessage = (textSnippet: string, msgIdx = activeSmsIdx) => {
    setSmsMessages((prev) => {
      const next = [...prev];
      const safeIdx = Math.min(Math.max(0, msgIdx), next.length - 1);
      next[safeIdx] = appendSnippet(next[safeIdx] || "", textSnippet);
      return next;
    });
  };

  const buildSelectedPlaceholderSnippet = () => {
    if (selectAllPlaceholders) {
      return ALL_LEAD_MERGE_FIELDS.map((f) => `${f.label}: ${f.token}`).join("\n");
    }
    const uniqueTokens = Array.from(new Set(placeholderRows.filter(Boolean)));
    return uniqueTokens.join(" ");
  };

  const renderPlaceholderPicker = (
    targetLabel: string,
    onUseSingle: (token: string) => void,
    onInsertAllSelected: (snippet: string) => void
  ) => (
    <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-2.5 shadow-2xs">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="text-[11px] font-bold text-slate-700">
          Insert Lead Attributes into {targetLabel}
        </span>
        <label className="flex items-center gap-1.5 text-[11px] font-bold text-indigo-700 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={selectAllPlaceholders}
            onChange={(e) => setSelectAllPlaceholders(e.target.checked)}
          />
          <span>Select Everything (All Lead Fields)</span>
        </label>
      </div>

      {!selectAllPlaceholders && (
        <div className="space-y-1.5">
          {placeholderRows.map((selectedToken, rIdx) => (
            <div key={rIdx} className="flex items-center gap-1.5">
              <select
                value={selectedToken}
                onChange={(e) => {
                  const val = e.target.value;
                  setPlaceholderRows((prev) =>
                    prev.map((item, idx) => (idx === rIdx ? val : item))
                  );
                }}
                className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
              >
                {LEAD_MERGE_FIELD_GROUPS.map((grp) => (
                  <optgroup key={grp.group} label={grp.group}>
                    {grp.fields.map((f) => (
                      <option key={f.token} value={f.token}>
                        {f.label} — {f.token}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>

              <button
                type="button"
                onClick={() => onUseSingle(selectedToken)}
                className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-bold cursor-pointer shrink-0"
              >
                Use
              </button>

              {placeholderRows.length > 1 && (
                <button
                  type="button"
                  onClick={() =>
                    setPlaceholderRows((prev) => prev.filter((_, idx) => idx !== rIdx))
                  }
                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                  title="Remove selector"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center justify-between gap-2 pt-1">
        {!selectAllPlaceholders ? (
          <button
            type="button"
            onClick={() => setPlaceholderRows((prev) => [...prev, "{{genre}}"])}
            className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3 h-3" />
            <span>Add Another Field</span>
          </button>
        ) : (
          <span className="text-[11px] text-slate-500">
            Will insert all {ALL_LEAD_MERGE_FIELDS.length} lead, book, deal &amp; pipeline fields.
          </span>
        )}

        <button
          type="button"
          onClick={() => {
            const snippet = buildSelectedPlaceholderSnippet();
            if (snippet) onInsertAllSelected(snippet);
            setShowPlaceholderPicker(false);
          }}
          className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold cursor-pointer"
        >
          {selectAllPlaceholders
            ? `Insert All into ${targetLabel}`
            : placeholderRows.length > 1
            ? `Insert All Selected (${placeholderRows.length})`
            : `Insert into ${targetLabel}`}
        </button>
      </div>
    </div>
  );

  const selectedDbTemplateId = emailPreset.startsWith("tpl::") ? emailPreset.slice(5) : null;
  const selectedDbTemplate = selectedDbTemplateId
    ? dbTemplates.find((t) => t.id === selectedDbTemplateId) || null
    : null;
  const systemTemplates = dbTemplates.filter((t) => t.isSystem);
  const customTemplates = dbTemplates.filter((t) => !t.isSystem);

  const selectedBrandName =
    (brandId !== "all" ? brands.find((b) => b.id === brandId)?.name : undefined) ||
    brands[0]?.name ||
    "Sales Desk";

  const showTempNotice = (msg: string) => {
    setTemplateNotice(msg);
    setTimeout(() => setTemplateNotice((cur) => (cur === msg ? null : cur)), 3000);
  };

  const handlePresetChange = (value: string) => {
    setEmailPreset(value);
    setErrorMsg(null);
    if (value.startsWith("preset::")) {
      const pid = value.slice(8);
      const p = EMAIL_PRESETS.find((x) => x.id === pid);
      if (p) {
        setSubject(p.subject);
        setBody(plainTextToHtml(p.body));
        setEmailAttachments([]);
      }
      return;
    }
    if (value.startsWith("tpl::")) {
      const tid = value.slice(5);
      const tpl = dbTemplates.find((t) => t.id === tid);
      if (tpl) {
        setSubject(tpl.subject);
        setBody(plainTextToHtml(tpl.bodyHtml));
        let parsedAtt: CampaignEmailAttachment[] = [];
        if (tpl.defaultAttachmentsJson) {
          try {
            const arr = JSON.parse(tpl.defaultAttachmentsJson);
            if (Array.isArray(arr)) parsedAtt = arr;
          } catch {}
        }
        setEmailAttachments(parsedAtt);
      }
    }
  };

  const handleInsertLibraryItem = (compositeValue: string) => {
    if (!compositeValue) return;
    const [kind, itemId] = compositeValue.split("::");
    if (kind === "script") {
      const sc = cannedScripts.find((s) => s.id === itemId);
      if (sc) {
        const htmlSnippet = `<p>${sc.content.replace(/\n/g, "<br/>")}</p>`;
        if (emailEditorRef.current) {
          emailEditorRef.current.chain().focus().insertContent(htmlSnippet).run();
        } else {
          setBody((prev) => `${prev}${htmlSnippet}`);
        }
        showTempNotice(`Inserted script "${sc.title}"`);
      }
      return;
    }
    if (kind === "sample") {
      const sm = workSamples.find((w) => w.id === itemId);
      if (!sm) return;
      if (sm.sampleType === "text" && sm.textContent) {
        const htmlSnippet = `<p>${sm.textContent.replace(/\n/g, "<br/>")}</p>`;
        if (emailEditorRef.current) {
          emailEditorRef.current.chain().focus().insertContent(htmlSnippet).run();
        } else {
          setBody((prev) => `${prev}${htmlSnippet}`);
        }
        showTempNotice(`Inserted work sample "${sm.title}"`);
      } else {
        setEmailAttachments((prev) => [
          ...prev,
          {
            name: sm.fileName || sm.title,
            size: sm.fileSize || "File",
            type: sm.fileType,
            fileUrl: sm.fileUrl,
            isOfficial: true,
          },
        ]);
        showTempNotice(`Attached "${sm.fileName || sm.title}"`);
      }
    }
  };

  const handleSavePreset = async () => {
    if (!newPresetName.trim()) {
      setErrorMsg("Please enter a template name");
      return;
    }
    if (!subject.trim() || !stripHtml(body)) {
      setErrorMsg("Subject and Email Body are required to create a template");
      return;
    }
    setIsSavingPreset(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/emails/templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category: newTemplateCategory || "Custom",
          title: newPresetName.trim(),
          subject: subject.trim(),
          bodyHtml: body,
          defaultAttachmentsJson:
            emailAttachments.length > 0 ? JSON.stringify(emailAttachments) : null,
        }),
      });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success || !data?.template) {
        setErrorMsg(await extractApiErrorMessage(res, "Failed to save template.", data));
        return;
      }
      setDbTemplates((prev) => [...prev, data.template]);
      setEmailPreset(`tpl::${data.template.id}`);
      setShowCreatePreset(false);
      setNewPresetName("");
      showTempNotice(`Created template "${data.template.title}"`);
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err, "Unable to save template."));
    } finally {
      setIsSavingPreset(false);
    }
  };

  const handleUpdateSelectedTemplate = async () => {
    if (!selectedDbTemplate || selectedDbTemplate.isSystem) return;
    if (!subject.trim() || !stripHtml(body)) {
      setErrorMsg("Subject and Email Body cannot be empty when saving template");
      return;
    }
    setIsSavingPreset(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/emails/templates", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: selectedDbTemplate.id,
          category: selectedDbTemplate.category,
          title: selectedDbTemplate.title,
          subject: subject.trim(),
          bodyHtml: body,
          defaultAttachmentsJson:
            emailAttachments.length > 0 ? JSON.stringify(emailAttachments) : null,
        }),
      });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success || !data?.template) {
        setErrorMsg(await extractApiErrorMessage(res, "Failed to update template.", data));
        return;
      }
      setDbTemplates((prev) =>
        prev.map((t) => (t.id === data.template.id ? data.template : t))
      );
      showTempNotice(`Saved changes to "${data.template.title}"`);
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err, "Unable to update template."));
    } finally {
      setIsSavingPreset(false);
    }
  };

  const handleDeleteCustomPreset = async (templateId: string) => {
    if (isDeletingPreset) return;
    setIsDeletingPreset(true);
    try {
      const res = await fetch(`/api/emails/templates?id=${encodeURIComponent(templateId)}`, {
        method: "DELETE",
      });
      const data = await safeParseResponseJson(res);
      if (res.ok && data?.success) {
        setDbTemplates((prev) => prev.filter((t) => t.id !== templateId));
        setEmailPreset("preset::custom");
        showTempNotice("Template deleted");
      } else {
        setErrorMsg(await extractApiErrorMessage(res, "Failed to delete template.", data));
      }
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err, "Unable to delete template."));
    } finally {
      setIsDeletingPreset(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setErrorMsg("Please enter a campaign name");
      return;
    }

    const cleanedSmsMessages = smsMessages.map((m) => m.trim()).filter(Boolean);
    if (channel === "text" && cleanedSmsMessages.length === 0) {
      setErrorMsg("Please enter at least one SMS text message");
      return;
    }

    if (channel === "email" && emailMode === "template" && (!subject.trim() || !stripHtml(body))) {
      setErrorMsg("Please enter both a Subject Line and Email Body for your template");
      return;
    }

    if (channel === "email" && emailMode === "ai_personalized" && !aiCampaignPurpose.trim()) {
      setErrorMsg("Tell AI what you want to convey to the leads in this campaign");
      return;
    }

    const config =
      channel === "call"
        ? {
            dialLaunchMode: "tel_and_copy",
            enableTzWindow: false,
            autoAdvanceNextLead,
            autoPromoteOnPositiveCall,
          }
        : channel === "text"
        ? {
            messagingProvider: "sms",
            smsExecutionMode,
            sendIntervalSeconds: Math.max(2, Number(smsIntervalSeconds) || 15),
            smsMessageGapSeconds: Math.max(1, Number(smsMessageGapSeconds) || 3),
            smsMessages: cleanedSmsMessages,
            messageTemplate: cleanedSmsMessages[0] || "",
          }
        : emailMode === "ai_personalized"
        ? {
            emailMode: "ai_personalized",
            aiPersonalize: true,
            aiPurpose: aiCampaignPurpose.trim(),
            aiTone,
            aiLength,
            attachments: emailAttachments.length > 0 ? emailAttachments : undefined,
          }
        : {
            emailMode: "template",
            subject,
            body,
            attachments: emailAttachments.length > 0 ? emailAttachments : undefined,
          };

    setIsSaving(true);
    setErrorMsg(null);
    try {
      const url = editingCampaign ? `/api/campaigns/${editingCampaign.id}` : "/api/campaigns";
      const method = editingCampaign ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          channel,
          categoryId: categoryId === "unassigned" ? null : categoryId,
          brandId: brandId === "all" ? null : brandId,
          config,
        }),
      });
      const data = await safeParseResponseJson(res);
      if (!res.ok || !data?.success) {
        setErrorMsg(await extractApiErrorMessage(res, "Failed to save campaign.", data));
        return;
      }
      onCreated(data.campaign);
      onClose();
    } catch (err) {
      setErrorMsg(getFriendlyErrorMessage(err, "Unable to save campaign right now."));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Portal>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/50 backdrop-blur-xs animate-in fade-in">
        <div className={`bg-white rounded-2xl border border-slate-200 shadow-2xl w-full flex flex-col text-left animate-in zoom-in-95 max-h-[92vh] overflow-hidden ${channel === "email" ? "max-w-4xl" : "max-w-3xl"}`}>
          {/* Header */}
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-white shrink-0">
            <h3 className="text-sm font-bold text-slate-900">
              {editingCampaign ? `Edit Campaign — ${editingCampaign.name}` : "Create Multi-Channel Campaign"}
            </h3>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-4 text-xs chat-scrollbar">
            {errorMsg && (
              <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold">
                {errorMsg}
              </div>
            )}

            {/* Channel Selector */}
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: "call", label: "Call Campaign", icon: Phone },
                { id: "text", label: "Text / SMS", icon: MessageSquare },
                { id: "email", label: "Email Campaign", icon: Mail },
              ].map((ch) => {
                const Icon = ch.icon;
                const active = channel === ch.id;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    disabled={Boolean(editingCampaign)}
                    onClick={() => setChannel(ch.id as any)}
                    className={`p-3 rounded-xl border font-bold flex items-center justify-center gap-2 transition cursor-pointer disabled:cursor-not-allowed ${
                      active
                        ? "bg-slate-900 text-white border-slate-900 shadow-2xs"
                        : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{ch.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Base Targeting & Approaching Brand Row (All Channels) */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Campaign Name *</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Q4 Manuscript Outreach"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-900 focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Target Category *</label>
                <select
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
                >
                  <option value="unassigned">Unassigned</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.leadCount ?? 0} leads)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Approaching Brand</label>
                <select
                  value={brandId}
                  onChange={(e) => setBrandId(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
                >
                  <option value="all">Default (Lead&apos;s Assigned Brand)</option>
                  {brands.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* ---------------- CALL CAMPAIGN OPTIONS (MINIMALIST) ---------------- */}
            {channel === "call" && (
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <p className="text-[11px] text-slate-600 font-medium">
                  Category leads are queued in order with a clean dialer workspace showing full lead details and one-click outcome logging after every call.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-0.5">
                  <label className="flex items-center gap-2 p-2.5 rounded-lg bg-white border border-slate-200 font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoAdvanceNextLead}
                      onChange={(e) => setAutoAdvanceNextLead(e.target.checked)}
                    />
                    <span>Auto-advance to next lead after logging</span>
                  </label>
                  <label className="flex items-center gap-2 p-2.5 rounded-lg bg-white border border-slate-200 font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoPromoteOnPositiveCall}
                      onChange={(e) => setAutoPromoteOnPositiveCall(e.target.checked)}
                    />
                    <span>Auto-select Move to Follow-ups on Positive Call</span>
                  </label>
                </div>
              </div>
            )}

            {/* ---------------- TEXT / SMS CAMPAIGN OPTIONS ---------------- */}
            {channel === "text" && (
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3.5">
                {/* Sending Workflow & Timing Intervals */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Sending Workflow</label>
                    <select
                      value={smsExecutionMode}
                      onChange={(e) => setSmsExecutionMode(e.target.value as any)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800 cursor-pointer"
                    >
                      <option value="auto_app_handoff">Auto via PC SMS App (Timed)</option>
                      <option value="manual_copy">Manual Copy &amp; Send</option>
                    </select>
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      Gap Between Messages (sec)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={300}
                      value={smsMessageGapSeconds}
                      onChange={(e) => setSmsMessageGapSeconds(Math.max(1, Number(e.target.value) || 1))}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      Gap Between Leads (sec)
                    </label>
                    <input
                      type="number"
                      min={2}
                      max={3600}
                      value={smsIntervalSeconds}
                      onChange={(e) => setSmsIntervalSeconds(Math.max(2, Number(e.target.value) || 2))}
                      className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-900"
                    />
                  </div>
                </div>

                {/* Multi-Message Composer Header + Minimalistic Add Placeholder Button */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-bold text-slate-800">
                      Text Sequence ({smsMessages.length} {smsMessages.length === 1 ? "message" : "messages"} per lead)
                    </span>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setShowPlaceholderPicker((v) => !v)}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold flex items-center gap-1 cursor-pointer transition ${
                          showPlaceholderPicker
                            ? "bg-slate-900 text-white border-slate-900"
                            : "bg-white text-slate-700 border-slate-200 hover:bg-slate-100"
                        }`}
                      >
                        <Plus className="w-3 h-3" />
                        <span>Add Placeholder</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setSmsMessages((prev) => [...prev, ""]);
                          setActiveSmsIdx(smsMessages.length);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-800 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3 h-3 text-sky-600" />
                        <span>Add Text</span>
                      </button>
                    </div>
                  </div>

                  {/* Minimalistic On-Demand Lead Attribute Placeholder Picker */}
                  {showPlaceholderPicker &&
                    renderPlaceholderPicker(
                      `Text #${Math.min(activeSmsIdx, smsMessages.length - 1) + 1}`,
                      (token) => insertIntoSmsMessage(token),
                      (snippet) => insertIntoSmsMessage(snippet)
                    )}

                  {/* Sequential Message Inputs */}
                  <div className="space-y-2">
                    {smsMessages.map((msg, idx) => (
                      <div
                        key={idx}
                        className={`p-2.5 rounded-xl border bg-white transition ${
                          activeSmsIdx === idx
                            ? "border-slate-400 ring-1 ring-slate-200"
                            : "border-slate-200"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="text-[11px] font-bold text-slate-700">
                            Text #{idx + 1}
                            {idx > 0 && (
                              <span className="ml-1.5 font-normal text-slate-400">
                                (+{smsMessageGapSeconds}s after Text #{idx})
                              </span>
                            )}
                          </span>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[10px] text-slate-400">
                              {msg.length} chars
                            </span>
                            {smsMessages.length > 1 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setSmsMessages((prev) => prev.filter((_, i) => i !== idx));
                                  setActiveSmsIdx((cur) => (cur >= idx ? Math.max(0, cur - 1) : cur));
                                }}
                                className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                title={`Remove Text #${idx + 1}`}
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>
                        <textarea
                          rows={2}
                          value={msg}
                          onFocus={() => setActiveSmsIdx(idx)}
                          onChange={(e) => {
                            const val = e.target.value;
                            setSmsMessages((prev) => prev.map((m, i) => (i === idx ? val : m)));
                          }}
                          placeholder={`Write Text #${idx + 1}...`}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none text-xs text-slate-900"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* ---------------- EMAIL CAMPAIGN OPTIONS ---------------- */}
            {channel === "email" && (
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-4">
                {/* 2-Option Mode Switcher: Templates vs AI Personalization */}
                <div className="space-y-1.5">
                  <label className="font-bold text-slate-700 block">
                    How should emails be written for this campaign?
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setEmailMode("template");
                        setErrorMsg(null);
                      }}
                      className={`p-3 rounded-xl border text-left transition cursor-pointer flex items-start gap-2.5 ${
                        emailMode === "template"
                          ? "border-slate-900 bg-white shadow-xs ring-1 ring-slate-900/10"
                          : "border-slate-200 bg-white/60 hover:bg-white text-slate-600"
                      }`}
                    >
                      <div
                        className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                          emailMode === "template"
                            ? "bg-slate-900 text-white"
                            : "bg-slate-100 text-slate-500"
                        }`}
                      >
                        <FileText className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="font-bold text-xs text-slate-900">
                          Email Templates (Placeholders)
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                          Choose or write a fixed template using CRM {"{{merge_tags}}"} for consistent broadcast copy.
                        </p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setEmailMode("ai_personalized");
                        setErrorMsg(null);
                      }}
                      className={`p-3 rounded-xl border text-left transition cursor-pointer flex items-start gap-2.5 ${
                        emailMode === "ai_personalized"
                          ? "border-indigo-600 bg-white shadow-xs ring-1 ring-indigo-600/15"
                          : "border-slate-200 bg-white/60 hover:bg-white text-slate-600"
                      }`}
                    >
                      <div
                        className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                          emailMode === "ai_personalized"
                            ? "bg-indigo-600 text-white"
                            : "bg-indigo-50 text-indigo-600"
                        }`}
                      >
                        <Sparkles className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="font-bold text-xs text-slate-900">
                          AI Personalization (1-to-1 Writer)
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                          AI reads every lead&apos;s dossier &amp; transcripts, drafts unique emails, and lets you review each one before sending.
                        </p>
                      </div>
                    </button>
                  </div>
                </div>

                {emailMode === "template" ? (
                  <div className="space-y-3 pt-1 border-t border-slate-200/80">
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <label className="font-bold text-slate-700 flex items-center gap-1.5">
                          <FileText className="w-3.5 h-3.5 text-slate-600" />
                          <span>Email Template / Preset</span>
                        </label>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {templateNotice && (
                            <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-bold">
                              {templateNotice}
                            </span>
                          )}
                          {selectedDbTemplate && !selectedDbTemplate.isSystem && canManageTemplates && (
                            <>
                              <button
                                type="button"
                                disabled={isSavingPreset}
                                onClick={handleUpdateSelectedTemplate}
                                className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-[11px] font-bold cursor-pointer flex items-center gap-1 disabled:opacity-50"
                                title="Save current Subject, Body & Attachments to the selected template"
                              >
                                <Save className="w-3 h-3" />
                                <span>Save Template</span>
                              </button>
                              {canDeleteTemplates && (
                                <button
                                  type="button"
                                  disabled={isDeletingPreset}
                                  onClick={() => handleDeleteCustomPreset(selectedDbTemplate.id)}
                                  className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[11px] font-bold cursor-pointer flex items-center gap-1 disabled:opacity-60 disabled:cursor-wait"
                                  title="Delete selected template"
                                >
                                  {isDeletingPreset ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <Trash2 className="w-3 h-3" />
                                  )}
                                  <span>{isDeletingPreset ? "Deleting..." : "Delete"}</span>
                                </button>
                              )}
                            </>
                          )}
                          {canManageTemplates && (
                            <button
                              type="button"
                              onClick={() => {
                                setShowCreatePreset((v) => !v);
                                setNewPresetName("");
                              }}
                              className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-700 text-[11px] font-bold cursor-pointer flex items-center gap-1"
                              title="Create and save a new reusable email template"
                            >
                              <Plus className="w-3 h-3" />
                              <span>Create Template</span>
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <select
                          value={emailPreset}
                          onChange={(e) => handlePresetChange(e.target.value)}
                          className="w-full px-2.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800 cursor-pointer"
                        >
                          <optgroup label="Default Campaign Presets">
                            {EMAIL_PRESETS.map((p) => (
                              <option key={p.id} value={`preset::${p.id}`}>
                                {p.label}
                              </option>
                            ))}
                          </optgroup>
                          {customTemplates.length > 0 && (
                            <optgroup label="Saved Templates">
                              {customTemplates.map((t) => (
                                <option key={t.id} value={`tpl::${t.id}`}>
                                  [{t.category}] {t.title}
                                </option>
                              ))}
                            </optgroup>
                          )}
                          {systemTemplates.length > 0 && (
                            <optgroup label="System Email Templates">
                              {systemTemplates.map((t) => (
                                <option key={t.id} value={`tpl::${t.id}`}>
                                  [{t.category}] {t.title}
                                </option>
                              ))}
                            </optgroup>
                          )}
                        </select>

                        {(cannedScripts.length > 0 || workSamples.length > 0) && (
                          <select
                            defaultValue=""
                            onChange={(e) => {
                              if (e.target.value) {
                                handleInsertLibraryItem(e.target.value);
                                e.target.value = "";
                              }
                            }}
                            className="w-full px-2.5 py-2 rounded-lg border border-indigo-200 bg-indigo-50/70 text-xs font-semibold text-indigo-800 cursor-pointer"
                          >
                            <option value="">Insert Script or Portfolio Sample...</option>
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
                                    {w.title} ({w.sampleType === "text" ? "Text" : w.fileSize || "File"})
                                  </option>
                                ))}
                              </optgroup>
                            )}
                          </select>
                        )}
                      </div>
                    </div>

                    {showCreatePreset && (
                      <div className="p-2.5 rounded-xl bg-white border border-indigo-200 flex flex-wrap items-center gap-2">
                        <select
                          value={newTemplateCategory}
                          onChange={(e) => setNewTemplateCategory(e.target.value)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
                        >
                          {TEMPLATE_CATEGORIES.map((cat) => (
                            <option key={cat} value={cat}>
                              {cat}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          value={newPresetName}
                          onChange={(e) => setNewPresetName(e.target.value)}
                          placeholder="New template name (saves Subject, Body & Attachments)..."
                          className="flex-1 min-w-[200px] px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-900 focus:bg-white focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={isSavingPreset}
                          onClick={handleSavePreset}
                          className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                        >
                          {isSavingPreset ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3 text-emerald-400" />}
                          <span>Save New Template</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowCreatePreset(false)}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    )}

                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <label className="font-bold text-slate-700">Subject Line *</label>
                        <button
                          type="button"
                          onClick={() => setShowPlaceholderPicker((v) => !v)}
                          className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold flex items-center gap-1 cursor-pointer transition ${
                            showPlaceholderPicker
                              ? "bg-slate-900 text-white border-slate-900"
                              : "bg-white text-slate-700 border-slate-200 hover:bg-slate-100"
                          }`}
                        >
                          <Plus className="w-3 h-3" />
                          <span>Add Placeholder</span>
                        </button>
                      </div>
                      <input
                        type="text"
                        required
                        value={subject}
                        onFocus={() => setActiveEmailTarget("subject")}
                        onChange={(e) => setSubject(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-900"
                      />
                    </div>

                    {showPlaceholderPicker &&
                      renderPlaceholderPicker(
                        EMAIL_TARGET_LABELS[activeEmailTarget],
                        (token) => insertIntoEmailTarget(token),
                        (snippet) => insertIntoEmailTarget(snippet)
                      )}

                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <label className="font-bold text-slate-700">Email Body *</label>
                        <span className="text-[10px] text-slate-500">
                          Click Subject or Body then use <strong>+ Add Placeholder</strong> to insert lead fields.
                        </span>
                      </div>

                      <TipTapEmailEditor
                        content={body}
                        onChange={setBody}
                        placeholder="Write your campaign email template here..."
                        minHeight="240px"
                        brandName={selectedBrandName}
                        brands={brands}
                        onEditorReady={(ed) => {
                          emailEditorRef.current = ed;
                        }}
                        onFocus={() => setActiveEmailTarget("body")}
                      />
                    </div>
                  </div>
                ) : (
                  /* AI PERSONALIZED CAMPAIGN MODE (No templates or placeholders shown) */
                  <div className="space-y-3 pt-1 border-t border-slate-200/80">
                    <div className="px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-[11px] flex items-center justify-between gap-2 flex-wrap">
                      <span className="flex items-center gap-1.5 font-semibold">
                        <UserCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        <span>
                          <strong>Personalization from Lead Data: Always ON</strong> — AI reads each lead&apos;s profile, books, pasted call transcripts, SMS conversations &amp; chat summaries.
                        </span>
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <label className="font-bold text-slate-800">
                          What do you want to convey to these leads? *
                        </label>
                        <span className="text-[10px] text-slate-500">
                          AI uses this brief to craft a unique email for each lead
                        </span>
                      </div>
                      <textarea
                        rows={4}
                        required
                        value={aiCampaignPurpose}
                        onChange={(e) => setAiCampaignPurpose(e.target.value)}
                        placeholder="e.g., Re-engage leads who enquired earlier this month. Reference what we discussed about their book or budget, offer flexible 2-milestone payment options, and invite them to reply or schedule a quick 10-minute call."
                        className="w-full px-3 py-2.5 rounded-lg border border-indigo-200 bg-white text-xs text-slate-900 focus:outline-none focus:border-indigo-500"
                      />
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {[
                          {
                            label: "+ Re-engage quiet leads",
                            text: "Warmly check back in with authors who went quiet after our earlier conversation, reference their book naturally, and invite them to reply if ready.",
                          },
                          {
                            label: "+ Flexible payment plan",
                            text: "Follow up on their pricing hesitation, highlight flexible milestone split payments so they can start without full upfront cost, and invite a quick call.",
                          },
                          {
                            label: "+ Launch & distribution push",
                            text: "Invite interested authors to review our complete editing, cover design, and global distribution roadmap and reply for tailored timelines.",
                          },
                        ].map((chip) => (
                          <button
                            key={chip.label}
                            type="button"
                            onClick={() => setAiCampaignPurpose(chip.text)}
                            className="px-2 py-0.5 rounded-md bg-white hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 text-[10px] font-semibold text-slate-600 hover:text-indigo-800 cursor-pointer"
                          >
                            {chip.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 pt-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] font-bold text-slate-600">Tone:</span>
                        <select
                          value={aiTone}
                          onChange={(e) => setAiTone(e.target.value as EmailAiTone)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800 cursor-pointer"
                        >
                          <option value="consultative">Consultative</option>
                          <option value="warm">Warm &amp; Friendly</option>
                          <option value="direct">Direct &amp; Crisp</option>
                          <option value="executive">Executive / Formal</option>
                        </select>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] font-bold text-slate-600">Length:</span>
                        <select
                          value={aiLength}
                          onChange={(e) => setAiLength(e.target.value as EmailAiLength)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800 cursor-pointer"
                        >
                          <option value="short">Short (~80w)</option>
                          <option value="standard">Standard (~140w)</option>
                          <option value="detailed">Detailed (~220w)</option>
                        </select>
                      </div>
                    </div>

                    <div className="p-2.5 rounded-lg bg-indigo-50/70 border border-indigo-200 text-[11px] text-indigo-900">
                      <strong>Review-Before-Send Queue:</strong> When you run this campaign, AI generates each lead&apos;s personalized email so you can step through them (<strong>Previous / Next</strong>), edit wording if needed, and then click <strong>Send</strong>.
                    </div>
                  </div>
                )}

                {/* Shared Attachments Bar (Available in Both Modes) */}
                {emailAttachments.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {emailAttachments.map((att, idx) => (
                      <span
                        key={idx}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700"
                      >
                        <Paperclip className="w-3.5 h-3.5 text-slate-400" />
                        <span>{att.name}</span>
                        <span className="text-[10px] text-slate-400 font-mono">({att.size})</span>
                        <button
                          type="button"
                          onClick={() =>
                            setEmailAttachments((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="text-slate-400 hover:text-rose-600 cursor-pointer"
                          title="Remove attachment"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 pt-1 flex-wrap">
                  <label className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                    <Paperclip className="w-3.5 h-3.5 text-slate-500" />
                    <span>Attach File</span>
                    <input
                      type="file"
                      multiple
                      className="hidden"
                      onChange={async (e) => {
                        const added = await readFilesAsAttachments(e.target.files);
                        if (added.length) setEmailAttachments((prev) => [...prev, ...added]);
                        e.target.value = "";
                      }}
                    />
                  </label>
                  {emailMode === "template" && (
                    <span className="text-[10px] text-slate-400">
                      {selectedDbTemplate?.isSystem
                        ? "System template selected — click Create Template to save a customized copy."
                        : selectedDbTemplate
                        ? `Editing template "${selectedDbTemplate.title}"`
                        : "Save this draft as a reusable template anytime with Create Template."}
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* Footer */}
            <div className="pt-2 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white font-bold text-xs shadow-2xs transition flex items-center gap-1.5 cursor-pointer"
              >
                {isSaving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                )}
                <span>
                  {isSaving
                    ? "Saving..."
                    : editingCampaign
                    ? "Save Campaign Settings"
                    : "Create Campaign"}
                </span>
              </button>
            </div>
          </form>
        </div>
      </div>
    </Portal>
  );
}
