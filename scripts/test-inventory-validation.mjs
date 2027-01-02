import { productsCsv } from "../src/lib/shopify-csv/products.js";
import { normalizeProduct } from "../src/lib/migration-products.js";
import { validateNormalizedProduct } from "../src/lib/migration-products.js";

function parseCsvLine(line) {
  const fields = [];
  let i = 0;
  while (i < line.length) {
    if (line[i] === '"') {
      i++;
      let field = "";
      while (i < line.length) {
        if (line[i] === '"') {
          if (i + 1 < line.length && line[i + 1] === '"') {
            field += '"';
            i += 2;
          } else {
            i++;
            break;
          }
        } else {
          field += line[i];
          i++;
        }
      }
      fields.push(field);
      if (i < line.length && line[i] === ",") i++;
    } else {
      let end = line.indexOf(",", i);
      if (end === -1) end = line.length;
      fields.push(line.slice(i, end));
      i = end + 1;
    }
  }
  return fields;
}

function parseCsv(csv) {
  if (csv.charCodeAt(0) === 0xFEFF) csv = csv.slice(1);
  const lines = csv.split("\n");
  const headers = parseCsvLine(lines[0]);
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    if (lines[i].trim() === "") continue;
    const values = parseCsvLine(lines[i]);
    const row = {};
    for (let j = 0; j < headers.length; j++) {
      row[headers[j]] = (values[j] ?? "").trim();
    }
    rows.push(row);
  }
  return { headers, rows };
}

function findColumnIndex(headers, name) {
  return headers.indexOf(name);
}

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (condition) {
    passed++;
    console.log(`  PASS: ${message}`);
  } else {
    failed++;
    console.log(`  FAIL: ${message}`);
  }
}

function testValidation(title, rawProduct, expectValid, expectMissingQtyError) {
  console.log(`\nTest: ${title}`);
  const normalized = normalizeProduct(rawProduct);
  const result = validateNormalizedProduct(normalized);
  const hasError = result.issues.some(
    (i) =>
      i.code === "PARENT_MANAGED_INVENTORY_QUANTITY_MISSING" &&
      i.severity === "error",
  );
  assert(
    result.valid === expectValid,
    `valid=${result.valid} (expected ${expectValid})`,
  );
  assert(
    hasError === expectMissingQtyError,
    `hasMissingQtyError=${hasError} (expected ${expectMissingQtyError})`,
  );
  return { normalized, result };
}

testValidation(
  "Parent quantity 50 → valid",
  {
    id: "v1",
    name: "Valid Product",
    title: "Valid Product",
    manage_stock: true,
    stock_quantity: 50,
    stock_status: "instock",
    variations: [{ id: "v1a", manage_stock: "parent", stock_quantity: 50, stock_status: "instock" }],
  },
  true,
  false,
);

testValidation(
  "Parent quantity 0 → valid",
  {
    id: "v2",
    name: "Zero Qty Product",
    title: "Zero Qty Product",
    manage_stock: true,
    stock_quantity: 0,
    stock_status: "instock",
    variations: [{ id: "v2a", manage_stock: "parent", stock_quantity: 0, stock_status: "instock" }],
  },
  true,
  false,
);

testValidation(
  "Parent quantity null → invalid",
  {
    id: "v3",
    name: "Null Qty Product",
    title: "Null Qty Product",
    manage_stock: true,
    stock_quantity: null,
    stock_status: "instock",
    variations: [{ id: "v3a", manage_stock: "parent", stock_status: "instock" }],
  },
  false,
  true,
);

testValidation(
  "Parent quantity undefined → invalid",
  {
    id: "v4",
    name: "Undefined Qty Product",
    title: "Undefined Qty Product",
    manage_stock: true,
    stock_status: "instock",
    variations: [{ id: "v4a", manage_stock: "parent", stock_status: "instock" }],
  },
  false,
  true,
);

testValidation(
  "Parent quantity empty string → invalid",
  {
    id: "v5",
    name: "Empty Qty Product",
    title: "Empty Qty Product",
    manage_stock: true,
    stock_quantity: "",
    stock_status: "instock",
    variations: [{ id: "v5a", manage_stock: "parent", stock_status: "instock" }],
  },
  false,
  true,
);

testValidation(
  "Parent quantity non-numeric → invalid",
  {
    id: "v6",
    name: "Non-numeric Qty Product",
    title: "Non-numeric Qty Product",
    manage_stock: true,
    stock_quantity: "abc",
    stock_status: "instock",
    variations: [{ id: "v6a", manage_stock: "parent", stock_status: "instock" }],
  },
  false,
  true,
);

testValidation(
  "Parent quantity NaN → invalid",
  {
    id: "v7",
    name: "NaN Qty Product",
    title: "NaN Qty Product",
    manage_stock: true,
    stock_quantity: NaN,
    stock_status: "instock",
    variations: [{ id: "v7a", manage_stock: "parent", stock_status: "instock" }],
  },
  false,
  true,
);

testValidation(
  "Parent unmanaged → valid",
  {
    id: "v8",
    name: "Unmanaged Parent",
    title: "Unmanaged Parent",
    manage_stock: false,
    stock_status: "instock",
    variations: [{ id: "v8a", manage_stock: true, stock_quantity: 10, stock_status: "instock" }],
  },
  true,
  false,
);

function testCsvFailClosed(title, items, expectThrows) {
  console.log(`\nTest: ${title}`);
  let threw = false;
  let thrownMessage = "";
  try {
    productsCsv(items);
  } catch (e) {
    threw = true;
    thrownMessage = e.message;
    console.log(`  Threw: ${thrownMessage}`);
  }
  assert(threw === expectThrows, `threw=${threw} (expected ${expectThrows})`);
  if (threw && expectThrows) {
    assert(
      thrownMessage.includes("parent-managed inventory quantity"),
      "Error message mentions parent-managed inventory quantity",
    );
  }
}

