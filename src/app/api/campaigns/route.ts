import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { canAccessBrand, getAllowedBrandIds } from "@/lib/accessControl";
import { resolveSessionActorLabel } from "@/lib/repIdentity";
import { apiErrorResponse } from "@/lib/apiError";

function safeParseJson(raw?: string | null): Record<string, any> {
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

export async function GET() {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const allowedBrands = await getAllowedBrandIds(sessionUser);
    const isSupervisor = sessionUser.role === "owner" || sessionUser.role === "sales_lead";
    const campaignWhere: any =
      allowedBrands === null
        ? {}
        : {
            OR: [
              { brandId: { in: allowedBrands } },
              ...(isSupervisor ? [{ brandId: null }] : []),
              { createdById: sessionUser.id },
            ],
          };

    let allowedExecLeadIds: Set<string> | null = null;
    if (allowedBrands !== null) {
      const accessibleLeads = await prisma.lead.findMany({
        where:
          sessionUser.role === "sales_lead"
            ? { OR: [{ brandId: { in: allowedBrands } }, { brandId: null }] }
            : sessionUser.role === "marketer"
            ? {
                AND: [
                  { OR: [{ brandId: { in: allowedBrands } }, { brandId: null }] },
                  { OR: [{ closerId: sessionUser.id }, { closerId: null }] },
                ],
              }
            : { closerId: sessionUser.id, brandId: { in: allowedBrands } },
        select: { id: true },
      });
      allowedExecLeadIds = new Set(accessibleLeads.map((l) => l.id));
    }

    const campaigns = await prisma.outreachCampaign.findMany({
      where: campaignWhere,
      orderBy: { createdAt: "desc" },
      include: {
        category: true,
        _count: { select: { executions: true } },
        executions: {
          orderBy: { executedAt: "desc" },
          take: 250,
        },
      },
    });

    return NextResponse.json({
      success: true,
      campaigns: campaigns.map(c => ({
        id: c.id,
        name: c.name,
        channel: c.channel,
        categoryId: c.categoryId,
        categoryName: c.category?.name || "Unassigned",
        brandId: c.brandId,
        status: c.status,
        config: safeParseJson(c.configJson),
        totalTargeted: c.totalTargeted,
        executedCount: c.executedCount,
        connectedOrDeliveredCount: c.connectedOrDeliveredCount,
        repliedOrPositiveCount: c.repliedOrPositiveCount,
        totalLogCount: c._count.executions,
        createdById: c.createdById,
        createdByName: c.createdByName,
        lastRunAt: c.lastRunAt ? c.lastRunAt.toISOString() : null,
        createdAt: c.createdAt.toISOString(),
        executions: c.executions
          .filter((e) => !allowedExecLeadIds || allowedExecLeadIds.has(e.leadId))
          .map(e => ({
          ...e,
          openedAt: e.openedAt ? e.openedAt.toISOString() : null,
          clickedAt: e.clickedAt ? e.clickedAt.toISOString() : null,
          executedAt: e.executedAt.toISOString(),
        })),
      })),
    });
  } catch (error) {
    return apiErrorResponse(error, "API campaigns/route.ts", "Failed to load campaigns");
  }
}

export async function POST(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const {
      name,
      channel = "email",
      categoryId = null,
      brandId = null,
      config = {},
    } = body;

    if (!name?.trim()) {
      return NextResponse.json({ success: false, error: "Campaign name is required" }, { status: 400 });
    }
    if (!["call", "text", "email"].includes(channel)) {
      return NextResponse.json({ success: false, error: "Channel must be call, text, or email" }, { status: 400 });
    }

    const normalizedBrandId = brandId && brandId !== "all" ? String(brandId) : null;
    if (!(await canAccessBrand(sessionUser, normalizedBrandId, true))) {
      return NextResponse.json({ success: false, error: "Forbidden: Brand access denied" }, { status: 403 });
    }

    const resolvedCatId = categoryId && categoryId !== "unassigned" ? categoryId : null;
    const actorLabel = await resolveSessionActorLabel(sessionUser, normalizedBrandId);

    const created = await prisma.outreachCampaign.create({
      data: {
        name: name.trim(),
        channel,
        categoryId: resolvedCatId,
        brandId: normalizedBrandId,
        status: "draft",
        configJson: JSON.stringify(config || {}),
        createdById: sessionUser.id,
        createdByName: actorLabel,
      },
      include: { category: true },
    });

    return NextResponse.json({
      success: true,
      campaign: {
        id: created.id,
        name: created.name,
        channel: created.channel,
        categoryId: created.categoryId,
        categoryName: created.category?.name || "Unassigned",
        brandId: created.brandId,
        status: created.status,
        config: safeParseJson(created.configJson),
        totalTargeted: 0,
        executedCount: 0,
        connectedOrDeliveredCount: 0,
        repliedOrPositiveCount: 0,
        createdById: created.createdById,
        createdByName: created.createdByName,
        lastRunAt: null,
        createdAt: created.createdAt.toISOString(),
        executions: [],
      },
    });
  } catch (error) {
    return apiErrorResponse(error, "API campaigns/route.ts", "Failed to create campaign");
  }
}
