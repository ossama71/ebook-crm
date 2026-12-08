import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { apiErrorResponse } from "@/lib/apiError";

const DEFAULT_CAMPAIGNS = [
  {
    title: "New Inbound Lead 3-Touch Fast Cadence",
    description: "Rapid high-conversion front cadence targeting warm authors within 72 hours of inquiry.",
    targetBrand: "All Brands",
    triggerEvent: "Inbound Lead Claimed / Form Submitted",
    status: "active",
    enrolledCount: 42,
    deliveryRate: "98.4%",
    openRate: "68.2%",
    replyRate: "39.1%",
    enrolledLeadIds: JSON.stringify(["lead-101", "lead-102"]),
    stepsJson: JSON.stringify([
      {
        stepNumber: 1,
        delayText: "Instant (0m)",
        subject: "Welcome to {{publishing_brand}} — Your Manuscript Scope for '{{book_title}}'",
        bodyTemplate: "<p>Dear {{author_first_name}},</p><p>Thank you for reaching out to <strong>{{publishing_brand}}</strong>. Our senior editorial team has reviewed your preliminary submission for <strong>'{{book_title}}'</strong> ({{genre}}).</p><p>Attached is our Ghostwriting &amp; Publishing Roadmap showing how we guide authors from concept to Amazon KDP Hardcover distribution.</p><p>I will reach out shortly to discuss your timeline!</p><p>{{closer_persona_name}} (DID: {{closer_did_phone}})</p>",
        suggestedAttachments: ["Amazon-KDP-Hardcover-Distribution-Roadmap.pdf"],
        openRate: "82.5%",
        replyRate: "48.2%",
      },
      {
        stepNumber: 2,
        delayText: "+24 Hours",
        subject: "Voice Matching Interview Availability for '{{book_title}}'",
        bodyTemplate: "<p>Hi {{author_first_name}},</p><p>Following up on my previous note. Our lead ghostwriter in {{genre}} currently has 1 client slot open for this quarter.</p><p>Could we set up a 15-minute voice consultation tomorrow? You can reach me directly at <strong>{{closer_did_phone}}</strong>.</p><p>Best,<br/>{{closer_persona_name}}</p>",
        suggestedAttachments: ["Executive-Ghostwriting-Sample-Chapters.pdf"],
        openRate: "66.0%",
        replyRate: "37.5%",
      },
      {
        stepNumber: 3,
        delayText: "+72 Hours",
        subject: "Mutual NDA & Milestone Guarantee for '{{book_title}}'",
        bodyTemplate: "<p>Dear {{author_first_name}},</p><p>To ensure your complete peace of mind, I have prepared a countersigned Delaware Mutual Non-Disclosure Agreement for <strong>'{{book_title}}'</strong>.</p><p>Your creative ideas and 100% royalties are legally protected from day one. Please find the document attached.</p><p>Warmly,<br/>{{closer_persona_name}}</p>",
        suggestedAttachments: ["Mutual-NDA-Delaware-Governing.pdf"],
        openRate: "56.1%",
        replyRate: "31.6%",
      },
    ]),
  },
  {
    title: "No-Show Phone Reschedule & Recovery Drip",
    description: "Recovers missed voice consultation appointments with direct DID callbacks and flexible times.",
    targetBrand: "All Brands",
    triggerEvent: "Appointment Status = No Show / Ghosted",
    status: "active",
    enrolledCount: 28,
    deliveryRate: "99.1%",
    openRate: "74.0%",
    replyRate: "42.8%",
    enrolledLeadIds: JSON.stringify(["lead-103"]),
    stepsJson: JSON.stringify([
      {
        stepNumber: 1,
        delayText: "+15 Minutes post-missed call",
        subject: "Sorry I missed you on the phone, {{author_first_name}}!",
        bodyTemplate: "<p>Hi {{author_first_name}},</p><p>I just attempted to ring you for our scheduled voice call regarding <strong>'{{book_title}}'</strong>. I realize unexpected deadlines arise!</p><p>Whenever you are free, feel free to call my direct desk phone at <strong>{{closer_did_phone}}</strong> or reply with a new time.</p><p>Best,<br/>{{closer_persona_name}}</p>",
        suggestedAttachments: [],
        openRate: "78.4%",
        replyRate: "46.2%",
      },
    ]),
  },
];

export async function GET() {
  try {
    const campaigns = await prisma.dbEmailCampaign.findMany({
      orderBy: { createdAt: "asc" },
    });

    return NextResponse.json({ success: true, campaigns });
  } catch (error) {
    return apiErrorResponse(error, "API emails/campaigns/route.ts", "Failed to load campaigns");
  }
}
