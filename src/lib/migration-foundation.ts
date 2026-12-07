import { toHandle } from "./shopify-csv/csv-utils";

export type MigrationResource =
  "product" | "page" | "article" | "collection" | "media";
export type UrlMapStatus =
  "MAPPED" | "UNMAPPED" | "AMBIGUOUS" | "NO_EQUIVALENT";

export type SourceUrlRecord = {
  sourceId: string;
  resource: string;
  url: string;
  path: string;
  slug: string;
  modifiedAt?: string | null;
};

export type UrlMapping = {
  source: SourceUrlRecord;
  targetResource: MigrationResource;
  targetPath: string | null;
  status: UrlMapStatus;
  warnings: string[];
};

const TARGET_PREFIX: Record<MigrationResource, string> = {
  product: "/products/",
  page: "/pages/",
  article: "/blogs/news/",
  collection: "/collections/",
  media: "/files/",
};

function cleanPath(value: string): string {
  const path = value.trim().split(/[?#]/, 1)[0] || "/";
  const normalized = `/${path}`.replace(/\/{2,}/g, "/").replace(/\/$/, "");
  return normalized || "/";
}

function lastPathSegment(path: string): string {
  return path.split("/").filter(Boolean).pop() ?? "";
}

function inferResource(resource: string): MigrationResource | null {
  switch (resource.toLowerCase()) {
    case "post":
    case "posts":
      return "article";
    case "page":
    case "pages":
      return "page";
    case "product":
    case "products":
      return "product";
    case "category":
    case "categories":
      return "collection";
    case "attachment":
    case "media":
      return "media";
    default:
      return null;
  }
}

/** Pure, conservative mapping: only known resource families create targets. */
export function mapSourceUrl(record: SourceUrlRecord): UrlMapping {
  const sourcePath = cleanPath(
    record.path ||
      (() => {
        try {
          return new URL(record.url).pathname;
        } catch {
          return "/";
        }
      })(),
  );
  const targetResource = inferResource(record.resource);
  const warnings: string[] = [];

  if (!targetResource) {
    return {
      source: { ...record, path: sourcePath },
      targetResource: "media",
      targetPath: null,
      status: "NO_EQUIVALENT",
      warnings: ["Unsupported source resource"],
    };
  }
  if (targetResource === "media") {
    return {
      source: { ...record, path: sourcePath },
      targetResource,
      targetPath: null,
      status: "NO_EQUIVALENT",
      warnings: ["Media files need a Shopify file upload"],
    };
  }

  const targetPath = `${TARGET_PREFIX[targetResource]}${toHandle(record.slug || lastPathSegment(sourcePath), targetResource)}`;
  if (!record.sourceId) warnings.push("Missing source ID");
  if (!record.url || !record.path) warnings.push("Missing source URL");
  if (sourcePath === "/") warnings.push("Root path needs manual review");

  return {
    source: { ...record, path: sourcePath },
    targetResource,
    targetPath,
    status: warnings.length ? "AMBIGUOUS" : "MAPPED",
    warnings,
  };
}

export function mapSourceUrls(records: SourceUrlRecord[]): UrlMapping[] {
  return records.map(mapSourceUrl);
}

export function validateMigrationSource(input: {
  sourceId: string;
  title?: unknown;
  url?: unknown;
  slug?: unknown;
  price?: unknown;
}): { valid: boolean; errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!String(input.sourceId ?? "").trim()) errors.push("Missing source ID");
  if (!String(input.title ?? "").trim()) errors.push("Missing title");
  if (input.url && !/^https?:\/\//i.test(String(input.url)))
    errors.push("Invalid source URL");
  if (!String(input.slug ?? "").trim())
    warnings.push("Missing slug; one will be generated");
  if (input.price !== undefined && !Number.isFinite(Number(input.price)))
    errors.push("Invalid price");
  return { valid: errors.length === 0, errors, warnings };
}

/**
 * One merchant-configured find/replace applied to page and article HTML.
 *
 * A site migrated away from Shopify keeps the old store's absolute links baked
 * into its content, so the destination store inherits links that leave for the
 * source store. The merchant knows which domain is stale; the platform does not,
 * so this is asked for rather than guessed.
 *
 * `findPath`/`replacePath` are optional and let a whole subtree move, e.g. an old
 * `/blog/` prefix onto a different blog. They only apply to URLs on `find`, so a
 * path rule can never rewrite somebody else's links.
 */
export type ContentReplacement = {
  find: string;
  replace: string;
  findPath?: string;
  replacePath?: string;
};

/** Schemes whose URLs must never be rewritten (mailto:, tel:, #anchors). */
const PROTECTED = /^(?:mailto:|tel:|sms:|data:|javascript:|#)/i;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Strips scheme, `www.`, any path and trailing slash so inputs compare as hosts. */
export function normalizeDomain(input: string): string {
  return input
    .trim()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//i, "")
    .replace(/^www\./i, "")
    .replace(/\/.*$/, "")
    .replace(/\/+$/, "")
    .toLowerCase();
}

/** Normalises a path prefix to a leading-slash, no-trailing-slash form. */
export function normalizePath(input: string): string {
  const path = input.trim().replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]+/i, "");
  const trimmed = path.replace(/\/+$/, "");
  if (!trimmed) return "";
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}

export function parseReplacement(input: unknown): ContentReplacement | null {
  if (!input || typeof input !== "object") return null;
  const record = input as Record<string, unknown>;
  const find = normalizeDomain(String(record.find ?? ""));
  const replace = normalizeDomain(String(record.replace ?? ""));
  const findPath = normalizePath(String(record.findPath ?? ""));
  const replacePath = normalizePath(String(record.replacePath ?? ""));
  // A path on its own identifies nothing, so it is only meaningful alongside a
  // domain to scope it to.
  if (!find || !replace) return null;
  if (findPath && !replacePath) return null;
  return {
    find,
    replace,
    ...(findPath ? { findPath } : {}),
    ...(replacePath ? { replacePath } : {}),
  };
}

export function parseReplacements(input: unknown): ContentReplacement[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: ContentReplacement[] = [];
  for (const entry of input) {
    const parsed = parseReplacement(entry);
    if (!parsed) continue;
    const key = `${parsed.find}|${parsed.findPath ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(parsed);
  }
  return out;
}

/**
 * Rewrites absolute URLs that point at a replaced domain.
 *
 * Without a path rule only the host is swapped, so `/collections/x` keeps
 * working on the new store. With one, the matched path prefix is also replaced,
 * which is how a moved or renamed section is redirected.
 *
 * The host is matched on a boundary so `myshopify.com` cannot match inside
 * `notmyshopify.com`, and the leading `//` is captured so protocol-relative URLs
 * are normalised too.
 */
export function applyContentReplacements(
  html: string,
  replacements: readonly ContentReplacement[],
): string {
  if (!html || replacements.length === 0) return html;

  let out = html;
  for (const { find, replace, findPath, replacePath } of replacements) {
    const host = String.raw`((?:https?:)?//(?:[\w-]+\.)*)${escapeRegExp(find)}`;

    if (findPath && replacePath) {
      // The path is captured whole so the replacement can swap its prefix and
      // leave the remainder (`/blog/post-1` → `/news/post-1`) intact.
      const pattern = new RegExp(
        String.raw`(^|["'(\s=])${host}(${escapeRegExp(findPath)})(?=["'\s/?#]|$)`,
        "gi",
      );
      out = out.replace(
        pattern,
        (_match, lead: string, scheme: string) =>
          `${lead}${scheme || "//"}${replace}${replacePath}`,
      );
      continue;
    }

    const pattern = new RegExp(
      String.raw`(^|["'(\s=])${host}(?=["'\s/?#]|$)`,
      "gi",
    );
    out = out.replace(
      pattern,
      (_match, lead: string, scheme: string) =>
        `${lead}${scheme || "//"}${replace}`,
    );
  }
  return out;
}

/** Applies replacements to whichever HTML fields a payload carries. */
export function rewritePayloadHtml(
  payload: Record<string, unknown>,
  replacements: readonly ContentReplacement[],
): Record<string, unknown> {
  if (replacements.length === 0) return payload;
  let changed = false;
  const out: Record<string, unknown> = { ...payload };
  for (const field of ["bodyHtml", "content", "body_html"] as const) {
    const value = out[field];
    if (typeof value !== "string" || value.length === 0) continue;
    if (PROTECTED.test(value.trim())) continue;
    const next = applyContentReplacements(value, replacements);
    if (next !== value) {
      out[field] = next;
      changed = true;
    }
  }
  return changed ? out : payload;
}

export function summarizeUrlMappings(mappings: UrlMapping[]) {
  return mappings.reduce<Record<UrlMapStatus, number>>(
    (summary, mapping) => {
      summary[mapping.status] += 1;
      return summary;
    },
    { MAPPED: 0, UNMAPPED: 0, AMBIGUOUS: 0, NO_EQUIVALENT: 0 },
  );
}
