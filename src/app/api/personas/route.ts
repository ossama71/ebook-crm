import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { apiErrorResponse } from "@/lib/apiError";

export async function GET(req: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const requestedUserId = req.nextUrl.searchParams.get("userId");
    const targetUserId =
      requestedUserId && requestedUserId !== sessionUser.id
        ? sessionUser.role === "owner"
          ? requestedUserId
          : null
        : sessionUser.id;

    if (!targetUserId) {
      return NextResponse.json(
        { success: false, error: "Only owners can view other team members' brand personas." },
        { status: 403 }
      );
    }

    const dbUser = await prisma.user.findUnique({
      where: { id: targetUserId },
      include: {
        brandPersonas: {
          include: {
            brand: {
              select: {
                id: true,
                name: true,
                primaryColor: true,
                defaultDomain: true,
              },
            },
          },
        },
      },
    });

    if (!dbUser) {
      return NextResponse.json({ success: false, error: "User not found" }, { status: 404 });
    }

    let allowedBrands: Array<{ id: string; name: string; primaryColor: string | null; defaultDomain: string | null }> = [];
    if (dbUser.role === "owner") {
      allowedBrands = await prisma.brand.findMany({
        select: { id: true, name: true, primaryColor: true, defaultDomain: true },
        orderBy: { name: "asc" },
      });
    } else {
      const assignedIds: string[] = dbUser.assignedBrandIds ? JSON.parse(dbUser.assignedBrandIds) : [];
      if (dbUser.assignedBrandId && !assignedIds.includes(dbUser.assignedBrandId)) {
        assignedIds.push(dbUser.assignedBrandId);
      }
      if (assignedIds.length > 0) {
        allowedBrands = await prisma.brand.findMany({
          where: { id: { in: assignedIds } },
          select: { id: true, name: true, primaryColor: true, defaultDomain: true },
          orderBy: { name: "asc" },
        });
      }
    }

    return NextResponse.json({
      success: true,
      allowedBrands,
      personas: dbUser.brandPersonas.map((p) => ({
        ...p,
        smtpPassword: p.smtpPassword ? "••••••••" : null,
        hasSmtpPassword: Boolean(p.smtpPassword),
      })),
    });
  } catch (error) {
    return apiErrorResponse(error, "API personas/route.ts", "Failed to load personas");
  }
}

export async function POST(req: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json();
    const {
      targetUserId,
      brandId,
      pseudonymName,
      pseudonymTitle,
      virtualPhoneDid,
      brandEmail,
      useCustomSmtp,
      smtpHost,
      smtpPort,
      smtpEncryption,
      smtpUsername,
      smtpPassword,
      isDefault,
    } = body;

    const effectiveUserId =
      targetUserId && targetUserId !== sessionUser.id ? targetUserId : sessionUser.id;

    if (effectiveUserId !== sessionUser.id && sessionUser.role !== "owner") {
      return NextResponse.json(
        { success: false, error: "Only agency owners can assign personas/emails for other reps." },
        { status: 403 }
      );
    }

    if (!brandId || !pseudonymName?.trim() || !pseudonymTitle?.trim()) {
      return NextResponse.json(
        { success: false, error: "Brand, pseudonym name, and corporate title are required." },
        { status: 400 }
      );
    }

    const dbUser = await prisma.user.findUnique({ where: { id: effectiveUserId } });
    if (!dbUser) {
      return NextResponse.json({ success: false, error: "User not found" }, { status: 404 });
    }

    if (dbUser.role !== "owner") {
      const assignedIds: string[] = dbUser.assignedBrandIds ? JSON.parse(dbUser.assignedBrandIds) : [];
      if (dbUser.assignedBrandId && !assignedIds.includes(dbUser.assignedBrandId)) {
        assignedIds.push(dbUser.assignedBrandId);
      }
      if (!assignedIds.includes(brandId)) {
        return NextResponse.json(
          { success: false, error: "Rep is not assigned to this brand." },
          { status: 403 }
        );
      }
    }

    const smtpData: Record<string, any> = {};
    if (typeof useCustomSmtp === "boolean") {
      smtpData.useCustomSmtp = useCustomSmtp;
      smtpData.smtpHost = useCustomSmtp ? smtpHost?.trim() || null : null;
      smtpData.smtpPort = useCustomSmtp && smtpPort ? Number(smtpPort) : null;
      smtpData.smtpEncryption = useCustomSmtp ? smtpEncryption || "starttls" : "starttls";
      smtpData.smtpUsername = useCustomSmtp ? smtpUsername?.trim() || null : null;
      if (useCustomSmtp && smtpPassword && !/^•+$/.test(String(smtpPassword))) {
        smtpData.smtpPassword = String(smtpPassword).trim();
      } else if (!useCustomSmtp) {
        smtpData.smtpPassword = null;
      }
    }

    const persona = await prisma.brandPersona.upsert({
      where: {
        userId_brandId: {
          userId: dbUser.id,
          brandId,
        },
      },
      update: {
        pseudonymName: pseudonymName.trim(),
        pseudonymTitle: pseudonymTitle.trim(),
        virtualPhoneDid: virtualPhoneDid?.trim() || null,
        brandEmail: brandEmail?.trim().toLowerCase() || null,
        isDefault: Boolean(isDefault),
        ...smtpData,
      },
      create: {
        userId: dbUser.id,
        brandId,
        pseudonymName: pseudonymName.trim(),
        pseudonymTitle: pseudonymTitle.trim(),
        virtualPhoneDid: virtualPhoneDid?.trim() || null,
        brandEmail: brandEmail?.trim().toLowerCase() || null,
        isDefault: Boolean(isDefault),
        useCustomSmtp: Boolean(useCustomSmtp),
        smtpHost: useCustomSmtp ? smtpHost?.trim() || null : null,
        smtpPort: useCustomSmtp && smtpPort ? Number(smtpPort) : null,
        smtpEncryption: smtpEncryption || "starttls",
        smtpUsername: useCustomSmtp ? smtpUsername?.trim() || null : null,
        smtpPassword:
          useCustomSmtp && smtpPassword && !/^•+$/.test(String(smtpPassword))
            ? String(smtpPassword).trim()
            : null,
      },
      include: {
        brand: {
          select: { id: true, name: true, primaryColor: true, defaultDomain: true },
        },
      },
    });

    return NextResponse.json({
      success: true,
      persona: {
        ...persona,
        smtpPassword: persona.smtpPassword ? "••••••••" : null,
      },
    });
  } catch (error) {
    return apiErrorResponse(error, "API personas/route.ts", "Failed to save persona");
  }
}
