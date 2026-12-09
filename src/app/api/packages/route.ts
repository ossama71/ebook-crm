import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { getAllowedBrandIds, safeJsonParse } from "@/lib/accessControl";
import { sanitizePackageItems, sumPackageItems, type PackageLineItem } from "@/types/packages";
import { apiErrorResponse } from "@/lib/apiError";

function mapDbPackage(pkg: any) {
  const items: PackageLineItem[] = sanitizePackageItems(safeJsonParse<any[]>(pkg.itemsJson, []));
  return {
    ...pkg,
    items,
    totalAmount: items.length > 0 ? sumPackageItems(items) : Number(pkg.totalAmount) || 0,
  };
}

export async function GET() {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const allowedBrands = await getAllowedBrandIds(sessionUser);
    const rows = await prisma.salesPackage.findMany({
      where: allowedBrands !== null ? { OR: [{ brandId: null }, { brandId: { in: allowedBrands } }] } : undefined,
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json({
      success: true,
      packages: rows.map(mapDbPackage),
    });
  } catch (error) {
    return apiErrorResponse(error, "API packages/route.ts", "Failed to load packages");
  }
}

export async function POST(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    if (sessionUser.role !== "owner") {
      return NextResponse.json(
        { success: false, error: "Only the Agency Owner can create packages." },
        { status: 403 }
      );
    }

    const body = await request.json();
    const { name, category, brandId, description, items, notes } = body;

    if (!String(name || "").trim()) {
      return NextResponse.json({ success: false, error: "Package name is required" }, { status: 400 });
    }

    const cleanItems = sanitizePackageItems(items);
    if (cleanItems.length === 0) {
      return NextResponse.json(
        { success: false, error: "Add at least one service line item" },
        { status: 400 }
      );
    }

    const totalAmount = sumPackageItems(cleanItems);

    const created = await prisma.salesPackage.create({
      data: {
        name: String(name).trim(),
        category: String(category || "Bundle").trim() || "Bundle",
        brandId: brandId && brandId !== "all" ? String(brandId) : null,
        description: description ? String(description).trim() : null,
        itemsJson: JSON.stringify(cleanItems),
        totalAmount,
        notes: notes ? String(notes).trim() : null,
        createdById: sessionUser.id,
        createdByName: sessionUser.realFullName,
      },
    });

    return NextResponse.json({
      success: true,
      package: mapDbPackage(created),
    });
  } catch (error) {
    return apiErrorResponse(error, "API packages/route.ts", "Failed to create package");
  }
}
