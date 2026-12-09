import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { apiErrorResponse } from "@/lib/apiError";
import { deleteUploadedObject, saveUploadedObject } from "@/lib/objectStorage";

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export async function GET() {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const categories = await prisma.workSampleCategory.findMany({
      where: { userId: sessionUser.id },
      include: {
        samples: {
          where: { userId: sessionUser.id },
          orderBy: { createdAt: "asc" },
        },
      },
      orderBy: { createdAt: "asc" },
    });

    return NextResponse.json({
      success: true,
      categories,
    });
  } catch (error) {
    return apiErrorResponse(error, "API work-samples/route.ts", "Failed to load work samples");
  }
}

export async function POST(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const { action } = body;

    if (action === "create_category") {
      const name = typeof body.name === "string" ? body.name.trim() : "";
      if (!name) {
        return NextResponse.json({ success: false, error: "Category name is required" }, { status: 400 });
      }
      const category = await prisma.workSampleCategory.create({
        data: {
          userId: sessionUser.id,
          name,
        },
        include: { samples: true },
      });
      return NextResponse.json({ success: true, category }, { status: 201 });
    }

    if (action === "create_sample") {
      const categoryId = typeof body.categoryId === "string" ? body.categoryId.trim() : "";
      const title = typeof body.title === "string" ? body.title.trim() : "";
      const sampleType = body.sampleType === "text" ? "text" : "file";
      const textContent = typeof body.textContent === "string" ? body.textContent : "";

      if (!categoryId || !title) {
        return NextResponse.json(
          { success: false, error: "Category and title are required" },
          { status: 400 }
        );
      }

      // Ensure category belongs strictly to current user
      const category = await prisma.workSampleCategory.findUnique({ where: { id: categoryId } });
      if (!category || category.userId !== sessionUser.id) {
        return NextResponse.json({ success: false, error: "Category not found" }, { status: 404 });
      }

      let fileName = typeof body.fileName === "string" ? body.fileName.trim() : "";
      let fileSize = typeof body.fileSize === "string" ? body.fileSize.trim() : "";
      let fileType = typeof body.fileType === "string" ? body.fileType.trim() : "";
      let fileUrl = typeof body.fileUrl === "string" ? body.fileUrl.trim() : "";

      // If sample is written text/notes, write it out as a real downloadable .txt file
      if (sampleType === "text") {
        if (!textContent.trim()) {
          return NextResponse.json(
            { success: false, error: "Text content is required for a text work sample" },
            { status: 400 }
          );
        }
        const safeBase = title.replace(/[^a-zA-Z0-9._-]/g, "_") || "WorkSample";
        const displayFileName = `${safeBase}.txt`;
        const uniqueDiskName = `${Date.now()}-${displayFileName}`;
        const buffer = Buffer.from(textContent, "utf-8");
        const stored = await saveUploadedObject({
          tenantId: sessionUser.tenantId,
          fileName: uniqueDiskName,
          buffer,
          contentType: "text/plain; charset=utf-8",
        });

        fileName = displayFileName;
        fileSize = formatFileSize(buffer.byteLength);
        fileType = "txt";
        fileUrl = stored.url;
      }

      if (!fileUrl || !fileName) {
        return NextResponse.json(
          { success: false, error: "Uploaded file or text content is required" },
          { status: 400 }
        );
      }

      const sample = await prisma.workSample.create({
        data: {
          userId: sessionUser.id,
          categoryId: category.id,
          title,
          sampleType,
          fileName,
          fileSize: fileSize || "0 KB",
          fileType: fileType || "file",
          fileUrl,
          textContent: sampleType === "text" ? textContent : null,
        },
      });

      return NextResponse.json({ success: true, sample }, { status: 201 });
    }

    return NextResponse.json({ success: false, error: "Invalid action" }, { status: 400 });
  } catch (error) {
    return apiErrorResponse(error, "API work-samples/route.ts", "Failed to save work sample");
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const type = searchParams.get("type") || "sample";
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json({ success: false, error: "ID is required" }, { status: 400 });
    }

    if (type === "category") {
      const cat = await prisma.workSampleCategory.findUnique({ where: { id } });
      if (!cat || cat.userId !== sessionUser.id) {
        return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 });
      }
      await prisma.workSampleCategory.delete({ where: { id } });
      return NextResponse.json({ success: true });
    }

    const sample = await prisma.workSample.findUnique({ where: { id } });
    if (!sample || sample.userId !== sessionUser.id) {
      return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 });
    }
    await prisma.workSample.delete({ where: { id } });
    if (sample.fileUrl?.includes("/uploads/")) {
      const diskName = sample.fileUrl.split("?")[0].split("/").pop();
      if (diskName) {
        await deleteUploadedObject({ tenantId: sessionUser.tenantId, fileName: diskName }).catch(() => {});
      }
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(error, "API work-samples/route.ts", "Failed to delete");
  }
}
