import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { safeJsonParse } from "@/lib/accessControl";
import { sanitizePackageItems, sumPackageItems } from "@/types/packages";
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
        { success: false, error: "Only the Agency Owner can edit packages." },
        { status: 403 }
      );
    }

    const { id } = await params;
    const existing = await prisma.salesPackage.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ success: false, error: "Package not found" }, { status: 404 });
    }

    const body = await request.json();
    const nextItems =
      body.items !== undefined
        ? sanitizePackageItems(body.items)
        : sanitizePackageItems(safeJsonParse<any[]>(existing.itemsJson, []));

    if (nextItems.length === 0) {
      return NextResponse.json(
        { success: false, error: "At least one service item is required" },
        { status: 400 }
      );
    }

    const totalAmount = sumPackageItems(nextItems);

    const updated = await prisma.salesPackage.update({
      where: { id },
      data: {
        name: body.name !== undefined ? String(body.name).trim() || existing.name : existing.name,
        category:
          body.category !== undefined
            ? String(body.category || "Bundle").trim()
            : existing.category,
        brandId:
          body.brandId !== undefined
            ? body.brandId && body.brandId !== "all"
              ? String(body.brandId)
              : null
            : existing.brandId,
        description:
          body.description !== undefined
            ? body.description?.trim() || null
            : existing.description,
        itemsJson: JSON.stringify(nextItems),
        totalAmount,
        notes: body.notes !== undefined ? body.notes?.trim() || null : existing.notes,
      },
    });

    return NextResponse.json({
      success: true,
      package: {
        ...updated,
        items: nextItems,
      },
    });
  } catch (error) {
    return apiErrorResponse(error, "API packages/[id]/route.ts", "Failed to update package");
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
        { success: false, error: "Only the Agency Owner can delete packages." },
        { status: 403 }
      );
    }

    const { id } = await params;
    await prisma.salesPackage.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(error, "API packages/[id]/route.ts", "Failed to delete package");
  }
}
