import { sanitizeErrorText } from "./errorMessages";

export function getFriendlyErrorMessage(
  error: unknown,
  fallback = "Something went wrong. Please try again."
): string {
  return sanitizeErrorText(error, fallback);
}

export async function safeParseResponseJson<T = any>(res: Response): Promise<T | null> {
  try {
    const contentType = res.headers.get("content-type") || "";
    const text = await res.text();
    if (!text) return null;
    if (contentType.includes("application/json") || text.trim().startsWith("{") || text.trim().startsWith("[")) {
      return JSON.parse(text) as T;
    }
    return null;
  } catch {
    return null;
  }
}

export function mapHttpStatusFallback(status: number, fallback: string): string {
  if (status === 400) return fallback || "Please check your entered details and try again.";
  if (status === 401) return "Your session has expired or is unauthorized. Please sign in again.";
  if (status === 403) return "You do not have permission to perform this action.";
  if (status === 404) return "The requested resource could not be found.";
  if (status === 408) return "The request timed out. Please try again.";
  if (status === 409) return "This conflicts with an existing record. Please refresh and check.";
  if (status === 413) return "The uploaded file or payload is too large.";
  if (status === 429) return "Too many requests were sent too quickly. Please wait a moment and try again.";
  if (status === 502 || status === 503 || status === 504) {
    return "The server is temporarily unavailable. Please try again in a moment.";
  }
  return fallback;
}

export async function extractApiErrorMessage(
  res: Response,
  fallback = "Request failed. Please try again.",
  preParsedBody?: any
): Promise<string> {
  const body = preParsedBody !== undefined ? preParsedBody : await safeParseResponseJson(res);
  const serverMsg = body?.error || body?.message;
  const statusFallback = mapHttpStatusFallback(res.status, fallback);

  if (typeof serverMsg === "string" && serverMsg.trim()) {
    return sanitizeErrorText(serverMsg, statusFallback);
  }
  return statusFallback;
}

export interface SafeFetchResult<T = any> {
  ok: boolean;
  status: number;
  data: T | null;
  error: string | null;
}

export async function safeFetchJson<T = any>(
  input: RequestInfo | URL,
  init?: RequestInit,
  fallbackError = "Unable to complete request. Please try again."
): Promise<SafeFetchResult<T>> {
  try {
    const res = await fetch(input, init);
    const data = await safeParseResponseJson<T>(res);

    if (!res.ok) {
      const error = await extractApiErrorMessage(res, fallbackError, data);
      return { ok: false, status: res.status, data, error };
    }

    if (data && typeof data === "object" && "success" in (data as any) && (data as any).success === false) {
      const error = sanitizeErrorText((data as any).error || (data as any).message, fallbackError);
      return { ok: false, status: res.status, data, error };
    }

    return { ok: true, status: res.status, data, error: null };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      data: null,
      error: getFriendlyErrorMessage(err, fallbackError),
    };
  }
}
