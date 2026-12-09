"use client";

import React, { useState, useEffect } from "react";
import { useEditor, EditorContent, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Color from "@tiptap/extension-color";
import { TextStyle } from "@tiptap/extension-text-style";
import Highlight from "@tiptap/extension-highlight";
import FontFamily from "@tiptap/extension-font-family";
import Underline from "@tiptap/extension-underline";
import TextAlign from "@tiptap/extension-text-align";
import Link from "@tiptap/extension-link";
import { Table } from "@tiptap/extension-table";
import TableRow from "@tiptap/extension-table-row";
import TableCell from "@tiptap/extension-table-cell";
import TableHeader from "@tiptap/extension-table-header";
import Placeholder from "@tiptap/extension-placeholder";

import {
  Bold as BoldIcon,
  Italic as ItalicIcon,
  Underline as UnderlineIcon,
  Strikethrough as StrikeIcon,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignJustify,
  List as BulletListIcon,
  ListOrdered as NumberedListIcon,
  Quote as QuoteIcon,
  Minus,
  Link2,
  Table as TableIcon,
  RotateCcw,
  RotateCw,
  Palette,
  Highlighter,
  ChevronDown,
  Building2,
  Plus,
  Trash2,
  Check,
  User,
} from "lucide-react";

export interface TipTapEmailEditorProps {
  content: string;
  onChange: (html: string) => void;
  placeholder?: string;
  minHeight?: string;
  brandName?: string;
  closerPersona?: string;
  closerPhone?: string;
  brands?: Array<{ id: string; name: string }>;
  onEditorReady?: (editor: Editor | null) => void;
  onFocus?: () => void;
  className?: string;
  borderless?: boolean;
}

const PRESET_COLORS = [
  { name: "Black", value: "#0f172a" },
  { name: "Slate", value: "#475569" },
  { name: "Royal Blue", value: "#1d4ed8" },
  { name: "Indigo", value: "#4338ca" },
  { name: "Emerald", value: "#047857" },
  { name: "Crimson", value: "#b91c1c" },
  { name: "Amber", value: "#b45309" },
  { name: "Purple", value: "#6d28d9" },
];

const PRESET_HIGHLIGHTS = [
  { name: "Yellow", value: "#fef08a" },
  { name: "Mint", value: "#bbf7d0" },
  { name: "Sky Blue", value: "#bae6fd" },
  { name: "Peach", value: "#fed7aa" },
  { name: "Lavender", value: "#e9d5ff" },
];

export default function TipTapEmailEditor({
  content,
  onChange,
  placeholder = "Write your email message here...",
  minHeight = "240px",
  brandName = "Publishing Desk",
  closerPersona = "Sales Specialist",
  closerPhone = "+1 (302) 555-0149",
  brands,
  onEditorReady,
  onFocus,
  className = "",
  borderless = false,
}: TipTapEmailEditorProps) {
  const [showColorPicker, setShowColorPicker] = useState(false);
  const [showHighlightPicker, setShowHighlightPicker] = useState(false);
  const [showTableMenu, setShowTableMenu] = useState(false);
  const [showSignatureMenu, setShowSignatureMenu] = useState(false);
  const [customColor, setCustomColor] = useState("#0f172a");

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        bulletList: { keepMarks: true, keepAttributes: false },
        orderedList: { keepMarks: true, keepAttributes: false },
      }),
      TextStyle,
      Color,
      Highlight.configure({ multicolor: true }),
      FontFamily,
      Underline,
      TextAlign.configure({ types: ["heading", "paragraph"] }),
      Link.configure({ openOnClick: false, HTMLAttributes: { class: "text-indigo-600 underline font-semibold" } }),
      Table.configure({ resizable: true, HTMLAttributes: { class: "border-collapse border border-slate-300 my-3 w-full" } }),
      TableRow,
      TableHeader.configure({ HTMLAttributes: { class: "border border-slate-300 bg-slate-100 p-2 text-left font-bold" } }),
      TableCell.configure({ HTMLAttributes: { class: "border border-slate-300 p-2 align-top" } }),
      Placeholder.configure({ placeholder }),
    ],
    content,
    immediatelyRender: false,
    onUpdate: ({ editor }) => {
      onChange(editor.getHTML());
    },
    onFocus: () => {
      onFocus?.();
    },
  });

  useEffect(() => {
    onEditorReady?.(editor ?? null);
    return () => {
      onEditorReady?.(null);
    };
  }, [editor, onEditorReady]);

  useEffect(() => {
    if (editor && content !== editor.getHTML()) {
      editor.commands.setContent(content, { emitUpdate: false });
    }
  }, [content, editor]);

  if (!editor) {
    return (
      <div className="p-6 text-center text-slate-400 text-xs font-medium border border-slate-200 rounded-2xl bg-slate-50">
        Loading editor...
      </div>
    );
  }

  // Insert Link helper
  const handleSetLink = () => {
    const previousUrl = editor.getAttributes("link").href;
    const url = prompt("Enter web link URL:", previousUrl);

    if (url === null) return;
    if (url === "") {
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
      return;
    }

    const cleanUrl = url.startsWith("http://") || url.startsWith("https://") ? url : `https://${url}`;
    editor.chain().focus().extendMarkRange("link").setLink({ href: cleanUrl }).run();
  };

  // Insert Table helper
  const handleInsertTable = () => {
    editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
    setShowTableMenu(false);
  };

  // Insert Clean Western Persona Signature Block
  const handleInsertSignature = (selectedBrand = brandName, selectedPersona = closerPersona) => {
    const brandDomain = selectedBrand.toLowerCase().replace(/[^a-z0-9]/g, "") + ".com";
    const signatureHtml = `
      <div style="margin-top: 24px; padding-top: 16px; border-top: 2px solid #e2e8f0; font-family: sans-serif; font-size: 13px; color: #334155; line-height: 1.5;">
        <p style="margin: 0; font-size: 14px; font-weight: 800; color: #0f172a;">${selectedPersona}</p>
        <p style="margin: 2px 0 6px 0; font-size: 12px; font-weight: 600; color: #64748b;">Senior Acquisitions Director &amp; Publishing Consultant</p>
        <p style="margin: 0; font-weight: 700; color: #4338ca;">${selectedBrand}</p>
        <p style="margin: 2px 0; font-size: 12px; font-family: monospace; color: #059669;">
          <strong>Direct Phone:</strong> <a href="tel:${closerPhone}" style="color: #059669; text-decoration: none; font-weight: bold;">${closerPhone}</a>
        </p>
        <p style="margin: 2px 0; font-size: 12px; color: #64748b;">
          <strong>Portal:</strong> <a href="https://www.${brandDomain}" target="_blank" style="color: #4338ca; text-decoration: underline;">www.${brandDomain}</a>
        </p>
        <p style="margin-top: 10px; font-size: 10px; color: #94a3b8; font-style: italic; line-height: 1.4;">
          CONFIDENTIALITY NOTICE: This transmission is covered by the State of Delaware governing statutes. 100% of literary copyright, characters, and royalties remain the exclusive property of the author.
        </p>
      </div>
    `;

    editor.chain().focus().insertContent(signatureHtml).run();
    setShowSignatureMenu(false);
  };

  const containerStyles = borderless
    ? `bg-white flex flex-col flex-1 min-h-0 ${className}`
    : `rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-2xs flex flex-col flex-1 min-h-0 focus-within:border-indigo-400 focus-within:ring-2 focus-within:ring-indigo-500/10 transition ${className}`;

  return (
    <div className={containerStyles}>
      {/* ========================================================= */}
      {/* SINGLE SLEEK, STREAMLINED WORD-DOC RIBBON */}
      {/* ========================================================= */}
      <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 text-slate-700 shrink-0 sticky top-0 z-20 shadow-2xs">
        <div className="flex flex-wrap items-center gap-1 shrink-0">
          {/* Undo / Redo */}
          <button
            type="button"
            onClick={() => editor.chain().focus().undo().run()}
            disabled={!editor.can().undo()}
            title="Undo"
            className="p-1.5 rounded-lg hover:bg-slate-200/80 disabled:opacity-30 transition cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().redo().run()}
            disabled={!editor.can().redo()}
            title="Redo"
            className="p-1.5 rounded-lg hover:bg-slate-200/80 disabled:opacity-30 transition cursor-pointer"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>

          <div className="h-4 w-[1px] bg-slate-300 mx-1" />

          {/* Font Family Selector */}
          <select
            onChange={e => {
              const val = e.target.value;
              if (val === "default") editor.chain().focus().unsetFontFamily().run();
              else editor.chain().focus().setFontFamily(val).run();
            }}
            title="Font"
            className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-800 focus:outline-none cursor-pointer"
          >
            <option value="default">Default Font</option>
            <option value="Arial, sans-serif">Arial</option>
            <option value="Georgia, serif">Georgia</option>
            <option value="'Times New Roman', serif">Times New Roman</option>
            <option value="'Calibri', sans-serif">Calibri</option>
            <option value="'Segoe UI', sans-serif">Segoe UI</option>
            <option value="'Trebuchet MS', sans-serif">Trebuchet MS</option>
          </select>

          {/* Style / Heading Selector */}
          <select
            onChange={e => {
              const val = e.target.value;
              if (val === "p") editor.chain().focus().setParagraph().run();
              else if (val === "h1") editor.chain().focus().toggleHeading({ level: 1 }).run();
              else if (val === "h2") editor.chain().focus().toggleHeading({ level: 2 }).run();
              else if (val === "h3") editor.chain().focus().toggleHeading({ level: 3 }).run();
            }}
            value={
              editor.isActive("heading", { level: 1 })
                ? "h1"
                : editor.isActive("heading", { level: 2 })
                ? "h2"
                : editor.isActive("heading", { level: 3 })
                ? "h3"
                : "p"
            }
            title="Text Style"
            className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-800 focus:outline-none cursor-pointer"
          >
            <option value="p">Normal Text</option>
            <option value="h1">Heading 1</option>
            <option value="h2">Heading 2</option>
            <option value="h3">Heading 3</option>
          </select>

          <div className="h-4 w-[1px] bg-slate-300 mx-1" />

          {/* Bold, Italic, Underline, Strikethrough */}
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleBold().run()}
            title="Bold"
            className={`p-1.5 rounded-lg transition cursor-pointer ${
              editor.isActive("bold") ? "bg-indigo-600 text-white font-bold" : "hover:bg-slate-200/80"
            }`}
          >
            <BoldIcon className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleItalic().run()}
            title="Italic"
            className={`p-1.5 rounded-lg transition cursor-pointer ${
              editor.isActive("italic") ? "bg-indigo-600 text-white" : "hover:bg-slate-200/80"
            }`}
          >
            <ItalicIcon className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleUnderline().run()}
            title="Underline"
            className={`p-1.5 rounded-lg transition cursor-pointer ${
              editor.isActive("underline") ? "bg-indigo-600 text-white" : "hover:bg-slate-200/80"
            }`}
          >
            <UnderlineIcon className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleStrike().run()}
            title="Strikethrough"
            className={`p-1.5 rounded-lg transition cursor-pointer ${
              editor.isActive("strike") ? "bg-indigo-600 text-white" : "hover:bg-slate-200/80"
            }`}
          >
            <StrikeIcon className="w-3.5 h-3.5" />
          </button>

          <div className="h-4 w-[1px] bg-slate-300 mx-1" />

          {/* Text Color Picker */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setShowColorPicker(!showColorPicker);
                setShowHighlightPicker(false);
                setShowTableMenu(false);
                setShowSignatureMenu(false);
              }}
              title="Text Color"
              className="p-1.5 rounded-lg hover:bg-slate-200/80 transition flex items-center gap-0.5 cursor-pointer"
            >
              <Palette className="w-3.5 h-3.5 text-indigo-700" />
              <ChevronDown className="w-2.5 h-2.5 text-slate-500" />
            </button>

            {showColorPicker && (
              <div className="absolute left-0 top-full mt-1.5 w-44 bg-white rounded-2xl border border-slate-200 shadow-xl p-2.5 z-30 space-y-2 animate-in fade-in duration-100">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                  Text Color
                </span>
                <div className="grid grid-cols-4 gap-1.5">
                  {PRESET_COLORS.map(c => (
                    <button
                      key={c.value}
                      type="button"
                      onClick={() => {
                        editor.chain().focus().setColor(c.value).run();
                        setShowColorPicker(false);
                      }}
                      title={c.name}
                      style={{ backgroundColor: c.value }}
                      className="w-6 h-6 rounded-md border border-slate-300 hover:scale-110 transition cursor-pointer shadow-2xs"
                    />
                  ))}
                </div>
                <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px]">
                  <span className="text-slate-500 font-medium">Custom:</span>
                  <input
                    type="color"
                    value={customColor}
                    onChange={e => {
                      setCustomColor(e.target.value);
                      editor.chain().focus().setColor(e.target.value).run();
                    }}
                    className="w-6 h-5 rounded cursor-pointer border-0 p-0"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      editor.chain().focus().unsetColor().run();
                      setShowColorPicker(false);
                    }}
                    className="text-[10px] text-slate-400 hover:text-slate-700 underline"
                  >
                    Reset
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Highlight Color Picker */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setShowHighlightPicker(!showHighlightPicker);
                setShowColorPicker(false);
                setShowTableMenu(false);
                setShowSignatureMenu(false);
              }}
              title="Highlight Color"
              className="p-1.5 rounded-lg hover:bg-slate-200/80 transition flex items-center gap-0.5 cursor-pointer"
            >
              <Highlighter className="w-3.5 h-3.5 text-amber-600" />
              <ChevronDown className="w-2.5 h-2.5 text-slate-500" />
            </button>

            {showHighlightPicker && (
              <div className="absolute left-0 top-full mt-1.5 w-40 bg-white rounded-2xl border border-slate-200 shadow-xl p-2 z-30 space-y-1 animate-in fade-in duration-100">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block px-1 py-0.5">
                  Highlight
                </span>
                {PRESET_HIGHLIGHTS.map(h => (
                  <button
                    key={h.value}
                    type="button"
                    onClick={() => {
                      editor.chain().focus().setHighlight({ color: h.value }).run();
                      setShowHighlightPicker(false);
                    }}
                    className="w-full text-left px-2 py-1 rounded-md text-xs font-semibold flex items-center gap-2 hover:opacity-85 transition cursor-pointer"
                    style={{ backgroundColor: h.value }}
                  >
                    <span className="w-2.5 h-2.5 rounded-full border border-slate-400" style={{ backgroundColor: h.value }} />
                    <span className="text-slate-900">{h.name}</span>
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    editor.chain().focus().unsetHighlight().run();
                    setShowHighlightPicker(false);
                  }}
                  className="w-full text-center py-1 text-[10px] text-slate-500 hover:text-slate-800 underline"
                >
                  Clear Highlight
                </button>
              </div>
            )}
          </div>

          <div className="h-4 w-[1px] bg-slate-300 mx-1" />

          {/* Align Left, Center, Right */}
          <button
            type="button"
            onClick={() => editor.chain().focus().setTextAlign("left").run()}
            title="Align Left"
            className={`p-1.5 rounded-lg transition cursor-pointer ${
              editor.isActive({ textAlign: "left" }) ? "bg-indigo-600 text-white" : "hover:bg-slate-200/80"
            }`}
          >
            <AlignLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().setTextAlign("center").run()}
            title="Align Center"
            className={`p-1.5 rounded-lg transition cursor-pointer ${
              editor.isActive({ textAlign: "center" }) ? "bg-indigo-600 text-white" : "hover:bg-slate-200/80"
            }`}
          >
            <AlignCenter className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().setTextAlign("right").run()}
            title="Align Right"
            className={`p-1.5 rounded-lg transition cursor-pointer ${
              editor.isActive({ textAlign: "right" }) ? "bg-indigo-600 text-white" : "hover:bg-slate-200/80"
            }`}
          >
            <AlignRight className="w-3.5 h-3.5" />
          </button>

          <div className="h-4 w-[1px] bg-slate-300 mx-1" />

          {/* Lists */}
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleBulletList().run()}
            title="Bullet List"
            className={`p-1.5 rounded-lg transition cursor-pointer ${
              editor.isActive("bulletList") ? "bg-indigo-600 text-white" : "hover:bg-slate-200/80"
            }`}
          >
            <BulletListIcon className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleOrderedList().run()}
            title="Numbered List"
            className={`p-1.5 rounded-lg transition cursor-pointer ${
              editor.isActive("orderedList") ? "bg-indigo-600 text-white" : "hover:bg-slate-200/80"
            }`}
          >
            <NumberedListIcon className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().toggleBlockquote().run()}
            title="Quote"
            className={`p-1.5 rounded-lg transition cursor-pointer ${
              editor.isActive("blockquote") ? "bg-indigo-600 text-white" : "hover:bg-slate-200/80"
            }`}
          >
            <QuoteIcon className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => editor.chain().focus().setHorizontalRule().run()}
            title="Divider Line"
            className="p-1.5 rounded-lg hover:bg-slate-200/80 transition cursor-pointer"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* RIGHT SIDE OF TOOLBAR: INSERT LINK, TABLE & SIGNATURE */}
        <div className="flex items-center gap-1.5 shrink-0">
          {/* Insert Link */}
          <button
            type="button"
            onClick={handleSetLink}
            title="Insert Link"
            className={`p-1.5 rounded-lg text-xs font-medium flex items-center gap-1 transition cursor-pointer ${
              editor.isActive("link") ? "bg-indigo-600 text-white" : "hover:bg-slate-200/80 text-slate-700"
            }`}
          >
            <Link2 className="w-3.5 h-3.5" />
          </button>

          {/* Insert Table */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setShowTableMenu(!showTableMenu);
                setShowColorPicker(false);
                setShowHighlightPicker(false);
                setShowSignatureMenu(false);
              }}
              title="Table"
              className={`p-1.5 rounded-lg text-xs font-medium flex items-center gap-0.5 transition cursor-pointer ${
                editor.isActive("table") ? "bg-indigo-600 text-white" : "hover:bg-slate-200/80 text-slate-700"
              }`}
            >
              <TableIcon className="w-3.5 h-3.5" />
              <ChevronDown className="w-2.5 h-2.5 text-slate-500" />
            </button>

            {showTableMenu && (
              <div className="absolute right-0 top-full mt-1.5 w-44 bg-white rounded-2xl border border-slate-200 shadow-xl p-2 z-30 space-y-1 text-xs animate-in fade-in duration-100">
                <button
                  type="button"
                  onClick={handleInsertTable}
                  className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-indigo-50 hover:text-indigo-900 font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-indigo-600" />
                  <span>Insert 3x3 Table</span>
                </button>
                {editor.isActive("table") && (
                  <>
                    <div className="h-[1px] bg-slate-100 my-1" />
                    <button
                      type="button"
                      onClick={() => editor.chain().focus().addRowAfter().run()}
                      className="w-full text-left px-2 py-1 rounded hover:bg-slate-100 text-[11px] cursor-pointer"
                    >
                      + Add Row Below
                    </button>
                    <button
                      type="button"
                      onClick={() => editor.chain().focus().addColumnAfter().run()}
                      className="w-full text-left px-2 py-1 rounded hover:bg-slate-100 text-[11px] cursor-pointer"
                    >
                      + Add Column
                    </button>
                    <button
                      type="button"
                      onClick={() => editor.chain().focus().deleteTable().run()}
                      className="w-full text-left px-2 py-1 rounded hover:bg-rose-50 text-[11px] text-rose-600 font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Delete Table</span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          <div className="h-4 w-[1px] bg-slate-300 mx-0.5" />

          {/* Insert Signature Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setShowSignatureMenu(!showSignatureMenu);
                setShowColorPicker(false);
                setShowHighlightPicker(false);
                setShowTableMenu(false);
              }}
              title="Insert Signature"
              className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-900 text-xs font-bold transition flex items-center gap-1 cursor-pointer"
            >
              <Building2 className="w-3.5 h-3.5 text-indigo-600" />
              <span>Signature</span>
              <ChevronDown className="w-2.5 h-2.5 text-indigo-600" />
            </button>

            {showSignatureMenu && (
              <div className="absolute right-0 top-full mt-1.5 w-56 bg-white rounded-2xl border border-slate-200 shadow-xl p-2 z-30 space-y-1 text-xs animate-in fade-in duration-100">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block px-2 py-1">
                  Insert Closer Signature
                </span>
                {(brands && brands.length > 0
                  ? brands.map((b) => ({
                      label: `${closerPersona} (${b.name})`,
                      brand: b.name,
                      persona: closerPersona,
                    }))
                  : [
                      { label: `${closerPersona} (${brandName})`, brand: brandName, persona: closerPersona },
                      { label: `${closerPersona} (Royal Ghostwriters)`, brand: "Royal Ghostwriters", persona: closerPersona },
                      { label: `${closerPersona} (Starlight Books)`, brand: "Starlight Books", persona: closerPersona },
                    ]
                ).map(sig => (
                  <button
                    key={sig.label}
                    type="button"
                    onClick={() => handleInsertSignature(sig.brand, sig.persona)}
                    className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-indigo-50 hover:text-indigo-900 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                  >
                    <User className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                    <span className="truncate">{sig.label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ========================================================= */}
      {/* WORD DOC CANVAS */}
      {/* ========================================================= */}
      <div
        className="p-5 sm:p-6 bg-white flex-1 min-h-0 overflow-y-auto cursor-text text-slate-900 font-sans"
        style={{ minHeight }}
        onClick={() => editor.chain().focus().run()}
      >
        <EditorContent editor={editor} className="min-h-full" />
      </div>

      {/* Styles for Clean Document Layout */}
      <style jsx global>{`
        .ProseMirror {
          outline: none !important;
          min-height: 100%;
          font-family: inherit;
          font-size: 13.5px;
          line-height: 1.6;
          color: #0f172a;
        }

        .ProseMirror p {
          margin: 0.4em 0;
        }

        .ProseMirror p.is-editor-empty:first-child::before {
          color: #94a3b8;
          content: attr(data-placeholder);
          float: left;
          height: 0;
          pointer-events: none;
        }

        .ProseMirror h1 {
          font-size: 1.5em;
          font-weight: 800;
          margin: 0.8em 0 0.3em 0;
          color: #0f172a;
        }

        .ProseMirror h2 {
          font-size: 1.25em;
          font-weight: 700;
          margin: 0.7em 0 0.3em 0;
          color: #1e293b;
        }

        .ProseMirror h3 {
          font-size: 1.1em;
          font-weight: 700;
          margin: 0.6em 0 0.3em 0;
          color: #334155;
        }

        .ProseMirror ul {
          list-style-type: disc;
          padding-left: 1.4em;
          margin: 0.4em 0;
        }

        .ProseMirror ol {
          list-style-type: decimal;
          padding-left: 1.4em;
          margin: 0.4em 0;
        }

        .ProseMirror li {
          margin: 0.2em 0;
        }

        .ProseMirror blockquote {
          border-left: 3px solid #6366f1;
          padding-left: 12px;
          margin: 0.6em 0;
          font-style: italic;
          color: #475569;
        }

        .ProseMirror hr {
          border: none;
          border-top: 1px solid #e2e8f0;
          margin: 1.2em 0;
        }

        .ProseMirror table {
          border-collapse: collapse;
          margin: 0.8em 0;
          width: 100%;
          table-layout: fixed;
        }

        .ProseMirror th,
        .ProseMirror td {
          border: 1px solid #cbd5e1;
          padding: 8px 10px;
          vertical-align: top;
          box-sizing: border-box;
          font-size: 13px;
        }

        .ProseMirror th {
          font-weight: bold;
          text-align: left;
          background-color: #f8fafc;
        }
      `}</style>
    </div>
  );
}
