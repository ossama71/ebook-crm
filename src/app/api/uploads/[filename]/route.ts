import { NextRequest, NextResponse } from "next/server";
import path from "path";
import { readUploadedObject } from "@/lib/objectStorage";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { withResolvedTenant } from "@/lib/tenantRequest";

const MIME_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  txt: "text/plain; charset=utf-8",
  md: "text/markdown; charset=utf-8",
  csv: "text/csv; charset=utf-8",
  json: "application/json",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  zip: "application/zip",
  mp4: "video/mp4",
  mp3: "audio/mpeg",
};

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ filename: string }> }
) {
  try {
    const { filename } = await params;
    const safeName = path.basename(filename || "");
    if (!safeName || safeName !== filename) {
      return NextResponse.json({ success: false, error: "Invalid filename" }, { status: 400 });
    }

    const url = new URL(request.url);
    const visitorId = url.searchParams.get("visitorId")?.trim() || "";
    const sessionUser = await getSessionUser().catch(() => null);

    let effectiveTenantId: string | null = null;
    if (sessionUser) {
      effectiveTenantId = sessionUser.tenantId || "omni-tenant-01";
    } else if (visitorId) {
      const resolved = await withResolvedTenant(request, async (tId) => {
        const visitor = await prisma.liveVisitor.findUnique({
          where: { id: visitorId },
          select: { id: true },
        });
        if (!visitor) return null;
        const attachedMsg = await prisma.chatMessage.findFirst({
          where: {
            visitorId,
            fileAttachmentJson: { contains: safeName },
          },
          select: { id: true },
        });
        return attachedMsg ? tId : null;
      }).catch(() => null);
      if (!resolved) {
        return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
      }
      effectiveTenantId = resolved;
    } else {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const data = await readUploadedObject({
      tenantId: effectiveTenantId,
      fileName: safeName,
    });

    const ext = path.extname(safeName).replace(".", "").toLowerCase();
    const contentType = MIME_TYPES[ext] || "application/octet-stream";

    const isSvg = ext === "svg";
    const forceDownload = isSvg || url.searchParams.get("download") === "1";
    const downloadName = url.searchParams.get("name")?.trim() || safeName.replace(/^\d+-/, "");
    const safeDispositionName = downloadName.replace(/["\r\n]/g, "_");

    return new NextResponse(new Uint8Array(data), {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": `${forceDownload ? "attachment" : "inline"}; filename="${safeDispositionName}"`,
        "X-Content-Type-Options": "nosniff",
        ...(isSvg ? { "Content-Security-Policy": "sandbox" } : {}),
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch {
    return NextResponse.json({ success: false, error: "File not found" }, { status: 404 });
  }
}
