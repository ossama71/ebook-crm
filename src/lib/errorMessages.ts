// Isomorphic error message sanitizer shared between Next.js API routes and client UI.
// Ensures raw database schemas, stack traces, SQL queries, HTML error pages, and runtime
// internals are never surfaced directly to end users.

const TECHNICAL_PATTERNS: RegExp[] = [
  /prisma/i,
  /schema\.prisma/i,
  /error validating datasource/i,
  /validation error count/i,
  /must start with the protocol/i,
  /invalid `?[a-z0-9_.()]+\(\)`? invocation/i,
  /\bP1\d{3}\b/,
  /\bP2\d{3}\b/,
  /sqlite|postgres(?:ql)?:\/\/|mysql:\/\//i,
  /sqlstate|syntax error at or near|unique constraint failed|foreign key constraint failed/i,
  /cannot read propert(?:y|ies) of (?:undefined|null)/i,
  /cannot set propert(?:y|ies) of (?:undefined|null)/i,
  /\bis not a function\b|\bis not defined\b|\bis not iterable\b/i,
  /unexpected token ['"<]|unexpected end of json|json\.parse/i,
  /<!doctype\s+html|<html[\s>]/i,
  /webpack-internal:|node_modules[\\/]/i,
  /\bat\s+[A-Za-z0-9_$.]+\s+\([^)]+:\d+:\d+\)/,
  /\b(?:src|app|pages|lib)[\\/][^ \n]+\.tsx?:\d+/i,
  /\b(?:ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|ECONNRESET|EPIPE|ERR_INVALID_URL)\b/,
];

export interface MappedPrismaInfo {
  message: string;
  status: number;
  code: string;
}

export function mapKnownTechnicalError(rawText: string, fallback: string): MappedPrismaInfo | null {
  const lower = rawText.toLowerCase();

  // Database connection / configuration / datasource issues
  if (
    lower.includes("error validating datasource") ||
    lower.includes("the url must start with the protocol") ||
    lower.includes("environment variable not found: database_url") ||
    lower.includes("can't reach database server") ||
    lower.includes("database system is starting up") ||
    /\b(?:p1000|p1001|p1002|p1003|p1008|p1017)\b/i.test(rawText) ||
    lower.includes("econnrefused") ||
    lower.includes("unable to open the database file")
  ) {
    return {
      message: "The database service is currently unavailable or misconfigured. Please contact your administrator or try again shortly.",
      status: 503,
      code: "DB_UNAVAILABLE",
    };
  }

  // Unique constraint (duplicate)
  if (/\bP2002\b/.test(rawText) || lower.includes("unique constraint")) {
    return {
      message: "A record with these details already exists. Please check for duplicates and try again.",
      status: 409,
      code: "DUPLICATE_RECORD",
    };
  }

  // Record not found
  if (/\bP2025\b/.test(rawText) || lower.includes("record to update not found") || lower.includes("record to delete does not exist")) {
    return {
      message: "The requested item could not be found or was already removed.",
      status: 404,
      code: "NOT_FOUND",
    };
  }

  // Foreign key / relation constraint
  if (/\bP2003\b|\bP2014\b/.test(rawText) || lower.includes("foreign key constraint")) {
    return {
      message: "This item is linked to other records and cannot be modified as requested.",
      status: 400,
      code: "RELATION_CONSTRAINT",
    };
  }

  // Value too long / invalid argument
  if (/\bP2000\b|\bP2005\b|\bP2006\b|\bP2007\b/.test(rawText) || lower.includes("prismaclientvalidationerror")) {
    return {
      message: "Some submitted values are invalid or exceed the allowed format. Please review your entries and try again.",
      status: 400,
      code: "INVALID_INPUT",
    };
  }

  // Browser network errors
  if (
    lower.includes("failed to fetch") ||
    lower.includes("networkerror") ||
    lower.includes("network request failed") ||
    lower.includes("load failed")
  ) {
    return {
      message: "Unable to connect to the server. Please check your internet connection and try again.",
      status: 0,
      code: "NETWORK_ERROR",
    };
  }

  // Timeouts / aborted requests
  if (lower.includes("aborterror") || lower.includes("timed out") || lower.includes("etimedout")) {
    return {
      message: "The request timed out. Please try again in a moment.",
      status: 504,
      code: "TIMEOUT",
    };
  }

  // JSON / HTML server crash response
  if (
    lower.includes("unexpected token '<'") ||
    lower.includes("<!doctype") ||
    lower.includes("<html") ||
    lower.includes("unexpected end of json")
  ) {
    return {
      message: "The server returned an unexpected response. Please refresh the page and try again.",
      status: 502,
      code: "INVALID_SERVER_RESPONSE",
    };
  }

  // Generic technical pattern match (Prisma invocation, JS runtime TypeError, stack traces, SQL)
  if (TECHNICAL_PATTERNS.some((pattern) => pattern.test(rawText))) {
    return {
      message: fallback,
      status: 500,
      code: "INTERNAL_ERROR",
    };
  }

  return null;
}

export function extractRawErrorText(err: unknown): string {
  if (!err) return "";
  if (typeof err === "string") return err.trim();
  if (err instanceof Error) return (err.message || "").trim();
  if (typeof err === "object") {
    const anyErr = err as Record<string, unknown>;
    const candidate = anyErr.error || anyErr.message || anyErr.details;
    if (typeof candidate === "string") return candidate.trim();
  }
  return "";
}

/**
 * Converts any caught or server-returned error into a clean, user-friendly message.
 * Preserves intentional business-logic errors while scrubbing technical stack/DB traces.
 */
export function sanitizeErrorText(
  err: unknown,
  fallback = "Something went wrong. Please try again."
): string {
  const raw = extractRawErrorText(err);
  if (!raw) return fallback;

  // Also check Prisma `.code` when passed an Error object with a code property
  if (typeof err === "object" && err !== null && "code" in err) {
    const errCode = String((err as { code?: unknown }).code || "");
    if (errCode) {
      const mappedByCode = mapKnownTechnicalError(`${errCode} ${raw}`, fallback);
      if (mappedByCode) return mappedByCode.message;
    }
  }

  const mapped = mapKnownTechnicalError(raw, fallback);
  if (mapped) return mapped.message;

  // Trim overly verbose multi-line internal messages
  if (raw.length > 260 && raw.includes("\n")) {
    return fallback;
  }

  return raw;
}
