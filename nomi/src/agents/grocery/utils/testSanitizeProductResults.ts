import assert from "node:assert/strict";

import { sanitizeProductResults } from "./sanitizeProductResults";

let passed = 0;

function test(name: string, callback: () => void): void {
  callback();

  passed++;

  console.log(`PASS | ${name}`);
}

// ========================================
// SAMPLE DATABASE PRODUCT
// ========================================

const sampleProduct = {
  id: 12,

  name: "Large Eggs",

  brand: "Eggland's Best",

  category: "Dairy",

  pack_size: "12 ct",

  price_cents: 429,

  image_url: "https://example.com/eggs.jpg",

  keywords: ["eggs", "large eggs", "egg"],

  search_text: "egglands best large eggs",

  score: 0.85,
};

// ========================================
// 1. VALID PRODUCT
// ========================================

test("Valid product is preserved", () => {
  const result = sanitizeProductResults([sampleProduct]);

  assert.equal(result.validCount, 1);

  assert.deepEqual(result.products[0], {
    image_url: sampleProduct.image_url,
    id: 12,
    name: "Large Eggs",
    brand: "Eggland's Best",
    pack_size: "12 ct",
    price_cents: 429,
  });
});

// ========================================
// 2. REMOVE INTERNAL FIELDS
// ========================================

test("Internal keywords are removed", () => {
  const result = sanitizeProductResults([sampleProduct]);

  assert.equal("keywords" in result.products[0], false);
});

test("Internal search text is removed", () => {
  const result = sanitizeProductResults([sampleProduct]);

  assert.equal("search_text" in result.products[0], false);
});

test("Internal similarity score is removed", () => {
  const result = sanitizeProductResults([sampleProduct]);

  assert.equal("score" in result.products[0], false);
});

test("Public image URL survives, internal category is removed", () => {
  const result = sanitizeProductResults([sampleProduct]);

  assert.equal("category" in result.products[0], false);

  assert.equal(result.products[0].image_url, sampleProduct.image_url);
});

test("Unexpected future fields are removed", () => {
  const result = sanitizeProductResults([
    {
      ...sampleProduct,

      supplierCost: 100,

      internalNotes: "Private information",
    },
  ]);

  assert.equal("supplierCost" in result.products[0], false);

  assert.equal("internalNotes" in result.products[0], false);
});

// ========================================
// 3. OPTIONAL PRODUCT FIELDS
// ========================================

test("Nullable brand is supported", () => {
  const result = sanitizeProductResults([
    {
      ...sampleProduct,
      brand: null,
    },
  ]);

  assert.equal(result.products[0].brand, null);
});

test("Nullable package size is supported", () => {
  const result = sanitizeProductResults([
    {
      ...sampleProduct,
      pack_size: null,
    },
  ]);

  assert.equal(result.products[0].pack_size, null);
});

test("Missing optional fields are supported", () => {
  const result = sanitizeProductResults([
    {
      id: 1,
      name: "Bread",
      price_cents: 299,
    },
  ]);

  assert.deepEqual(result.products[0], {
    id: 1,
    name: "Bread",
    brand: null,
    pack_size: null,
    price_cents: 299,
  });
});

test("Product text is trimmed", () => {
  const result = sanitizeProductResults([
    {
      ...sampleProduct,
      name: "  Large Eggs  ",
      brand: "  Eggland's Best  ",
      pack_size: "  12 ct  ",
    },
  ]);

  assert.equal(result.products[0].name, "Large Eggs");

  assert.equal(result.products[0].brand, "Eggland's Best");

  assert.equal(result.products[0].pack_size, "12 ct");
});

// ========================================
// 4. PRICE VALIDATION
// ========================================

test("Zero price is supported", () => {
  const result = sanitizeProductResults([
    {
      ...sampleProduct,
      price_cents: 0,
    },
  ]);

  assert.equal(result.products[0].price_cents, 0);
});

test("Negative price is rejected", () => {
  assert.throws(() =>
    sanitizeProductResults([
      {
        ...sampleProduct,
        price_cents: -100,
      },
    ]),
  );
});

test("Fractional price cents are rejected", () => {
  assert.throws(() =>
    sanitizeProductResults([
      {
        ...sampleProduct,
        price_cents: 299.5,
      },
    ]),
  );
});

test("String price is rejected", () => {
  assert.throws(() =>
    sanitizeProductResults([
      {
        ...sampleProduct,
        price_cents: "429",
      },
    ]),
  );
});

// ========================================
// 5. PRODUCT ID VALIDATION
// ========================================

test("Negative product ID is rejected", () => {
  assert.throws(() =>
    sanitizeProductResults([
      {
        ...sampleProduct,
        id: -1,
      },
    ]),
  );
});

test("String product ID is rejected", () => {
  assert.throws(() =>
    sanitizeProductResults([
      {
        ...sampleProduct,
        id: "12",
      },
    ]),
  );
});

test("Empty product name is rejected", () => {
  assert.throws(() =>
    sanitizeProductResults([
      {
        ...sampleProduct,
        name: "   ",
      },
    ]),
  );
});

// ========================================
// 6. DUPLICATE PRODUCTS
// ========================================

test("Duplicate product IDs are removed", () => {
  const result = sanitizeProductResults([sampleProduct, sampleProduct]);

  assert.equal(result.originalCount, 2);

  assert.equal(result.validCount, 1);

  assert.equal(result.duplicateCount, 1);
});

// ========================================
// 7. PRODUCT ORDERING
// ========================================

test("Original product ordering is preserved", () => {
  const result = sanitizeProductResults([
    {
      ...sampleProduct,
      id: 30,
    },
    {
      ...sampleProduct,
      id: 10,
    },
    {
      ...sampleProduct,
      id: 20,
    },
  ]);

  assert.deepEqual(
    result.products.map((product) => product.id),
    [30, 10, 20],
  );
});

// ========================================
// 8. INVALID PRODUCT HANDLING
// ========================================

test("Invalid records do not remove valid products", () => {
  const result = sanitizeProductResults([
    sampleProduct,

    {
      id: -1,
      name: "Invalid Product",
      price_cents: 200,
    },

    null,
  ]);

  assert.equal(result.originalCount, 3);

  assert.equal(result.validCount, 1);

  assert.equal(result.invalidCount, 2);
});

test("Completely invalid product results throw an error", () => {
  assert.throws(() => sanitizeProductResults([null, {}, "invalid"]));
});

// ========================================
// 9. EMPTY RESULTS
// ========================================

test("Empty search results are supported", () => {
  const result = sanitizeProductResults([]);

  assert.deepEqual(result, {
    products: [],
    originalCount: 0,
    validCount: 0,
    invalidCount: 0,
    duplicateCount: 0,
  });
});

// ========================================
// 10. INVALID RESPONSE STRUCTURES
// ========================================

test("Null search response is rejected", () => {
  assert.throws(() => sanitizeProductResults(null));
});

test("Non-array search response is rejected", () => {
  assert.throws(() =>
    sanitizeProductResults({
      products: [sampleProduct],
    }),
  );
});

console.log(`\n${passed}/24 tests passed.`);
