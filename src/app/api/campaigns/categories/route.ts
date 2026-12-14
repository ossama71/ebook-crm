import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { getAllowedBrandIds } from "@/lib/accessControl";
import { resolveSessionActorLabel } from "@/lib/repIdentity";
import { apiErrorResponse } from "@/lib/apiError";

export async function GET() {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const allowedBrands = await getAllowedBrandIds(sessionUser);
    const leadScopeFilter: any =
      allowedBrands === null
        ? {}
        : sessionUser.role === "sales_lead"
        ? { OR: [{ brandId: { in: allowedBrands } }, { brandId: null }] }
        : sessionUser.role === "marketer"
        ? {
            AND: [
              { OR: [{ brandId: { in: allowedBrands } }, { brandId: null }] },
              { OR: [{ closerId: sessionUser.id }, { closerId: null }] },
            ],
          }
        : { closerId: sessionUser.id, brandId: { in: allowedBrands } };

    const categories = await prisma.campaignCategory.findMany({
      orderBy: { createdAt: "asc" },
      include: {
        _count: {
          select: {
            leads: {
              where: {
                pipelineStage: { in: ["Campaigns", "Newly Claimed"] },
                ...leadScopeFilter,
              },
            },
          },
        },
      },
    });

    const unassignedCount = await prisma.lead.count({
      where: {
        pipelineStage: { in: ["Campaigns", "Newly Claimed"] },
        campaignCategoryId: null,
        ...leadScopeFilter,
      },
    });

    return NextResponse.json({
      success: true,
      unassignedCount,
      categories: categories.map(c => ({
        id: c.id,
        name: c.name,
        description: c.description,
        color: c.color,
        createdById: c.createdById,
        createdByName: c.createdByName,
        leadCount: c._count.leads,
        createdAt: c.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    return apiErrorResponse(error, "API campaigns/categories/route.ts", "Failed to load campaign categories");
  }
}

export async function POST(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const { name, description, color = "indigo" } = body;
    const trimmedName = typeof name === "string" ? name.trim() : "";

    if (!trimmedName) {
      return NextResponse.json({ success: false, error: "Category name is required" }, { status: 400 });
    }
    if (trimmedName.toLowerCase() === "unassigned") {
      return NextResponse.json({ success: false, error: '"Unassigned" is a reserved default category' }, { status: 400 });
    }

    const existing = await prisma.campaignCategory.findFirst({
      where: { name: trimmedName },
    });
    if (existing) {
      return NextResponse.json({ success: false, error: "A category with this name already exists" }, { status: 409 });
    }

    const actorLabel = await resolveSessionActorLabel(sessionUser, null);
    const category = await prisma.campaignCategory.create({
      data: {
        name: trimmedName,
        description: typeof description === "string" && description.trim() ? description.trim() : null,
        color: color || "indigo",
        createdById: sessionUser.id,
        createdByName: actorLabel,
      },
    });

    return NextResponse.json({
      success: true,
      category: {
        ...category,
        leadCount: 0,
        createdAt: category.createdAt.toISOString(),
      },
    });
  } catch (error) {
    return apiErrorResponse(error, "API campaigns/categories/route.ts", "Failed to create campaign category");
  }
}
