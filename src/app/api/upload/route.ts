import { NextRequest, NextResponse } from "next/server";
import path from "path";
import { getSessionUser } from "@/lib/auth";
import { apiErrorResponse } from "@/lib/apiError";
import { saveUploadedObject } from "@/lib/objectStorage";

export async function POST(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const formData = await request.formData();
    const file = formData.get("file") as File | null;
    const category = (formData.get("category") as string) || "Document";

    if (!file) {
      return NextResponse.json({ success: false, error: "No file provided" }, { status: 400 });
    }

    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);

    const originalName = file.name || "file";
    const sanitizedName = originalName.replace(/[^a-zA-Z0-9._-]/g, "_");
    const uniqueFileName = `${Date.now()}-${sanitizedName}`;

    const stored = await saveUploadedObject({
      tenantId: sessionUser.tenantId,
      fileName: uniqueFileName,
      buffer,
      contentType: file.type || "application/octet-stream",
    });

    const sizeStr =
      file.size < 1024
        ? `${file.size} B`
        : file.size < 1024 * 1024
        ? `${(file.size / 1024).toFixed(1)} KB`
        : `${(file.size / (1024 * 1024)).toFixed(1)} MB`;
    const fileExt = path.extname(originalName).replace(".", "").toLowerCase() || "file";

    return NextResponse.json({
      success: true,
      url: stored.url,
      fileName: originalName,
      fileSize: sizeStr,
      fileType: fileExt,
      category,
      storageProvider: stored.provider,
    });
  } catch (error) {
    return apiErrorResponse(error, "API upload/route.ts", "Upload failed");
  }
}
