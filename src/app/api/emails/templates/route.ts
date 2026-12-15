import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/auth";
import { apiErrorResponse } from "@/lib/apiError";
import { getCurrentTenantId } from "@/lib/tenantContext";
import { sanitizeEmailHtml } from "@/lib/emailHtml";

const DEFAULT_TEMPLATES = [
  {
    category: "Sales Pitches & Scope",
    title: "Executive Ghostwriting & Amazon KDP Scope",
    description: "Standard executive package scope proposal with 65k-word milestone schedule.",
    subject: "Executive Ghostwriting & Publishing Scope | {{publishing_brand}}",
    bodyHtml: `<p>Dear {{author_first_name}},</p>
<p>Thank you for taking the time to share the vision for <strong>"{{book_title}}"</strong> with our acquisitions team.</p>
<p>Based on your timeline and literary goals in {{genre}}, we have customized our full-service ghostwriting and global publishing roadmap for you:</p>
<ol>
  <li><strong>Senior Voice-Match Phase:</strong> Dedicated 1-on-1 recorded voice interviews with our lead writer.</li>
  <li><strong>Developmental Editing:</strong> Structural arc refinement, character/thematic pacing, and professional line polish.</li>
  <li><strong>Interior Typesetting & Custom Cover:</strong> Ready for Amazon KDP, IngramSpark global distribution, and hardcover.</li>
  <li><strong>Total Contract Value:</strong> <span style="color: #047857; font-weight: bold;">{{deal_value}}</span> (Initiation Deposit: <span style="background-color: #fef08a; font-weight: bold; padding: 2px 4px;">{{deposit_amount}}</span> to secure your writer's calendar).</li>
</ol>
<p>Attached is our full editorial breakdown and sample chapters from recently published works in your genre.</p>
<p>Please let me know if you would like to review the agreement, or dial my direct line at <strong style="color: #059669;">{{closer_did_phone}}</strong>.</p>`,
    defaultAttachmentsJson: JSON.stringify([
      { name: "Executive-Ghostwriting-Sample-Chapters.pdf", size: "2.8 MB", isOfficial: true },
      { name: "Amazon-KDP-Hardcover-Distribution-Roadmap.pdf", size: "1.4 MB", isOfficial: true },
    ]),
    isSystem: true,
  },
  {
    category: "Legal & NDA",
    title: "Mutual NDA & IP Protection Request",
    description: "Confidentiality agreement protecting client rights & intellectual property.",
    subject: "Mutual Non-Disclosure & Intellectual Property Agreement | {{publishing_brand}}",
    bodyHtml: `<p>Dear {{author_first_name}},</p>
<p>Before we review your project outline and materials for <strong>"{{book_title}}"</strong>, <strong>{{publishing_brand}}</strong> has generated our standard Mutual Non-Disclosure Agreement for your protection.</p>
<p><strong>Key protections included:</strong></p>
<ul>
  <li><strong style="color: #047857;">100% Copyright Retention:</strong> You retain complete ownership of all characters, concepts, and written words.</li>
  <li><strong style="color: #047857;">100% Royalty Ownership:</strong> You keep all royalties generated across retail channels.</li>
  <li><strong style="color: #4338ca;">Strict Confidentiality:</strong> All interview transcripts and recordings remain strictly confidential under our mutual NDA terms.</li>
</ul>
<p>Please review the attached PDF countersigned by our operations department. Once confirmed, we can proceed safely with our phone consultation.</p>`,
    defaultAttachmentsJson: JSON.stringify([
      { name: "Mutual-NDA-Delaware-Governing.pdf", size: "640 KB", isOfficial: true },
    ]),
    isSystem: true,
  },
  {
    category: "Deposits & Invoicing",
    title: "50% Milestone Deposit Invoice & Stripe Link",
    description: "Official deposit link to lock in the writer and initiate Chapter 1 interviews.",
    subject: "Initiation Deposit & Scope Confirmation: '{{book_title}}' | {{publishing_brand}}",
    bodyHtml: `<p>Dear {{author_first_name}},</p>
<p>Thank you for confirming your publishing package for <strong>"{{book_title}}"</strong>! We are thrilled to welcome you to <strong>{{publishing_brand}}</strong>.</p>
<p>As agreed, your project total is <strong>{{deal_value}}</strong>, structured into two equal milestone payments. Your 50% initiation deposit of <span style="background-color: #fef08a; font-weight: bold; padding: 2px 4px;">{{deposit_amount}}</span> secures your assigned head ghostwriter and kicks off our initial voice-matching interview.</p>
<p>Once completed, our editorial onboarding specialist will dispatch your Chapter 1 questionnaire within 2 business hours.</p>`,
    defaultAttachmentsJson: JSON.stringify([
      { name: "Official-50-Percent-Deposit-Invoice.pdf", size: "420 KB", isOfficial: true },
      { name: "Master-Publishing-Sales-Agreement.pdf", size: "1.1 MB", isOfficial: true },
    ]),
    isSystem: true,
  },
  {
    category: "Onboarding",
    title: "Missed Voice Consultation Follow-up",
    description: "Polite follow-up for missed calls with closer's direct DID phone number.",
    subject: "Missed Call / Rescheduling our Voice Consultation | {{closer_persona_name}} ({{publishing_brand}})",
    bodyHtml: `<p>Hi {{author_first_name}},</p>
<p>I just tried calling your direct phone ({{author_phone}}) at our scheduled consultation time to discuss the publishing scope for <strong>"{{book_title}}"</strong>, but was unable to connect.</p>
<p>I know how busy your schedule can get. I would love to ensure we get your questions answered regarding our ghostwriting process and distribution timeline.</p>
<p>Whenever you are free, please dial my direct desk phone at <strong>{{closer_did_phone}}</strong> or reply with a new time that works best for you.</p>`,
    defaultAttachmentsJson: JSON.stringify([
      { name: "Executive-Ghostwriting-Sample-Chapters.pdf", size: "2.8 MB", isOfficial: true },
    ]),
    isSystem: true,
  },
];

