import path from "path";
import { PDFDocument, StandardFonts, rgb, PDFFont } from "pdf-lib";
import type { ContractPlaceholderField } from "@/types/contracts";
import { readUploadedObject, saveUploadedObject } from "./objectStorage";
import { getCurrentTenantId } from "./tenantContext";

export function resolveUploadedPdfDiskPath(fileUrl: string): string {
  const safeName = path.basename(fileUrl.split("?")[0]);
  return path.join(process.cwd(), "storage", "uploads", safeName);
}

function resolveValidatedTenantIdForFileUrl(fileUrl: string): string | undefined {
  const activeTenantId = getCurrentTenantId();
  try {
    const qIdx = fileUrl.indexOf("?");
    if (qIdx >= 0) {
      const params = new URLSearchParams(fileUrl.slice(qIdx + 1));
      const urlTenant = params.get("tenant")?.trim();
      if (urlTenant && activeTenantId && urlTenant !== activeTenantId) {
        throw new Error("Forbidden: Cross-tenant file access denied.");
      }
      return activeTenantId || urlTenant || undefined;
    }
  } catch (err) {
    if (err instanceof Error && err.message.startsWith("Forbidden:")) {
      throw err;
    }
  }
  return activeTenantId;
}

function parseHexColor(hex?: string): { r: number; g: number; b: number } {
  if (!hex || !/^#?[0-9a-fA-F]{6}$/.test(hex.trim())) {
    return { r: 0.06, g: 0.09, b: 0.16 };
  }
  const clean = hex.trim().replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return { r, g, b };
}

