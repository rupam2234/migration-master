import {
  pick,
  toCsv,
  toTagList,
} from "./csv-utils";
import {
  collectMetafieldHeaders,
  metafieldColumns,
} from "./metafields";

/**
 * WordPress/WooCommerce users ? Shopify customers CSV.
 *
 * Shopify's native customer CSV import (Admin ? Customers ? Import)
 * supports: First Name, Last Name, Email, Phone, Address fields, Tags,
 * and metafields.
 *
 * Mapping:
 * - WordPress user display_name ? First Name / Last Name (split on space)
 * - user_email ? Email
 * - Billing/shipping address ? Address1, Address2, City, Province, Zip,
 *   Country, Phone
 * - User meta ? Metafield columns
 * - User roles ? Tags (administrator, editor, author, contributor, subscriber,
 *   customer, shop_manager)
 */
export function customersCsv(items: Array<Record<string, unknown>>): string {
  const metaHeaders = collectMetafieldHeaders(items);

  const headers = [
    "First Name",
    "Last Name",
    "Email",
    "Phone",
    "Address1",
    "Address2",
    "City",
    "Province",
    "Zip",
    "Country",
    "Tags",
    ...metaHeaders,
  ];

  const rows: unknown[][] = [];

  for (const item of items) {
    const name = String(pick(item, "display_name", "name", "title") ?? "");
    const [firstName, ...restName] = name.split(/\s+/);
    const lastName = restName.length > 0 ? restName.join(" ") : "";

    const billing = asRecord(item.billing) ?? {};
    

    const row: unknown[] = [
      String(firstName),
      String(lastName),
      String(pick(item, "user_email", "email") ?? ""),
      String(pick(billing, "phone") ?? pick(billing, "phone_number") ?? ""),
      String(pick(billing, "address_1") ?? ""),
      String(pick(billing, "address_2") ?? ""),
      String(pick(billing, "city") ?? ""),
      String(pick(billing, "state") ?? pick(billing, "province") ?? ""),
      String(pick(billing, "postcode") ?? pick(billing, "zip") ?? ""),
      String(pick(billing, "country") ?? ""),
      toTagList([...asNameList(item.roles), ...asNameList(item.tags)]),
    ];

    const extras = [...metafieldColumns(item)];
    for (const { column, value } of extras) {
      const position = headers.indexOf(column);
      if (position >= 0) row[position] = value;
    }

    rows.push(row);
  }

  return toCsv(headers, rows);
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asNameList(input: unknown): string[] {
  if (!input) return [];
  if (Array.isArray(input)) {
    return input.map((entry) =>
      typeof entry === "object" && entry !== null
        ? String((entry as any).name ?? entry)
        : String(entry),
    );
  }
  if (typeof input === "string") {
    return input.split(",").map((s) => s.trim()).filter(Boolean);
  }
  return [];
}
