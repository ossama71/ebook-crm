import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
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
    if (sessionUser.role === "sales_rep") {
      return NextResponse.json(
        { success: false, error: "Only supervisors, marketers, or the Company Owner can rename campaign categories." },
        { status: 403 }
      );
    }

    const { id } = await params;
    const body = await request.json();
    const { name, description, color } = body;

    const updateData: any = {};
    if (typeof name === "string" && name.trim()) {
      if (name.trim().toLowerCase() === "unassigned") {
        return NextResponse.json({ success: false, error: '"Unassigned" is reserved' }, { status: 400 });
      }
      updateData.name = name.trim();
    }
    if (description !== undefined) {
      updateData.description = typeof description === "string" && description.trim() ? description.trim() : null;
    }
    if (typeof color === "string" && color.trim()) {
      updateData.color = color.trim();
    }

    const updated = await prisma.campaignCategory.update({
      where: { id },
      data: updateData,
    });

    return NextResponse.json({ success: true, category: updated });
  } catch (error) {
    return apiErrorResponse(error, "API campaigns/categories/[id]/route.ts", "Failed to update category");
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
    if (sessionUser.role === "sales_rep") {
      return NextResponse.json(
        { success: false, error: "Only supervisors, marketers, or the Company Owner can rename campaign categories." },
        { status: 403 }
      );
    }
    if (sessionUser.role !== "owner") {
      return NextResponse.json(
        { success: false, error: "Only the Agency Owner can delete campaign categories." },
        { status: 403 }
      );
    }

    const { id } = await params;

    // Move leads safely back to Unassigned (campaignCategoryId = null) before deleting category
    await prisma.lead.updateMany({
      where: { campaignCategoryId: id },
      data: { campaignCategoryId: null },
    });

    await prisma.campaignCategory.delete({
      where: { id },
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(error, "API campaigns/categories/[id]/route.ts", "Failed to delete category");
  }
}
