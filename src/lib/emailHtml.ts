/**
 * Shared client + server email HTML sanitization & text helpers.
 * Strips dangerous tags (<script>, <style>, <link>, <svg>, <form>, <iframe>, etc.)
 * and XSS vectors (on*= handlers, javascript:/vbscript:/data:text/html URLs)
 * so external HTML emails cannot inject JS or break CRM global CSS.
 */

function decodeMinimalEntities(str: string): string {
  return str
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 ? String.fromCharCode(code) : "";
    })
    .replace(/&#([0-9]+);?/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 ? String.fromCharCode(code) : "";
    });
}

export function sanitizeEmailHtml(rawHtml: string): string {
  if (!rawHtml) return "";

  let cleaned = String(rawHtml)
    // Remove full blocks that can execute JS or override page CSS
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, "")
    .replace(/<(iframe|object|embed|form|svg|math|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "")
    // Remove unclosed or self-closing dangerous tags
    .replace(/<\/?(script|style|link|iframe|object|embed|form|meta|base|svg|math|template)\b[^>]*\/?>/gi, "")
    // Remove event handlers (including `/` or backtick-separated ones like <img/onerror=...>)
    .replace(/(?:^|[\s/"'`])on[a-z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, " ")
    // Strip inline CSS expressions or dangerous url() schemes
    .replace(/expression\s*\([^)]*\)/gi, "blocked")
    .replace(/url\s*\(\s*(['"]?)\s*(?:javascript|vbscript|data:text\/html)/gi, "url($1blocked:");

  // Guard href / src / action attributes against obfuscated javascript:/vbscript:/data:text/html
  cleaned = cleaned.replace(
    /\b(href|src|xlink:href|formaction|action)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/gi,
    (full, attr, _quoted, dq, sq, bare) => {
      const val = dq ?? sq ?? bare ?? "";
      const decoded = decodeMinimalEntities(val).replace(/[\u0000-\u0020]+/g, "").toLowerCase();
      if (
        decoded.startsWith("javascript:") ||
        decoded.startsWith("vbscript:") ||
        decoded.startsWith("data:text/html")
      ) {
        return `${attr}="blocked:"`;
      }
      return full;
    }
  );

  return cleaned;
}

export function stripTrackingPixels(html: string): string {
  if (!html) return "";
  const withoutPixels = String(html).replace(
    /<img[^>]+src=["'][^"']*\/api\/(?:emails\/track|campaigns\/track\/open)[^"']*["'][^>]*>/gi,
    ""
  );
  return sanitizeEmailHtml(withoutPixels);
}

export function stripHtmlToText(html: string): string {
  if (!html) return "";
  return String(html)
    .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, " ")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, " ")
    .replace(/<[^>]*>?/gm, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
