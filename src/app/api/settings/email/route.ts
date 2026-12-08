import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { apiErrorResponse } from "@/lib/apiError";

export async function GET(request: NextRequest) {
  try {
    let settings = await prisma.emailSettings.findUnique({
      where: { id: "global-email-settings" },
    });

    if (!settings) {
      settings = await prisma.emailSettings.create({
        data: {
          id: "global-email-settings",
          providerType: "google_workspace",
          smtpHost: "smtp.gmail.com",
          smtpPort: 587,
          smtpEncryption: "starttls",
          defaultFromName: "Apex Ghostwriting Acquisitions",
          defaultFromEmail: "consulting@apexpublishers.com",
          defaultReplyToEmail: "ops@apexpublishers.com",
        },
      });
    }

    const brands = await prisma.brand.findMany({
      select: {
        id: true,
        name: true,
        primaryColor: true,
        defaultDomain: true,
        officialSupportEmail: true,
        officialPhoneDid: true,
        legalEntityName: true,
      },
      orderBy: { name: "asc" },
    });

    const existingAccounts = await prisma.brandEmailAccount.findMany();
    const accountMap: Record<string, any> = {};
    for (const acc of existingAccounts) {
      accountMap[acc.brandId] = acc;
    }

    // Ensure all brands have a BrandEmailAccount
    for (const b of brands) {
      if (!accountMap[b.id]) {
        const domain = b.defaultDomain || `${b.name.toLowerCase().replace(/[^a-z0-9]/g, "")}.com`;
        const newAcc = await prisma.brandEmailAccount.create({
          data: {
            brandId: b.id,
            brandName: b.name,
            fromEmail: b.officialSupportEmail || `publishing@${domain}`,
            fromName: `${b.name} Acquisitions`,
            replyToEmail: b.officialSupportEmail || `ops@${domain}`,
            spfRecord: "v=spf1 include:_spf.google.com ~all",
            dkimRecord: "k=rsa; p=MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQC3...",
            isSpfVerified: true,
            isDkimVerified: true,
          },
        });
        accountMap[b.id] = newAcc;
      }
    }

    return NextResponse.json({
      success: true,
      settings,
      brands,
      brandAccounts: accountMap,
    });
  } catch (error) {
    return apiErrorResponse(error, "API settings/email/route.ts", "Failed to load email settings");
  }
}

export async function PUT(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    if (sessionUser.role !== "owner") {
      return NextResponse.json(
        { success: false, error: "Only agency owners can modify email infrastructure settings." },
        { status: 403 }
      );
    }

    const body = await request.json();

    // 1. BRAND-SPECIFIC EMAIL ACCOUNT UPDATE
    if (body.scope === "brand" || body.brandId) {
      const brandId = body.brandId;
      if (!brandId) {
        return NextResponse.json({ success: false, error: "brandId is required" }, { status: 400 });
      }

      const updatedAccount = await prisma.brandEmailAccount.upsert({
        where: { brandId },
        update: {
          fromEmail: body.fromEmail,
          fromName: body.fromName,
          replyToEmail: body.replyToEmail,
          useCustomSmtp: Boolean(body.useCustomSmtp),
          smtpHost: body.smtpHost || null,
          smtpPort: body.smtpPort ? Number(body.smtpPort) : null,
          smtpEncryption: body.smtpEncryption || "starttls",
          smtpUsername: body.smtpUsername || null,
          smtpPassword: body.smtpPassword || null,
        },
        create: {
          brandId,
          brandName: body.brandName || "Brand",
          fromEmail: body.fromEmail,
          fromName: body.fromName,
          replyToEmail: body.replyToEmail,
          useCustomSmtp: Boolean(body.useCustomSmtp),
          smtpHost: body.smtpHost || null,
          smtpPort: body.smtpPort ? Number(body.smtpPort) : null,
          smtpEncryption: body.smtpEncryption || "starttls",
          smtpUsername: body.smtpUsername || null,
          smtpPassword: body.smtpPassword || null,
        },
      });

      return NextResponse.json({
        success: true,
        scope: "brand",
        brandAccount: updatedAccount,
        message: "Brand email account saved successfully",
      });
    }

    // 2. UNIVERSAL SMTP & DELIVERABILITY SETTINGS UPDATE
    const updated = await prisma.emailSettings.upsert({
      where: { id: "global-email-settings" },
      update: {
        providerType: body.providerType,
        smtpHost: body.smtpHost,
        smtpPort: body.smtpPort ? Number(body.smtpPort) : 587,
        smtpEncryption: body.smtpEncryption,
        smtpUsername: body.smtpUsername,
        smtpPassword: body.smtpPassword,
        defaultFromName: body.defaultFromName,
        defaultFromEmail: body.defaultFromEmail,
        defaultReplyToEmail: body.defaultReplyToEmail,
        enableOpenTracking: body.enableOpenTracking !== undefined ? Boolean(body.enableOpenTracking) : true,
        enableClickTracking: body.enableClickTracking !== undefined ? Boolean(body.enableClickTracking) : true,
        enableUnsubscribeFooter: body.enableUnsubscribeFooter !== undefined ? Boolean(body.enableUnsubscribeFooter) : true,
        maxEmailsPerHour: body.maxEmailsPerHour ? Number(body.maxEmailsPerHour) : 50,
        signatureHtml: body.signatureHtml,
      },
      create: {
        id: "global-email-settings",
        ...body,
      },
    });

    return NextResponse.json({
      success: true,
      scope: "universal",
      settings: updated,
      message: "Universal email infrastructure settings saved successfully",
    });
  } catch (error) {
    return apiErrorResponse(error, "API settings/email/route.ts", "Failed to update email settings");
  }
}
