import { NextRequest, NextResponse } from "next/server";
import path from "path";
import { readUploadedObject } from "@/lib/objectStorage";
import { getSessionUser } from "@/lib/auth";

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
    const tenantQuery = url.searchParams.get("tenant");
    const sessionUser = await getSessionUser().catch(() => null);
    const effectiveTenantId = tenantQuery || sessionUser?.tenantId || null;

    const data = await readUploadedObject({
      tenantId: effectiveTenantId,
      fileName: safeName,
    });

    const ext = path.extname(safeName).replace(".", "").toLowerCase();
    const contentType = MIME_TYPES[ext] || "application/octet-stream";

    const forceDownload = url.searchParams.get("download") === "1";
    const downloadName = url.searchParams.get("name")?.trim() || safeName.replace(/^\d+-/, "");
    const safeDispositionName = downloadName.replace(/["\r\n]/g, "_");

    return new NextResponse(new Uint8Array(data), {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": `${forceDownload ? "attachment" : "inline"}; filename="${safeDispositionName}"`,
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  } catch {
    return NextResponse.json({ success: false, error: "File not found" }, { status: 404 });
  }
}