const seedingTemplatesByTenant = new Map<string, Promise<void>>();

export async function GET() {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    let templates = await prisma.dbEmailTemplate.findMany({
      orderBy: { createdAt: "asc" },
    });

    if (templates.length === 0) {
      const tenantKey = getCurrentTenantId() || sessionUser.tenantId || "omni-tenant-01";
      let seedPromise = seedingTemplatesByTenant.get(tenantKey);
      if (!seedPromise) {
        seedPromise = (async () => {
          const count = await prisma.dbEmailTemplate.count();
          if (count === 0) {
            for (const tpl of DEFAULT_TEMPLATES) {
              await prisma.dbEmailTemplate.create({ data: tpl });
            }
          }
        })().finally(() => {
          seedingTemplatesByTenant.delete(tenantKey);
        });
        seedingTemplatesByTenant.set(tenantKey, seedPromise);
      }
      await seedPromise;
      templates = await prisma.dbEmailTemplate.findMany({
        orderBy: { createdAt: "asc" },
      });
    }

    return NextResponse.json({ success: true, templates });
  } catch (error) {
    return apiErrorResponse(error, "API emails/templates/route.ts", "Failed to load templates");
  }
}

export async function POST(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    if (sessionUser.role !== "owner" && sessionUser.role !== "sales_lead") {
      return NextResponse.json(
        { success: false, error: "Only the Company Owner or Sales Team Lead can create shared email templates." },
        { status: 403 }
      );
    }

    const body = await request.json();
    const { category, title, description, subject, bodyHtml, defaultAttachmentsJson, brandId } = body;

    if (
      typeof title !== "string" ||
      typeof subject !== "string" ||
      typeof bodyHtml !== "string" ||
      !title.trim() ||
      !subject.trim() ||
      !bodyHtml.trim()
    ) {
      return NextResponse.json(
        { success: false, error: "Title, subject, and body are required" },
        { status: 400 }
      );
    }

    let validatedAttachmentsJson: string | null = null;
    if (typeof defaultAttachmentsJson === "string" && defaultAttachmentsJson.trim()) {
      try {
        const parsed = JSON.parse(defaultAttachmentsJson);
        if (!Array.isArray(parsed)) throw new Error("Invalid attachments");
        validatedAttachmentsJson = JSON.stringify(parsed);
      } catch {
        return NextResponse.json(
          { success: false, error: "Invalid defaultAttachmentsJson array." },
          { status: 400 }
        );
      }
    }

    const tpl = await prisma.dbEmailTemplate.create({
      data: {
        brandId: typeof brandId === "string" && brandId.trim() ? brandId.trim() : null,
        category: typeof category === "string" && category.trim() ? category.trim() : "Custom",
        title: title.trim(),
        description: typeof description === "string" && description.trim() ? description.trim() : null,
        subject: subject.trim(),
        bodyHtml: sanitizeEmailHtml(bodyHtml),
        defaultAttachmentsJson: validatedAttachmentsJson,
        isSystem: false,
      },
    });

    return NextResponse.json({ success: true, template: tpl });
  } catch (error) {
    return apiErrorResponse(error, "API emails/templates/route.ts", "Failed to create template");
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    if (sessionUser.role !== "owner" && sessionUser.role !== "sales_lead") {
      return NextResponse.json(
        { success: false, error: "Only the Company Owner or Sales Team Lead can modify shared email templates." },
        { status: 403 }
      );
    }

    const body = await request.json();
    const { id, category, title, description, subject, bodyHtml, defaultAttachmentsJson } = body;

    if (typeof id !== "string" || !id.trim()) {
      return NextResponse.json({ success: false, error: "Template id is required" }, { status: 400 });
    }

    const existing = await prisma.dbEmailTemplate.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ success: false, error: "Template not found" }, { status: 404 });
    }
    if (existing.isSystem) {
      return NextResponse.json(
        { success: false, error: "System templates cannot be modified; save as a new template instead" },
        { status: 400 }
      );
    }

    if (
      typeof title !== "string" ||
      typeof subject !== "string" ||
      typeof bodyHtml !== "string" ||
      !title.trim() ||
      !subject.trim() ||
      !bodyHtml.trim()
    ) {
      return NextResponse.json(
        { success: false, error: "Title, subject, and body are required" },
        { status: 400 }
      );
    }

    const updated = await prisma.dbEmailTemplate.update({
      where: { id },
      data: {
        category: typeof category === "string" && category.trim() ? category.trim() : existing.category,
        title: title.trim(),
        description:
          description !== undefined
            ? typeof description === "string" && description.trim()
              ? description.trim()
              : null
            : existing.description,
        subject: subject.trim(),
        bodyHtml: sanitizeEmailHtml(bodyHtml),
        defaultAttachmentsJson:
          defaultAttachmentsJson !== undefined
            ? defaultAttachmentsJson || null
            : existing.defaultAttachmentsJson,
      },
    });

    return NextResponse.json({ success: true, template: updated });
  } catch (error) {
    return apiErrorResponse(error, "API emails/templates/route.ts", "Failed to update template");
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }
    if (sessionUser.role !== "owner" && sessionUser.role !== "sales_lead") {
      return NextResponse.json(
        { success: false, error: "Only the Company Owner or Sales Team Lead can delete shared email templates." },
        { status: 403 }
      );
    }

    const id = request.nextUrl.searchParams.get("id");
    if (!id) {
      return NextResponse.json({ success: false, error: "Template id required" }, { status: 400 });
    }
    const existing = await prisma.dbEmailTemplate.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ success: false, error: "Template not found" }, { status: 404 });
    }
    if (existing.isSystem) {
      return NextResponse.json({ success: false, error: "System templates cannot be deleted" }, { status: 400 });
    }
    await prisma.dbEmailTemplate.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (error) {
    return apiErrorResponse(error, "API emails/templates/route.ts", "Failed to delete template");
  }
}