function testCsvOk(title, items, expectHandles) {
  console.log(`\nTest: ${title}`);
  const csv = productsCsv(items);
  const { headers, rows } = parseCsv(csv);
  const handleName = headers[findColumnIndex(headers, "Handle")];
  const trackerName = headers[findColumnIndex(headers, "Variant Inventory Tracker")];
  const qtyName = headers[findColumnIndex(headers, "Variant Inventory Qty")];
  const handles = rows.map((r) => r[handleName]);
  const uniqueHandles = [...new Set(handles)];
  assert(
    JSON.stringify(uniqueHandles.sort()) === JSON.stringify(expectHandles.sort()),
    `Handles in CSV: ${uniqueHandles.join(", ")} (expected ${expectHandles.join(", ")})`,
  );
  for (const row of rows) {
    if (row[trackerName] === "shopify") {
      assert(
        row[qtyName] !== "",
        `Tracked variant must not have blank qty: handle=${row[handleName]}`,
      );
    }
  }
}

testCsvFailClosed(
  "All valid products → complete CSV (no throw)",
  [
    {
      id: "c1",
      name: "Valid Product",
      title: "Valid Product",
      handle: "valid-product",
      manage_stock: true,
      stock_quantity: 50,
      stock_status: "instock",
      variations: [{ id: "c1a", manage_stock: "parent", stock_quantity: 50, stock_status: "instock", sku: "", price: "100" }],
    },
  ],
  false,
);

testCsvFailClosed(
  "One invalid product → entire export blocked",
  [
    {
      id: "c2",
      name: "Invalid Product",
      title: "Invalid Product",
      handle: "invalid-product",
      manage_stock: true,
      stock_quantity: null,
      stock_status: "instock",
      variations: [{ id: "c2a", manage_stock: "parent", stock_status: "instock", sku: "", price: "100" }],
    },
  ],
  true,
);

testCsvFailClosed(
  "Multiple invalid products → all reported",
  [
    {
      id: "c3",
      name: "Invalid Product 1",
      title: "Invalid Product 1",
      handle: "invalid-product-3",
      manage_stock: true,
      stock_quantity: null,
      stock_status: "instock",
      variations: [{ id: "c3a", manage_stock: "parent", stock_status: "instock", sku: "", price: "100" }],
    },
    {
      id: "c4",
      name: "Invalid Product 2",
      title: "Invalid Product 2",
      handle: "invalid-product-4",
      manage_stock: true,
      stock_quantity: undefined,
      stock_status: "instock",
      variations: [{ id: "c4a", manage_stock: "parent", stock_status: "instock", sku: "", price: "100" }],
    },
  ],
  true,
);

testCsvFailClosed(
  "Mixed valid and invalid → no partial CSV",
  [
    {
      id: "c5",
      name: "Valid Product",
      title: "Valid Product",
      handle: "valid-product-5",
      manage_stock: true,
      stock_quantity: 50,
      stock_status: "instock",
      variations: [{ id: "c5a", manage_stock: "parent", stock_quantity: 50, stock_status: "instock", sku: "", price: "100" }],
    },
    {
      id: "c6",
      name: "Invalid Product",
      title: "Invalid Product",
      handle: "invalid-product-6",
      manage_stock: true,
      stock_quantity: null,
      stock_status: "instock",
      variations: [{ id: "c6a", manage_stock: "parent", stock_status: "instock", sku: "", price: "100" }],
    },
  ],
  true,
);

testCsvOk(
  "Valid parent-managed variable product CSV integrity",
  [
    {
      id: "c7",
      name: "Complete Snowboard",
      title: "Complete Snowboard",
      handle: "complete-snowboard",
      manage_stock: true,
      stock_quantity: 50,
      stock_status: "instock",
      variations: [
        { id: "c7a", manage_stock: "parent", stock_quantity: 50, stock_status: "instock", sku: "", price: "100" },
        { id: "c7b", manage_stock: "parent", stock_quantity: 50, stock_status: "instock", sku: "", price: "100" },
        { id: "c7c", manage_stock: "parent", stock_quantity: 50, stock_status: "instock", sku: "", price: "100" },
        { id: "c7d", manage_stock: "parent", stock_quantity: 50, stock_status: "instock", sku: "", price: "100" },
        { id: "c7e", manage_stock: "parent", stock_quantity: 50, stock_status: "instock", sku: "", price: "100" },
      ],
    },
  ],
  ["complete-snowboard"],
);

testCsvOk(
  "Simple unmanaged product → untracked, not rejected",
  [
    {
      id: "c8",
      name: "Unmanaged Product",
      title: "Unmanaged Product",
      handle: "unmanaged-product",
      manage_stock: false,
      stock_status: "instock",
    },
  ],
  ["unmanaged-product"],
);

testCsvOk(
  "Independently managed variations retain own qty",
  [
    {
      id: "c9",
      name: "Independent Product",
      title: "Independent Product",
      handle: "independent-product",
      manage_stock: true,
      stock_quantity: 30,
      stock_status: "instock",
      variations: [
        { id: "c9a", manage_stock: true, stock_quantity: 10, stock_status: "instock", sku: "", price: "10" },
        { id: "c9b", manage_stock: true, stock_quantity: 20, stock_status: "instock", sku: "", price: "20" },
      ],
    },
  ],
  ["independent-product"],
);

console.log(`\n=== Results: ${passed} passed, ${failed} failed ===`);
process.exit(failed > 0 ? 1 : 0);

