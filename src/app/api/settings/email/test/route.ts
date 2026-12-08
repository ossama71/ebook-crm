import { NextRequest, NextResponse } from "next/server";
import { testSmtpConfiguration } from "@/lib/email";
import { getSessionUser } from "@/lib/auth";
import { apiErrorResponse } from "@/lib/apiError";
import { sanitizeErrorText } from "@/lib/errorMessages";

export async function POST(request: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const { host, port, encryption, username, password, fromEmail, fromName, testRecipient, brandName } = body;

    if (!host) {
      return NextResponse.json({ success: false, error: "SMTP Host is required" }, { status: 400 });
    }

    const result = await testSmtpConfiguration({
      host,
      port: Number(port) || 587,
      encryption: encryption || "starttls",
      username: username || undefined,
      password: password || undefined,
      fromEmail: fromEmail || "consulting@apexpublishers.com",
      fromName: fromName || "Apex Ghostwriting Acquisitions",
      testRecipient: testRecipient || undefined,
      brandName: brandName || "Apex Ghostwriting",
    });

    return NextResponse.json({
      success: result.success,
      diagnostics: result.diagnostics,
      error: result.error ? sanitizeErrorText(result.error, "SMTP connection test failed. Please check host, port, and credentials.") : undefined,
      latencyMs: result.latencyMs,
      messageId: result.messageId,
    });
  } catch (error: any) {
    return apiErrorResponse(error, "POST /api/settings/email/test", "Failed to execute SMTP connection test.");
  }
}