function wrapTextToLines(
  text: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number
): string[] {
  const rawParagraphs = String(text || "").split(/\r?\n/);
  const lines: string[] = [];
  for (const para of rawParagraphs) {
    if (!para.trim()) {
      lines.push("");
      continue;
    }
    const words = para.split(/\s+/);
    let current = "";
    for (const w of words) {
      const candidate = current ? `${current} ${w}` : w;
      if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        current = w;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

export async function inspectUploadedPdf(fileUrl: string): Promise<{
  pageCount: number;
  formFieldNames: string[];
}> {
  const safeName = path.basename(fileUrl.split("?")[0]);
  const bytes = await readUploadedObject({
    tenantId: resolveValidatedTenantIdForFileUrl(fileUrl),
    fileName: safeName,
  });
  const pdfDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const pageCount = pdfDoc.getPageCount();
  let formFieldNames: string[] = [];
  try {
    const form = pdfDoc.getForm();
    formFieldNames = form.getFields().map((f) => f.getName());
  } catch {
    formFieldNames = [];
  }
  return { pageCount: Math.max(1, pageCount), formFieldNames };
}

export async function generateFilledContractPdf(params: {
  templateFileUrl: string;
  contractTitle: string;
  placeholders: ContractPlaceholderField[];
  values: Record<string, string>;
  customTerms?: string;
  appendTermsAddendum?: boolean;
  repPseudonym: string;
  brandName: string;
  recipientName: string;
  signatureDataUrl?: string | null;
}): Promise<{
  fileUrl: string;
  fileName: string;
  fileSize: string;
  bytes: Uint8Array;
}> {
  const safeTplName = path.basename(params.templateFileUrl.split("?")[0]);
  const sourceBytes = await readUploadedObject({
    tenantId: resolveValidatedTenantIdForFileUrl(params.templateFileUrl),
    fileName: safeTplName,
  });
  const pdfDoc = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
  const regularFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const italicFont = await pdfDoc.embedFont(StandardFonts.HelveticaOblique);
  const pages = pdfDoc.getPages();

  // Embed signature image once if available
  let embeddedSignature: Awaited<ReturnType<typeof pdfDoc.embedPng>> | null = null;
  const sigUrl =
    params.signatureDataUrl ||
    params.values.rep_signature_image ||
    "";
  if (typeof sigUrl === "string" && sigUrl.startsWith("data:image/")) {
    try {
      const base64Part = sigUrl.split("base64,")[1];
      if (base64Part) {
        const imgBuf = Buffer.from(base64Part, "base64");
        if (sigUrl.includes("image/jpeg") || sigUrl.includes("image/jpg")) {
          embeddedSignature = await pdfDoc.embedJpg(imgBuf);
        } else {
          embeddedSignature = await pdfDoc.embedPng(imgBuf);
        }
      }
    } catch {
      embeddedSignature = null;
    }
  }

  // Try AcroForm field mapping first where pdfFieldName matches
  try {
    const form = pdfDoc.getForm();
    for (const ph of params.placeholders) {
      if (!ph.pdfFieldName) continue;
      const val =
        ph.source === "custom_terms"
          ? params.customTerms || params.values[ph.key] || ""
          : params.values[ph.key] ?? ph.defaultValue ?? "";
      if (!val || ph.fieldType === "signature") continue;
      try {
        const tf = form.getTextField(ph.pdfFieldName);
        tf.setText(String(val));
      } catch {}
    }
  } catch {}

  let hasPlacedCustomTerms = false;

  // Stamp placed placeholders directly onto PDF page coordinates
  for (const ph of params.placeholders) {
    const isSig = ph.fieldType === "signature" || ph.source === "rep_signature";
    const isTerms = ph.source === "custom_terms";
    const rawVal = isTerms
      ? (params.customTerms ?? params.values[ph.key] ?? ph.defaultValue ?? "")
      : (params.values[ph.key] ?? ph.defaultValue ?? "");

    if (isTerms && ph.placements.length > 0) {
      hasPlacedCustomTerms = true;
    }

    if (!isSig && !String(rawVal).trim()) continue;

    for (const pl of ph.placements || []) {
      const page = pages[pl.pageIndex];
      if (!page) continue;

      const { width: pageWidth, height: pageHeight } = page.getSize();
      const x = Math.max(8, Math.min(pageWidth - 20, pl.xRatio * pageWidth));
      const yFromTop = pl.yRatio * pageHeight;
      const fontSize = pl.fontSize || 11;
      const colorObj = parseHexColor(pl.color);
      const textColor = rgb(colorObj.r, colorObj.g, colorObj.b);

      if (isSig) {
        const targetW = pl.widthRatio ? Math.max(60, pl.widthRatio * pageWidth) : 135;
        const targetH = pl.heightRatio ? Math.max(22, pl.heightRatio * pageHeight) : 42;
        if (embeddedSignature) {
          const scaled = embeddedSignature.scaleToFit(targetW, targetH);
          const drawY = Math.max(8, pageHeight - yFromTop - scaled.height * 0.65);
          page.drawImage(embeddedSignature, {
            x,
            y: drawY,
            width: scaled.width,
            height: scaled.height,
          });
        } else {
          const sigText = String(rawVal || params.repPseudonym || "Authorized Representative");
          const drawY = Math.max(12, pageHeight - yFromTop - fontSize * 0.35);
          page.drawText(sigText, {
            x,
            y: drawY,
            size: Math.max(12, fontSize + 2),
            font: italicFont,
            color: rgb(0.11, 0.22, 0.54),
          });
        }
        continue;
      }

      const boxWidth = pl.widthRatio ? Math.max(80, pl.widthRatio * pageWidth) : Math.max(120, pageWidth - x - 24);
      const lines = wrapTextToLines(String(rawVal), regularFont, fontSize, boxWidth);
      const lineHeight = fontSize * 1.32;
      let cursorY = Math.max(14, pageHeight - yFromTop - fontSize * 0.35);

      for (const line of lines) {
        if (cursorY < 14) break;
        if (line) {
          page.drawText(line, {
            x,
            y: cursorY,
            size: fontSize,
            font: regularFont,
            color: textColor,
          });
        }
        cursorY -= lineHeight;
      }
    }
  }

  // Append clean addendum page when client-specific terms were entered/modified and not stamped directly into a mapped terms box (or explicitly requested)
  const trimmedTerms = (params.customTerms || "").trim();
  if (trimmedTerms && (!hasPlacedCustomTerms || params.appendTermsAddendum)) {
    const firstPageSize = pages[0]?.getSize() || { width: 612, height: 792 };
    const addendumPage = pdfDoc.addPage([firstPageSize.width, firstPageSize.height]);
    const pw = firstPageSize.width;
    const phHeight = firstPageSize.height;
    let y = phHeight - 54;

    addendumPage.drawText("CONTRACT SCHEDULE & CLIENT-SPECIFIC TERMS", {
      x: 48,
      y,
      size: 13,
      font: boldFont,
      color: rgb(0.06, 0.09, 0.16),
    });
    y -= 18;
    addendumPage.drawText(
      `Contract: ${params.contractTitle}   |   Brand: ${params.brandName}`,
      { x: 48, y, size: 10, font: regularFont, color: rgb(0.28, 0.33, 0.41) }
    );
    y -= 14;
    addendumPage.drawText(
      `Client: ${params.recipientName || "Client"}   |   Authorized Rep: ${params.repPseudonym}   |   Date: ${
        params.values.effective_date || new Date().toLocaleDateString("en-US")
      }`,
      { x: 48, y, size: 10, font: regularFont, color: rgb(0.28, 0.33, 0.41) }
    );
    y -= 16;
    addendumPage.drawLine({
      start: { x: 48, y },
      end: { x: pw - 48, y },
      thickness: 1,
      color: rgb(0.8, 0.84, 0.9),
    });
    y -= 22;

    addendumPage.drawText("Agreed Terms & Custom Modifications:", {
      x: 48,
      y,
      size: 11,
      font: boldFont,
      color: rgb(0.06, 0.09, 0.16),
    });
    y -= 18;

    const termLines = wrapTextToLines(trimmedTerms, regularFont, 10.5, pw - 96);
    for (const line of termLines) {
      if (y < 110) break;
      if (line) {
        addendumPage.drawText(line, {
          x: 48,
          y,
          size: 10.5,
          font: regularFont,
          color: rgb(0.12, 0.16, 0.23),
        });
      }
      y -= 15;
    }

    const sigBlockY = Math.min(y - 28, 120);
    if (sigBlockY > 40) {
      addendumPage.drawText("Authorized Representative Signature:", {
        x: 48,
        y: sigBlockY + 42,
        size: 9.5,
        font: boldFont,
        color: rgb(0.28, 0.33, 0.41),
      });
      if (embeddedSignature) {
        const scaled = embeddedSignature.scaleToFit(150, 42);
        addendumPage.drawImage(embeddedSignature, {
          x: 48,
          y: sigBlockY,
          width: scaled.width,
          height: scaled.height,
        });
      } else {
        addendumPage.drawText(params.repPseudonym || "Authorized Representative", {
          x: 48,
          y: sigBlockY + 14,
          size: 13,
          font: italicFont,
          color: rgb(0.11, 0.22, 0.54),
        });
      }
      addendumPage.drawText(`${params.repPseudonym} — ${params.brandName}`, {
        x: 48,
        y: sigBlockY - 14,
        size: 9.5,
        font: regularFont,
        color: rgb(0.28, 0.33, 0.41),
      });
    }
  }

  const outBytes = await pdfDoc.save();
  const safeTitle = params.contractTitle.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 40) || "Contract";
  const safeClient = (params.recipientName || "Client").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 30);
  const fileName = `${safeTitle}-${safeClient}.pdf`;
  const uniqueFileName = `${Date.now()}-${fileName}`;

  const stored = await saveUploadedObject({
    fileName: uniqueFileName,
    buffer: Buffer.from(outBytes),
    contentType: "application/pdf",
  });

  const byteLen = outBytes.byteLength;
  const fileSize =
    byteLen < 1024
      ? `${byteLen} B`
      : byteLen < 1024 * 1024
      ? `${(byteLen / 1024).toFixed(1)} KB`
      : `${(byteLen / (1024 * 1024)).toFixed(1)} MB`;

  return {
    fileUrl: stored.url,
    fileName,
    fileSize,
    bytes: outBytes,
  };
}
