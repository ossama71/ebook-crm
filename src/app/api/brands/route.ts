import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { getAllowedBrandIds } from "@/lib/accessControl";
import { apiErrorResponse } from "@/lib/apiError";
import { withResolvedTenant, DEFAULT_TENANT_ID } from "@/lib/tenantRequest";

const fullBrandsCache = new Map<string, { data: any[]; expiry: number }>();
const lightBrandsCache = new Map<string, { data: any[]; expiry: number }>();

function invalidateBrandsCache(tenantId?: string) {
  if (tenantId) {
    fullBrandsCache.delete(tenantId);
    lightBrandsCache.delete(tenantId);
  } else {
    fullBrandsCache.clear();
    lightBrandsCache.clear();
  }
}

export async function GET(req: NextRequest) {
  try {
    const isLight = req.nextUrl.searchParams.get("light") === "true";
    const explicitTenant = req.nextUrl.searchParams.get("tenant") || req.nextUrl.searchParams.get("t");
    const sessionUser = await getSessionUser();

    if (!isLight && !sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const tenantKey = isLight && explicitTenant ? req : sessionUser?.tenantId || DEFAULT_TENANT_ID;

    return await withResolvedTenant(tenantKey, async (tenantId) => {
      const now = Date.now();
      const cachedLight = lightBrandsCache.get(tenantId);
      const cachedFull = fullBrandsCache.get(tenantId);

      if (isLight && cachedLight && cachedLight.expiry > now) {
        return NextResponse.json({ success: true, count: cachedLight.data.length, brands: cachedLight.data });
      }
      if (!isLight && cachedFull && cachedFull.expiry > now) {
        const allowed = sessionUser ? await getAllowedBrandIds(sessionUser) : [];
        const scopedFull =
          allowed === null
            ? cachedFull.data
            : cachedFull.data.filter((b: any) => allowed.includes(b.id));
        return NextResponse.json({ success: true, count: scopedFull.length, brands: scopedFull });
      }

      let brands: any[] = [];
      try {
        if (isLight) {
          const rawBrands = await prisma.brand.findMany({
            select: {
              id: true,
              name: true,
              tagline: true,
              primaryColor: true,
              defaultDomain: true,
              chatConfig: {
                select: {
                  visitorAlertSound: true,
                  messageAlertSound: true,
                },
              },
            },
            orderBy: { name: "asc" },
          });
          brands = rawBrands.map(b => ({
            ...b,
            visitorAlertSound: b.chatConfig?.visitorAlertSound || "doorbell",
            messageAlertSound: b.chatConfig?.messageAlertSound || "chime_pulse",
          }));
          lightBrandsCache.set(tenantId, { data: brands, expiry: now + 20000 });
        } else {
          const rawBrands = await prisma.brand.findMany({
            include: {
              chatConfig: {
                select: {
                  widgetPrimaryColor: true,
                  visitorAlertSound: true,
                  messageAlertSound: true,
                },
              },
              _count: {
                select: {
                  leads: true,
                  visitors: true,
                  brandPersonas: true,
                },
              },
            },
            orderBy: { name: "asc" },
          });
          const allFullBrands = rawBrands.map(b => ({
            ...b,
            visitorAlertSound: b.chatConfig?.visitorAlertSound || "doorbell",
            messageAlertSound: b.chatConfig?.messageAlertSound || "chime_pulse",
          }));
          fullBrandsCache.set(tenantId, { data: allFullBrands, expiry: now + 10000 });

          const allowed = sessionUser ? await getAllowedBrandIds(sessionUser) : [];
          brands =
            allowed === null
              ? allFullBrands
              : allFullBrands.filter((b: any) => allowed.includes(b.id));
        }
      } catch {
        brands = [];
      }

      return NextResponse.json({ success: true, count: brands.length, brands });
    });
  } catch {
    return NextResponse.json({ success: true, count: 0, brands: [] });
  }
}

export async function POST(req: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser || sessionUser.role !== "owner") {
      return NextResponse.json(
        { success: false, error: "Only the Agency Owner can create new brands." },
        { status: 403 }
      );
    }

    const body = await req.json();
    const {
      name,
      tagline,
      primaryColor,
      defaultDomain,
      legalEntityName,
      registeredAddress,
      registeredCity,
      registeredState,
      registeredZip,
      officialPhoneDid,
      officialSupportEmail,
      officialContractsEmail,
      governingState,
      defaultSignerTitle,
    } = body;

    if (!name?.trim() || !defaultDomain?.trim()) {
      return NextResponse.json(
        { success: false, error: "Brand Name and Default Domain are required." },
        { status: 400 }
      );
    }

    const brand = await prisma.brand.create({
      data: {
        name: name.trim(),
        tagline: tagline?.trim() || "Full-Service Book Publishing & Editorial",
        primaryColor: primaryColor || "#4f46e5",
        defaultDomain: defaultDomain.trim().toLowerCase(),
        legalEntityName: legalEntityName?.trim() || `${name.trim()} LLC`,
        registeredAddress: registeredAddress?.trim() || "1209 Orange Street, Suite 400",
        registeredCity: registeredCity?.trim() || "Wilmington",
        registeredState: registeredState?.trim() || "DE",
        registeredZip: registeredZip?.trim() || "19801",
        officialPhoneDid: officialPhoneDid?.trim() || "+1 (302) 555-0100",
        officialSupportEmail: officialSupportEmail?.trim() || `support@${defaultDomain.trim().toLowerCase()}`,
        officialContractsEmail: officialContractsEmail?.trim() || `contracts@${defaultDomain.trim().toLowerCase()}`,
        governingState: governingState?.trim() || "State of Delaware",
        defaultSignerTitle: defaultSignerTitle?.trim() || "Managing Director & Authorized Legal Signatory",
      },
    });

    invalidateBrandsCache(sessionUser.tenantId || DEFAULT_TENANT_ID);
    return NextResponse.json({ success: true, brand }, { status: 201 });
  } catch (error) {
    return apiErrorResponse(error, "API brands/route.ts", "Failed to create brand");
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser || sessionUser.role !== "owner") {
      return NextResponse.json(
        { success: false, error: "Only the Agency Owner can update brands." },
        { status: 403 }
      );
    }

    const body = await req.json();
    const { brands } = body;

    if (Array.isArray(brands)) {
      for (const b of brands) {
        if (!b.id) continue;
        try {
          await prisma.brand.update({
            where: { id: b.id },
            data: {
              name: b.name?.trim(),
              primaryColor: b.primaryColor?.trim() || "#4f46e5",
              tagline: b.tagline?.trim(),
              defaultDomain: b.defaultDomain?.trim().toLowerCase(),
              legalEntityName: b.legalEntityName?.trim(),
              registeredAddress: b.registeredAddress?.trim(),
              registeredCity: b.registeredCity?.trim(),
              registeredState: b.registeredState?.trim(),
              registeredZip: b.registeredZip?.trim(),
              officialPhoneDid: b.officialPhoneDid?.trim(),
              officialSupportEmail: b.officialSupportEmail?.trim(),
              officialContractsEmail: b.officialContractsEmail?.trim(),
              governingState: b.governingState?.trim(),
              defaultSignerTitle: b.defaultSignerTitle?.trim(),
            },
          });

          // Also keep chatConfig widgetPrimaryColor and sound alert preferences in sync
          const visitorSound = typeof b.visitorAlertSound === "string" && b.visitorAlertSound.trim()
            ? b.visitorAlertSound.trim()
            : undefined;
          const messageSound = typeof b.messageAlertSound === "string" && b.messageAlertSound.trim()
            ? b.messageAlertSound.trim()
            : undefined;

          await prisma.brandChatConfig.upsert({
            where: { brandId: b.id },
            create: {
              brandId: b.id,
              widgetPrimaryColor: b.primaryColor?.trim() || "#4f46e5",
              visitorAlertSound: visitorSound || "doorbell",
              messageAlertSound: messageSound || "chime_pulse",
            },
            update: {
              widgetPrimaryColor: b.primaryColor?.trim() || "#4f46e5",
              ...(visitorSound ? { visitorAlertSound: visitorSound } : {}),
              ...(messageSound ? { messageAlertSound: messageSound } : {}),
            },
          });
        } catch {
          // ignore individual update errors
        }
      }
    }

    invalidateBrandsCache(sessionUser.tenantId || DEFAULT_TENANT_ID);
    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(error, "API brands/route.ts", "Failed to update brands");
  }
}

