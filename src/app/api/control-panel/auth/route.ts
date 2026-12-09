import { NextRequest, NextResponse } from "next/server";
import {
  CONTROL_COOKIE_NAME,
  isControlAdminAuthenticated,
  signControlToken,
} from "@/lib/auth";
import {
  getControlAdminState,
  logControlActivity,
  setupControlAdmin,
  verifyControlAdminCredentials,
} from "@/lib/masterDb";
import { apiErrorResponse } from "@/lib/apiError";

export async function GET() {
  try {
    const state = await getControlAdminState();
    const authCheck = await isControlAdminAuthenticated();
    return NextResponse.json({
      success: true,
      configured: state.isConfigured,
      authenticated: authCheck.ok,
      adminEmail: authCheck.ok ? authCheck.email || state.adminEmail : null,
    });
  } catch (error) {
    return apiErrorResponse(error, "API control-panel/auth GET", "Failed to check control panel auth state");
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const email = String(body?.email || "").trim().toLowerCase();
    const password = String(body?.password || "");
    const action = body?.action || "login";

    if (!email || !email.includes("@") || password.length < 6) {
      return NextResponse.json(
        { success: false, error: "Valid email and password (minimum 6 characters) are required." },
        { status: 400 }
      );
    }

    const state = await getControlAdminState();

    // Bootstrap first-time Super Admin if not yet configured
    if (!state.isConfigured || action === "setup") {
      if (state.isConfigured) {
        return NextResponse.json(
          { success: false, error: "Super Admin credentials are already initialized. Please sign in." },
          { status: 409 }
        );
      }

      await setupControlAdmin(email, password);
      const token = await signControlToken(email);
      await logControlActivity({
        action: "control_panel.admin_initialized",
        details: `Initial Super Admin operator (${email}) initialized Control Panel`,
        status: "ok",
      });

      const response = NextResponse.json({
        success: true,
        adminEmail: email,
        message: "Super Admin Control Panel initialized.",
      });
      response.cookies.set(CONTROL_COOKIE_NAME, token, {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: 60 * 60 * 24,
      });
      return response;
    }

    const check = await verifyControlAdminCredentials(email, password);
    if (!check.ok) {
      await logControlActivity({
        action: "control_panel.login_failed",
        details: `Invalid super-admin credentials attempt (${email})`,
        status: "error",
      });
      return NextResponse.json(
        { success: false, error: "Invalid Super Admin email or password." },
        { status: 401 }
      );
    }

    const signedEmail = check.adminEmail || email;
    const token = await signControlToken(signedEmail);
    await logControlActivity({
      action: "control_panel.login",
      details: `Signed into Super Admin Control Panel (${signedEmail})`,
      status: "ok",
    });

    const response = NextResponse.json({
      success: true,
      adminEmail: signedEmail,
    });
    response.cookies.set(CONTROL_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24,
    });
    return response;
  } catch (error) {
    return apiErrorResponse(error, "API control-panel/auth POST", "Control panel authentication failed");
  }
}

export async function DELETE() {
  const response = NextResponse.json({ success: true });
  response.cookies.set(CONTROL_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
  return response;
}
