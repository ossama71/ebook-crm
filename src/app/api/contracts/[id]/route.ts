import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { inspectUploadedPdf } from "@/lib/contractPdf";
import { apiErrorResponse } from "@/lib/apiError";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    if (sessionUser.role !== "owner") {
      return NextResponse.json(
        { success: false, error: "Only the Agency Owner can edit contract templates." },
        { status: 403 }
      );
    }

    const { id } = await params;
    const existing = await prisma.contractTemplate.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ success: false, error: "Contract template not found" }, { status: 404 });
    }

    const body = await request.json();
    const nextFileUrl = body.fileUrl !== undefined ? String(body.fileUrl).trim() : existing.fileUrl;
    let nextPageCount = existing.pageCount;
    let formFieldNames: string[] = [];

    if (nextFileUrl && nextFileUrl !== existing.fileUrl) {
      try {
        const inspected = await inspectUploadedPdf(nextFileUrl);
        nextPageCount = inspected.pageCount;
        formFieldNames = inspected.formFieldNames;
      } catch {
        return NextResponse.json(
          { success: false, error: "Uploaded file could not be read as a valid PDF" },
          { status: 400 }
        );
      }
    }

    const nextPlaceholders =
      body.placeholders !== undefined
        ? Array.isArray(body.placeholders)
          ? body.placeholders
          : []
        : (() => {
            try {
              return JSON.parse(existing.placeholdersJson || "[]");
            } catch {
              return [];
            }
          })();

    const updated = await prisma.contractTemplate.update({
      where: { id },
      data: {
        title: body.title !== undefined ? String(body.title).trim() : existing.title,
        contractType:
          body.contractType !== undefined
            ? String(body.contractType).trim() || "Agreement"
            : existing.contractType,
        description:
          body.description !== undefined ? body.description?.trim() || null : existing.description,
        brandId:
          body.brandId !== undefined
            ? body.brandId && body.brandId !== "all"
              ? body.brandId
              : null
            : existing.brandId,
        fileUrl: nextFileUrl,
        fileName: body.fileName !== undefined ? String(body.fileName).trim() : existing.fileName,
        fileSize: body.fileSize !== undefined ? String(body.fileSize).trim() : existing.fileSize,
        pageCount: nextPageCount,
        placeholdersJson: JSON.stringify(nextPlaceholders),
        defaultTerms:
          body.defaultTerms !== undefined
            ? body.defaultTerms?.trim() || null
            : existing.defaultTerms,
        isActive: body.isActive !== undefined ? Boolean(body.isActive) : existing.isActive,
      },
    });

    return NextResponse.json({
      success: true,
      template: {
        ...updated,
        placeholders: nextPlaceholders,
      },
      formFieldNames,
    });
  } catch (error) {
    return apiErrorResponse(error, "API contracts/[id]/route.ts", "Failed to update contract");
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    if (sessionUser.role !== "owner") {
      return NextResponse.json(
        { success: false, error: "Only the Agency Owner can edit contract templates." },
        { status: 403 }
      );
    }
    if (sessionUser.role !== "owner") {
      return NextResponse.json(
        { success: false, error: "Only the Agency Owner can delete contract templates." },
        { status: 403 }
      );
    }

    const { id } = await params;
    const existing = await prisma.contractTemplate.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ success: false, error: "Contract template not found" }, { status: 404 });
    }

    await prisma.contractTemplate.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(error, "API contracts/[id]/route.ts", "Failed to delete contract");
  }
}
