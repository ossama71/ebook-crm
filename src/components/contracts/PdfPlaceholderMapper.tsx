"use client";

import React, { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, MousePointerClick, X, Eye, Loader2 } from "lucide-react";
import type { ContractPlaceholderField } from "@/types/contracts";
import { getFriendlyErrorMessage } from "@/lib/clientError";

interface PdfPlaceholderMapperProps {
  fileUrl: string;
  placeholders: ContractPlaceholderField[];
  activeFieldId: string | null;
  onSelectField: (fieldId: string | null) => void;
  onAddPlacement: (fieldId: string, pageIndex: number, xRatio: number, yRatio: number) => void;
  onMovePlacement: (
    fieldId: string,
    placementId: string,
    xRatio: number,
    yRatio: number
  ) => void;
  onRemovePlacement: (fieldId: string, placementId: string) => void;
  sampleSignatureDataUrl?: string | null;
}

export function PdfPlaceholderMapper({
  fileUrl,
  placeholders,
  activeFieldId,
  onSelectField,
  onAddPlacement,
  onMovePlacement,
  onRemovePlacement,
  sampleSignatureDataUrl,
}: PdfPlaceholderMapperProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const pdfDocRef = useRef<any>(null);

  const [numPages, setNumPages] = useState(1);
  const [currentPage, setCurrentPage] = useState(0); // 0-based
  const [isLoadingPdf, setIsLoadingPdf] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [previewSample, setPreviewSample] = useState(false);
  const [dragging, setDragging] = useState<{
    fieldId: string;
    placementId: string;
  } | null>(null);

  // Load PDF document whenever fileUrl changes
  useEffect(() => {
    let cancelled = false;
    if (!fileUrl) return;

    const load = async () => {
      setIsLoadingPdf(true);
      setPdfError(null);
      try {
        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
        const loadingTask = pdfjs.getDocument({ url: fileUrl });
        const doc = await loadingTask.promise;
        if (cancelled) return;
        pdfDocRef.current = doc;
        setNumPages(doc.numPages || 1);
        setCurrentPage(0);
      } catch (err) {
        if (!cancelled) {
          setPdfError(getFriendlyErrorMessage(err, "Failed to render PDF preview."));
        }
      } finally {
        if (!cancelled) setIsLoadingPdf(false);
      }
    };

    load();
    return () => {
      cancelled = true;
    };
  }, [fileUrl]);

  // Render active page to canvas
  useEffect(() => {
    let cancelled = false;
    const renderPage = async () => {
      const doc = pdfDocRef.current;
      const canvas = canvasRef.current;
      if (!doc || !canvas) return;
      try {
        const page = await doc.getPage(currentPage + 1);
        if (cancelled) return;
        const viewport = page.getViewport({ scale: 1.35 });
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        await page.render({ canvasContext: ctx, viewport }).promise;
      } catch (err) {
        if (!cancelled) {
          setPdfError(getFriendlyErrorMessage(err, "Failed to render PDF page."));
        }
      }
    };
    renderPage();
    return () => {
      cancelled = true;
    };
  }, [currentPage, numPages, isLoadingPdf]);

  const handleOverlayClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (dragging) return;
    if (!activeFieldId || !overlayRef.current) return;
    const rect = overlayRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const xRatio = Math.max(0.02, Math.min(0.95, (e.clientX - rect.left) / rect.width));
    const yRatio = Math.max(0.02, Math.min(0.96, (e.clientY - rect.top) / rect.height));
    onAddPlacement(activeFieldId, currentPage, xRatio, yRatio);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging || !overlayRef.current) return;
    const rect = overlayRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const xRatio = Math.max(0.01, Math.min(0.95, (e.clientX - rect.left) / rect.width));
    const yRatio = Math.max(0.01, Math.min(0.96, (e.clientY - rect.top) / rect.height));
    onMovePlacement(dragging.fieldId, dragging.placementId, xRatio, yRatio);
  };

  const activeField = placeholders.find((f) => f.id === activeFieldId) || null;

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-100 overflow-hidden flex flex-col">
      {/* Toolbar */}
      <div className="px-3 py-2 bg-white border-b border-slate-200 flex items-center justify-between gap-2 flex-wrap text-xs">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={currentPage <= 0}
            onClick={() => setCurrentPage((p) => Math.max(0, p - 1))}
            className="p-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <span className="font-bold text-slate-700 text-[11px]">
            Page {currentPage + 1} of {numPages}
          </span>
          <button
            type="button"
            disabled={currentPage >= numPages - 1}
            onClick={() => setCurrentPage((p) => Math.min(numPages - 1, p + 1))}
            className="p-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-2">
          {activeField ? (
            <span className="px-2.5 py-1 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-800 text-[11px] font-bold flex items-center gap-1">
              <MousePointerClick className="w-3 h-3" />
              <span>Click PDF to place: {activeField.label}</span>
            </span>
          ) : (
            <span className="text-[11px] text-slate-500">
              Select a field on the left, then click anywhere on the PDF to position it
            </span>
          )}

          <button
            type="button"
            onClick={() => setPreviewSample((v) => !v)}
            className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold flex items-center gap-1 cursor-pointer transition ${
              previewSample
                ? "bg-slate-900 text-white border-slate-900"
                : "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
            }`}
          >
            <Eye className="w-3 h-3" />
            <span>{previewSample ? "Sample Preview" : "Field Pins"}</span>
          </button>
        </div>
      </div>

      {/* Interactive PDF Canvas Stage */}
      <div className="p-3 overflow-auto max-h-[540px] flex justify-center">
        {isLoadingPdf ? (
          <div className="py-16 flex flex-col items-center gap-2 text-slate-500 text-xs">
            <Loader2 className="w-5 h-5 animate-spin text-indigo-600" />
            <span>Rendering PDF pages...</span>
          </div>
        ) : pdfError ? (
          <div className="py-12 px-4 text-center text-rose-700 text-xs font-semibold">
            {pdfError}
          </div>
        ) : (
          <div
            ref={overlayRef}
            onClick={handleOverlayClick}
            onPointerMove={handlePointerMove}
            onPointerUp={() => setDragging(null)}
            onPointerLeave={() => setDragging(null)}
            className={`relative inline-block shadow-md border border-slate-300 bg-white select-none ${
              activeFieldId ? "cursor-crosshair" : "cursor-default"
            }`}
          >
            <canvas ref={canvasRef} className="block max-w-full h-auto" />

            {/* Placed Field Pins for Current Page */}
            {placeholders.flatMap((field) =>
              (field.placements || [])
                .filter((pl) => pl.pageIndex === currentPage)
                .map((pl) => {
                  const isSig =
                    field.fieldType === "signature" || field.source === "rep_signature";
                  const isSelected = field.id === activeFieldId;
                  return (
                    <div
                      key={pl.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectField(field.id);
                      }}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        setDragging({ fieldId: field.id, placementId: pl.id });
                      }}
                      style={{
                        left: `${pl.xRatio * 100}%`,
                        top: `${pl.yRatio * 100}%`,
                      }}
                      className={`absolute -translate-y-1/2 cursor-grab active:cursor-grabbing group z-10 ${
                        previewSample
                          ? "bg-white/85 px-1.5 py-0.5 rounded border border-indigo-300/80 text-slate-900 shadow-2xs"
                          : isSelected
                          ? "bg-indigo-600 text-white border border-indigo-700 px-2 py-0.5 rounded-md shadow-sm text-[10px] font-bold"
                          : "bg-slate-900/90 text-white border border-slate-700 px-2 py-0.5 rounded-md shadow-xs text-[10px] font-bold hover:bg-indigo-700"
                      } flex items-center gap-1 whitespace-nowrap`}
                    >
                      {previewSample && isSig && sampleSignatureDataUrl ? (
                        <img
                          src={sampleSignatureDataUrl}
                          alt="Signature preview"
                          className="h-7 object-contain"
                        />
                      ) : previewSample ? (
                        <span className="text-[11px] font-semibold">
                          {field.defaultValue || `[${field.label}]`}
                        </span>
                      ) : (
                        <span>
                          {isSig ? "✍ " : ""}
                          {field.label}
                        </span>
                      )}

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRemovePlacement(field.id, pl.id);
                        }}
                        className="ml-0.5 opacity-80 hover:opacity-100 text-rose-200 hover:text-white cursor-pointer"
                        title="Remove from PDF"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })
            )}
          </div>
        )}
      </div>
    </div>
  );
}
