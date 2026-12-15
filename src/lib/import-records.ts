/**
 * Source records normalised for import, and the per-resource rules that decide
 * whether a record can be written to Shopify.
 *
 * The normaliser is keyed by resource because the resources genuinely differ:
 * products carry variants and stock, coupons carry a percentage-or-amount
 * value, articles need a destination blog. Only the record shape and the rules
 * attached to it are shared, and both are looked up per resource so no consumer
 * has to branch on which resource it is holding.
 */
export type ImportRecord = {
  sourceId: string;
  /** Everything the connector writer reads. */
  payload: Record<string, unknown>;
  /** Shown in the status card when an item fails. */
  title: string;
  /** Counted for the status card's image readouts. */
  imageCount: number;
};

export type ValidationIssue = {
  severity: "error" | "warning";
  code: string;
  message: string;
};

export type ImportValidation = { valid: boolean; issues: ValidationIssue[] };

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const text = (value: unknown): string => String(value ?? "").trim();
const nameList = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.map((entry) => text(asRecord(entry).name ?? entry)).filter(Boolean)
    : text(value)
      ? [text(value)]
      : [];
const countImages = (value: unknown): number =>
  Array.isArray(value) ? value.length : 0;

/** The renderer text for a WordPress post or page. */
const renderedBody = (record: Record<string, unknown>): string =>
  text(record.content ?? record.body ?? record.rendered);

export function normalizeImportRecord(
  resource: string,
  raw: unknown,
): ImportRecord {
  const record = asRecord(raw);
  const id = String(
    record.id ?? record.sourceId ?? record.term_id ?? "",
  ).trim();

  switch (resource) {
    case "products":
      // Products keep the dedicated normaliser: variants, tax and inventory
      // fields are too involved to duplicate here.
      return {
        sourceId: id,
        title: text(record.name ?? record.title) || `Product ${id}`,
        imageCount: countImages(record.images),
        payload: raw as Record<string, unknown>,
      };
    case "pages":
      return {
        sourceId: id,
        title: text(record.title) || `Page ${id}`,
        imageCount: 0,
        payload: {
          title: text(record.title),
          handle: text(record.slug),
          bodyHtml: renderedBody(record),
          published: record.status === "publish",
          // The URL the page had on the old site, so a redirect can be created
          // for it. The connector turns this into the redirect target, because
          // only it knows the handle Shopify gave the new page.
          sourceUrl: text(record.permalink),
        },
      };
    case "articles":
      return {
        sourceId: id,
        title: text(record.title) || `Post ${id}`,
        imageCount: countImages(record.featured_media ? [1] : []),
        payload: {
          title: text(record.title),
          handle: text(record.slug),
          bodyHtml: renderedBody(record),
          excerpt: text(record.excerpt),
          author: text(record.author_name),
          categories: nameList(record.categories),
          tags: nameList(record.tags),
          published: record.status === "publish",
          publishDate: text(record.date),
          // The URL the post had on the old site, so a redirect can be created
          // for it. The connector turns this into the redirect target, because
          // only it knows the handles Shopify gave the new article and its blog.
          sourceUrl: text(record.permalink),
        },
      };
    case "collections":
      return {
        sourceId: id,
        title: text(record.name ?? record.title) || `Category ${id}`,
        imageCount: 0,
        payload: {
          title: text(record.name ?? record.title),
          handle: text(record.slug),
          bodyHtml: text(record.description),
        },
      };
    case "customers":
      return {
        sourceId: id,
        title:
          [text(record.first_name), text(record.last_name)]
            .filter(Boolean)
            .join(" ") ||
          text(record.email) ||
          `Customer ${id}`,
        imageCount: 0,
        payload: {
          email: text(record.email),
          firstName: text(record.first_name),
          lastName: text(record.last_name),
          phone: text(asRecord(record.billing).phone) || text(record.phone),
          note: text(record.notes),
          taxExempt: false,
        },
      };
    case "coupons":
      return {
        sourceId: id,
        title: text(record.code) || `Coupon ${id}`,
        imageCount: 0,
        payload: {
          code: text(record.code),
          title: text(record.name) || text(record.code),
          // Woo stores the value as "25" or "25%"; a fixed amount has no marker.
          amount: text(record.amount),
          startDate: text(record.date_created),
          expirationDate: text(record.date_expires),
          usageLimit: Number(record.usage_limit) || 0,
          perUserLimit: record.per_user_limit === true,
        },
      };
    case "orders":
      return {
        sourceId: id,
        title: `Order ${text(record.number) || id}`,
        imageCount: 0,
        payload: {
          email: text(asRecord(record.billing).email),
          note: text(record.customer_note),
          date: text(record.date_created),
          total: text(record.total),
          tags: nameList(record.tags),
          billing: asRecord(record.billing),
          shipping: asRecord(record.shipping),
          lineItems: Array.isArray(record.line_items) ? record.line_items : [],
        },
      };
    default:
      throw new Error(`No normaliser for import resource "${resource}"`);
  }
}

