import {
  pick,
  toCsv,
} from "./csv-utils";
import {
  collectMetafieldHeaders,
  metafieldColumns,
} from "./metafields";

/**
 * WooCommerce orders ? Shopify orders CSV.
 *
 * Shopify's native order CSV import (Admin ? Orders ? Import) supports
 * order-level fields plus line items on continuation rows (identified by
 * repeated Order # / Name). This mapper follows Matrixify's order CSV format
 * so merchants can import orders with full line-item detail.
 *
 * Mapping summary:
 * - WooCommerce order number ? Order #
 * - Order date ? Created at
 * - Customer email/billing name ? Customer fields
 * - Order total ? Total
 * - Line items ? Variant SKU, Variant Title, Quantity, Price per row
 * - Billing/shipping address ? Address fields on first row
 * - Payment status ? Financial Status
 * - Order status ? Fulfilment Status
 * - Order meta ? Metafield columns
 */
export function ordersCsv(items: Array<Record<string, unknown>>): string {
  const metaHeaders = collectMetafieldHeaders(items);

  const headers = [
    "Order #",
    "Email",
    "Customer Name",
    "Financial Status",
    "Fulfilment Status",
    "Paid at",
    "Created at",
    "Currency",
    "Subtotal",
    "Shipping",
    "Tax",
    "Total",
    "Discount",
    "Billing Name",
    "Billing Address1",
    "Billing Address2",
    "Billing City",
    "Billing Province",
    "Billing Zip",
    "Billing Country",
    "Billing Phone",
    "Shipping Name",
    "Shipping Address1",
    "Shipping Address2",
    "Shipping City",
    "Shipping Province",
    "Shipping Zip",
    "Shipping Country",
    "Shipping Phone",
    "Lineitem quantity",
    "Lineitem name",
    "Lineitem sku",
    "Lineitem price",
    "Lineitem compare at price",
    "Lineitem requires shipping",
    "Lineitem taxable",
    "Lineitem fulfillment status",
    ...metaHeaders,
  ];

  const rows: unknown[][] = [];

  for (const item of items) {
    const orderNumber = String(
      pick(item, "number", "id", "order_number") ?? "",
    );
    const email = String(pick(item, "email", "billing.email") ?? "");
    const billing = asRecord(item.billing) ?? {};
    const shipping = asRecord(item.shipping) ?? {};

    const billingName = String(
      pick(billing, "first_name") ?? "" +
        (pick(billing, "last_name") ? " " + pick(billing, "last_name") : ""),
    ).trim() || String(pick(item, "billing.first_name") ?? "");

    const shippingName = String(
      pick(shipping, "first_name") ?? "" +
        (pick(shipping, "last_name") ? " " + pick(shipping, "last_name") : ""),
    ).trim() || String(pick(item, "shipping.first_name") ?? "");

    const financialStatus = mapOrderStatus(
      String(pick(item, "status", "payment_status") ?? ""),
    );
    const fulfilmentStatus = mapFulfilmentStatus(
      String(pick(item, "status") ?? ""),
    );

    const lineItems = asRecord(item.line_items) ?? [];
    const lineItemRows = Array.isArray(lineItems) ? lineItems : [];

    // If no line items, emit one row with order-level data only.
    if (lineItemRows.length === 0) {
      rows.push([
        orderNumber,
        email,
        billingName,
        financialStatus,
        fulfilmentStatus,
        String(pick(item, "date_paid", "date") ?? ""),
        String(pick(item, "date_created", "date") ?? ""),
        String(pick(item, "currency") ?? ""),
        String(pick(item, "subtotal") ?? ""),
        String(pick(item, "shipping_total") ?? ""),
        String(pick(item, "total_tax") ?? ""),
        String(pick(item, "total") ?? ""),
        String(pick(item, "discount_total") ?? ""),
        billingName,
        String(pick(billing, "address_1") ?? ""),
        String(pick(billing, "address_2") ?? ""),
        String(pick(billing, "city") ?? ""),
        String(pick(billing, "state") ?? pick(billing, "province") ?? ""),
        String(pick(billing, "postcode") ?? pick(billing, "zip") ?? ""),
        String(pick(billing, "country") ?? ""),
        String(pick(billing, "phone") ?? ""),
        shippingName,
        String(pick(shipping, "address_1") ?? ""),
        String(pick(shipping, "address_2") ?? ""),
        String(pick(shipping, "city") ?? ""),
        String(pick(shipping, "state") ?? pick(shipping, "province") ?? ""),
        String(pick(shipping, "postcode") ?? pick(shipping, "zip") ?? ""),
        String(pick(shipping, "country") ?? ""),
        String(pick(shipping, "phone") ?? ""),
        "",
        "",
        "",
        "",
        "",
        "",
        "",
      ]);
      continue;
    }

    // One row per line item; order-level fields only on the first line item row.
    for (let li = 0; li < lineItemRows.length; li++) {
      const lineItem = lineItemRows[li];
      const row: unknown[] = [
        li === 0 ? orderNumber : "",
        li === 0 ? email : "",
        li === 0 ? billingName : "",
        li === 0 ? financialStatus : "",
        li === 0 ? fulfilmentStatus : "",
        li === 0 ? String(pick(item, "date_paid", "date") ?? "") : "",
        li === 0 ? String(pick(item, "date_created", "date") ?? "") : "",
        li === 0 ? String(pick(item, "currency") ?? "") : "",
        li === 0 ? String(pick(item, "subtotal") ?? "") : "",
        li === 0 ? String(pick(item, "shipping_total") ?? "") : "",
        li === 0 ? String(pick(item, "total_tax") ?? "") : "",
        li === 0 ? String(pick(item, "total") ?? "") : "",
        li === 0 ? String(pick(item, "discount_total") ?? "") : "",
        li === 0 ? billingName : "",
        li === 0 ? String(pick(billing, "address_1") ?? "") : "",
        li === 0 ? String(pick(billing, "address_2") ?? "") : "",
        li === 0 ? String(pick(billing, "city") ?? "") : "",
        li === 0 ? String(pick(billing, "state") ?? pick(billing, "province") ?? "") : "",
        li === 0 ? String(pick(billing, "postcode") ?? pick(billing, "zip") ?? "") : "",
        li === 0 ? String(pick(billing, "country") ?? "") : "",
        li === 0 ? String(pick(billing, "phone") ?? "") : "",
        li === 0 ? shippingName : "",
        li === 0 ? String(pick(shipping, "address_1") ?? "") : "",
        li === 0 ? String(pick(shipping, "address_2") ?? "") : "",
        li === 0 ? String(pick(shipping, "city") ?? "") : "",
        li === 0 ? String(pick(shipping, "state") ?? pick(shipping, "province") ?? "") : "",
        li === 0 ? String(pick(shipping, "postcode") ?? pick(shipping, "zip") ?? "") : "",
        li === 0 ? String(pick(shipping, "country") ?? "") : "",
        li === 0 ? String(pick(shipping, "phone") ?? "") : "",
        String(pick(lineItem, "quantity") ?? ""),
        String(pick(lineItem, "name") ?? ""),
        String(pick(lineItem, "sku") ?? ""),
        String(pick(lineItem, "price") ?? ""),
        String(pick(lineItem, "regular_price") ?? ""),
        "TRUE",
        "TRUE",
        "",
      ];
      rows.push(row);
    }

    // Order-level metafields only on the first line item row.
    const firstRow = rows[rows.length - lineItemRows.length];
    if (firstRow) {
      const extras = [...metafieldColumns(item)];
      for (const { column, value } of extras) {
        const position = headers.indexOf(column);
        if (position >= 0) firstRow[position] = value;
      }
    }
  }

  return toCsv(headers, rows);
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function mapOrderStatus(status: string): string {
  const s = String(status ?? "").toLowerCase();
  if (s === "paid" || s === "processing" || s === "completed") return "paid";
  if (s === "pending") return "pending";
  if (s === "failed" || s === "cancelled" || s === "refunded") return "refunded";
  return "pending";
}

function mapFulfilmentStatus(status: string): string {
  const s = String(status ?? "").toLowerCase();
  if (s === "completed") return "fulfilled";
  if (s === "processing") return "partial";
  if (s === "pending" || s === "on-hold") return "pending";
  if (s === "cancelled" || s === "refunded") return "unfulfilled";
  return "unfulfilled";
}





