import { NextRequest, NextResponse } from "next/server";
import { extractRawErrorText, mapKnownTechnicalError, sanitizeErrorText } from "./errorMessages";
import { TenantDatabaseError, TenantSuspendedError } from "./tenantDb";
import { TenantNotFoundError } from "./tenantRequest";

export interface ResolvedServerError {
  message: string;
  status: number;
  code: string;
}

/**
 * Inspects any server-side exception (Prisma, JSON parse, SMTP, AI SDK, Node I/O, etc.)
 * and returns a safe HTTP status code + user-friendly message without exposing internals.
 */
export function resolveServerError(
  error: unknown,
  fallbackMessage = "An unexpected server error occurred. Please try again."
): ResolvedServerError {
  if (error instanceof TenantNotFoundError) {
    return {
      message: error.message,
      status: 404,
      code: "TENANT_NOT_FOUND",
    };
  }
  if (error instanceof TenantSuspendedError) {
    return {
      message: error.message,
      status: 403,
      code: "TENANT_SUSPENDED",
    };
  }
  if (error instanceof TenantDatabaseError) {
    return {
      message: error.message,
      status: 503,
      code: "TENANT_DB_UNAVAILABLE",
    };
  }
  if (error instanceof SyntaxError) {
    return {
      message: "Invalid request format submitted. Please check your data and try again.",
      status: 400,
      code: "INVALID_JSON",
    };
  }

  const raw = extractRawErrorText(error);
  const errCode =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code?: unknown }).code || "")
      : "";

  const combined = `${errCode} ${raw}`.trim();
  if (combined) {
    const mapped = mapKnownTechnicalError(combined, fallbackMessage);
    if (mapped) {
      return mapped;
    }
  }

  // Known SMTP / Auth / AI upstream issues
  const lower = raw.toLowerCase();
  if (lower.includes("invalid login") || lower.includes("535 ") || lower.includes("authentication failed")) {
    return {
      message: "Email server authentication failed. Please verify the SMTP username and password.",
      status: 400,
      code: "SMTP_AUTH_FAILED",
    };
  }
  if (lower.includes("api key") && (lower.includes("invalid") || lower.includes("missing") || lower.includes("quota"))) {
    return {
      message: "AI service could not complete the request. Please verify the AI API key and billing quota in Settings.",
      status: 502,
      code: "AI_PROVIDER_ERROR",
    };
  }

  return {
    message: sanitizeErrorText(error, fallbackMessage),
    status: 500,
    code: "SERVER_ERROR",
  };
}

/**
 * Logs full technical error on the server and sends a clean JSON error response to the client.
 */
export function apiErrorResponse(
  error: unknown,
  context: string,
  fallbackMessage = "An unexpected server error occurred. Please try again.",
  fallbackStatus = 500
) {
  console.error(`[API Error - ${context}]:`, error);
  const resolved = resolveServerError(error, fallbackMessage);
  const finalStatus = resolved.status === 500 ? fallbackStatus : resolved.status;
  return NextResponse.json(
    {
      success: false,
      error: resolved.message,
      code: resolved.code,
    },
    { status: finalStatus }
  );
}

/**
 * Safely parses a JSON request body and returns a clean 400 response on invalid JSON.
 */
export async function safeReadRequestJson<T = Record<string, any>>(
  request: NextRequest
): Promise<{ data?: T; errorResponse?: NextResponse }> {
  try {
    const data = (await request.json()) as T;
    return { data };
  } catch (err) {
    return {
      errorResponse: apiErrorResponse(
        err,
        "Request JSON Parse",
        "Invalid JSON payload submitted. Please check your request and try again.",
        400
      ),
    };
  }
}