/**
 * Whether a record can be written.
 *
 * Only rules that would make Shopify reject the mutation are errors. Anything
 * cosmetic is a warning, because refusing an import over a missing excerpt would
 * be worse than importing it and saying so.
 */
export function validateImportRecord(
  resource: string,
  record: ImportRecord,
): ImportValidation {
  const issues: ValidationIssue[] = [];
  const add = (
    severity: ValidationIssue["severity"],
    code: string,
    message: string,
  ) => issues.push({ severity, code, message });

  if (!record.sourceId)
    add("error", "MISSING_SOURCE_ID", "Record has no source ID");
  const payload = record.payload;

  switch (resource) {
    case "pages":
    case "articles":
      if (!text(payload.title))
        add("error", "MISSING_TITLE", "Record has no title");
      if (!text(payload.bodyHtml))
        add("warning", "EMPTY_BODY", "Record has no content");
      break;
    case "collections":
      // Shopify derives a handle from the title, so a name is the only hard
      // requirement for a collection.
      if (!text(payload.title))
        add("error", "MISSING_TITLE", "Category has no name");
      break;
    case "customers":
      if (!text(payload.email))
        add("error", "MISSING_EMAIL", "Customer has no email address");
      else if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(text(payload.email)))
        add("error", "INVALID_EMAIL", "Customer email is not a valid address");
      break;
    case "coupons": {
      const amount = text(payload.amount);
      if (!text(payload.code))
        add("error", "MISSING_CODE", "Coupon has no code");
      const numeric = Number(amount.replace("%", ""));
      if (!amount || !Number.isFinite(numeric) || numeric <= 0)
        add("error", "INVALID_AMOUNT", "Coupon has no usable discount value");
      else if (!amount.endsWith("%") && numeric > 100)
        add("warning", "LARGE_AMOUNT", "Coupon is a large fixed amount");
      break;
    }
    case "orders": {
      const lines = Array.isArray(payload.lineItems) ? payload.lineItems : [];
      if (!lines.length)
        add("error", "NO_LINE_ITEMS", "Order has no line items");
      // Woo omits the price on some custom line items, and Shopify needs one to
      // build the order at all.
      const unusable = lines.filter((line) => {
        const item = asRecord(line);
        const price = Number(item.price ?? item.subtotal);
        return (
          !Number.isFinite(price) || !(text(item.name) || text(item.title))
        );
      });
      if (unusable.length)
        add(
          "error",
          "UNUSABLE_LINE_ITEM",
          `${unusable.length} line item(s) have no title or price`,
        );
      break;
    }
    default:
      // Products are validated by validateNormalizedProduct, which knows about
      // variants, SKU collisions and Shopify's variant ceiling.
      break;
  }

  return { valid: !issues.some((issue) => issue.severity === "error"), issues };
}
