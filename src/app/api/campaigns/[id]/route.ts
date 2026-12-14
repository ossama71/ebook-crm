import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { canAccessBrand } from "@/lib/accessControl";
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

    const { id } = await params;
    const existing = await prisma.outreachCampaign.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ success: false, error: "Campaign not found" }, { status: 404 });
    }
    const isSupervisor = sessionUser.role === "owner" || sessionUser.role === "sales_lead";
    if (
      sessionUser.role !== "owner" &&
      !(
        (isSupervisor || existing.createdById === sessionUser.id) &&
        (await canAccessBrand(sessionUser, existing.brandId, existing.createdById === sessionUser.id))
      )
    ) {
      return NextResponse.json(
        { success: false, error: "Forbidden: Only supervisors or the campaign creator can edit this campaign." },
        { status: 403 }
      );
    }

    const body = await request.json();
    const { name, status, categoryId, brandId, config } = body;

    const allowedStatuses = new Set(["active", "paused", "running", "completed", "draft"]);
    if (status !== undefined && !allowedStatuses.has(String(status))) {
      return NextResponse.json({ success: false, error: "Invalid campaign status" }, { status: 400 });
    }

    const data: any = {};
    if (typeof name === "string" && name.trim()) data.name = name.trim();
    if (typeof status === "string") data.status = status;
    if (categoryId !== undefined) {
      if (categoryId && categoryId !== "unassigned") {
        const catExists = await prisma.campaignCategory
          .findUnique({ where: { id: String(categoryId) }, select: { id: true } })
          .catch(() => null);
        if (!catExists) {
          return NextResponse.json({ success: false, error: "Campaign category not found" }, { status: 404 });
        }
        data.categoryId = catExists.id;
      } else {
        data.categoryId = null;
      }
    }
    if (brandId !== undefined) {
      const nextBrandId = brandId && brandId !== "all" ? String(brandId) : null;
      if (!(await canAccessBrand(sessionUser, nextBrandId, true))) {
        return NextResponse.json({ success: false, error: "Forbidden: Brand access denied" }, { status: 403 });
      }
      data.brandId = nextBrandId;
    }
    if (config !== undefined) data.configJson = JSON.stringify(config);

    const updated = await prisma.outreachCampaign.update({
      where: { id },
      data,
      include: { category: true },
    });

    return NextResponse.json({
      success: true,
      campaign: {
        ...updated,
        categoryName: updated.category?.name || "Unassigned",
        config: updated.configJson ? JSON.parse(updated.configJson) : {},
      },
    });
  } catch (error) {
    return apiErrorResponse(error, "API campaigns/[id]/route.ts", "Failed to update campaign");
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
        { success: false, error: "Only the Agency Owner can delete campaigns." },
        { status: 403 }
      );
    }

    const { id } = await params;
    await prisma.outreachCampaign.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(error, "API campaigns/[id]/route.ts", "Failed to delete campaign");
  }
}
