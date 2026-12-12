import assert from "node:assert/strict";

import { classifyDeterministically } from "./groceryIntentClassifier";

import {
  groceryOperationSchema,
  groceryIntentClassificationSchema,
} from "./schema";

let passed = 0;
let failed = 0;

function test(name: string, callback: () => void) {
  try {
    callback();

    passed++;

    console.log(`PASS | ${name}`);
  } catch (error) {
    failed++;

    console.error(`FAIL | ${name}`);

    console.error(error);
  }
}

const validAddOperation = {
  intent: "add_item",

  request: "Add two breads",

  itemHint: "bread",

  quantity: 2,

  allowPersonalization: true,
};

// ========================================
// DETERMINISTIC EXTRACTION
// ========================================

test("Catalog inquiry extracts product", () => {
  const result = classifyDeterministically("Do you have eggs?");

  assert.equal(result?.source, "deterministic");

  assert.equal(result?.operations[0].intent, "product_inquiry");

  assert.equal(result?.operations[0].itemHint, "eggs");

  assert.equal(result?.operations[0].quantity, null);
});

test("Plural bread is normalized", () => {
  const result = classifyDeterministically("Do you have breads?");

  assert.equal(result?.operations[0].itemHint, "bread");
});

test("Product type inquiry extracts product", () => {
  const result = classifyDeterministically("What types of milk do you have?");

  assert.equal(result?.operations[0].itemHint, "milk");
});

test("Explicit brand is preserved", () => {
  const result = classifyDeterministically("Is Wonder Bread available?");

  assert.equal(result?.operations[0].itemHint, "wonder bread");
});

test("Price inquiry extracts product", () => {
  const result = classifyDeterministically("How much does rice cost?");

  assert.equal(result?.operations[0].itemHint, "rice");
});

test("Catalog inquiry disables personalization", () => {
  const result = classifyDeterministically("Do you have bread?");

  assert.equal(result?.operations[0].allowPersonalization, false);
});

test("Cart inquiry remains separate from catalog", () => {
  const result = classifyDeterministically("Do we have eggs in our cart?");

  assert.equal(result?.operations[0].intent, "cart_inquiry");
});

test("View cart has no product or quantity", () => {
  const result = classifyDeterministically("Show my cart");

  assert.equal(result?.operations[0].itemHint, null);

  assert.equal(result?.operations[0].quantity, null);
});

test("Multiple products are deferred to LLM", () => {
  assert.equal(classifyDeterministically("Add milk and eggs"), null);
});

test("Multiple catalog products are deferred to LLM", () => {
  assert.equal(classifyDeterministically("Do you have milk and eggs?"), null);
});

test("Conditional requests are deferred to LLM", () => {
  assert.equal(classifyDeterministically("Add bread if it is available"), null);
});

test("Negated requests are deferred to LLM", () => {
  assert.equal(classifyDeterministically("Do not add bread"), null);
});

test("Newline-separated requests are deferred", () => {
  assert.equal(classifyDeterministically("Do you have eggs?\nAdd bread"), null);
});

// ========================================
// SCHEMA VALIDATION
// ========================================

test("Valid structured addition is accepted", () => {
  const result = groceryOperationSchema.safeParse(validAddOperation);

  assert.equal(result.success, true);
});

test("Addition without product is rejected", () => {
  const result = groceryOperationSchema.safeParse({
    ...validAddOperation,

    itemHint: null,
  });

  assert.equal(result.success, false);
});

test("Addition without quantity is rejected", () => {
  const result = groceryOperationSchema.safeParse({
    ...validAddOperation,

    quantity: null,
  });

  assert.equal(result.success, false);
});

test("Zero quantity is rejected", () => {
  const result = groceryOperationSchema.safeParse({
    ...validAddOperation,

    quantity: 0,
  });

  assert.equal(result.success, false);
});

test("Negative quantity is rejected", () => {
  const result = groceryOperationSchema.safeParse({
    ...validAddOperation,

    quantity: -2,
  });

  assert.equal(result.success, false);
});

test("Fractional quantity is rejected", () => {
  const result = groceryOperationSchema.safeParse({
    ...validAddOperation,

    quantity: 1.5,
  });

  assert.equal(result.success, false);
});

test("String quantity is rejected", () => {
  const result = groceryOperationSchema.safeParse({
    ...validAddOperation,

    quantity: "2",
  });

  assert.equal(result.success, false);
});

test("Empty product hint is rejected", () => {
  const result = groceryOperationSchema.safeParse({
    ...validAddOperation,

    itemHint: "   ",
  });

  assert.equal(result.success, false);
});

test("Catalog inquiry supports null quantity", () => {
  const result = groceryOperationSchema.safeParse({
    intent: "product_inquiry",

    request: "Do you have eggs?",

    itemHint: "eggs",

    quantity: null,

    allowPersonalization: false,
  });

  assert.equal(result.success, true);
});

test("Catalog inquiry rejects purchase quantity", () => {
  const result = groceryOperationSchema.safeParse({
    intent: "product_inquiry",

    request: "Do you have eggs?",

    itemHint: "eggs",

    quantity: 1,

    allowPersonalization: false,
  });

  assert.equal(result.success, false);
});

test("Product selection preserves pending quantity", () => {
  const result = groceryOperationSchema.safeParse({
    intent: "select_product",

    request: "Add the second one",

    itemHint: null,

    quantity: null,

    allowPersonalization: false,
  });

  assert.equal(result.success, true);
});

test("Explicit selection quantity is supported", () => {
  const result = groceryOperationSchema.safeParse({
    intent: "select_product",

    request: "Add three of the second one",

    itemHint: null,

    quantity: 3,

    allowPersonalization: false,
  });

  assert.equal(result.success, true);
});

test("Multiple structured operations are supported", () => {
  const result = groceryIntentClassificationSchema.safeParse({
    operations: [
      validAddOperation,

      {
        intent: "add_item",

        request: "Add three milks",

        itemHint: "milk",

        quantity: 3,

        allowPersonalization: true,
      },

      {
        intent: "add_item",

        request: "Add pasture-raised eggs",

        itemHint: "pasture-raised eggs",

        quantity: 1,

        allowPersonalization: false,
      },
    ],

    requiresClarification: false,

    clarificationQuestion: null,
  });

  assert.equal(result.success, true);

  if (result.success) {
    assert.equal(result.data.operations.length, 3);

    assert.equal(result.data.operations[1].quantity, 3);

    assert.equal(result.data.operations[2].allowPersonalization, false);
  }
});

test("Clarification without operations is supported", () => {
  const result = groceryIntentClassificationSchema.safeParse({
    operations: [],

    requiresClarification: true,

    clarificationQuestion: "Which product would you like?",
  });

  assert.equal(result.success, true);
});

test("Empty successful classification is rejected", () => {
  const result = groceryIntentClassificationSchema.safeParse({
    operations: [],

    requiresClarification: false,

    clarificationQuestion: null,
  });

  assert.equal(result.success, false);
});

// ========================================
// TEST SUMMARY
// ========================================

console.log(`\n${passed}/${passed + failed} tests passed.`);

if (failed > 0) {
  process.exitCode = 1;
}
