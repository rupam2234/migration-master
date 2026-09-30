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

export function summarizeUrlMappings(mappings: UrlMapping[]) {
  return mappings.reduce<Record<UrlMapStatus, number>>(
    (summary, mapping) => {
      summary[mapping.status] += 1;
      return summary;
    },
    { MAPPED: 0, UNMAPPED: 0, AMBIGUOUS: 0, NO_EQUIVALENT: 0 },
  );
}
