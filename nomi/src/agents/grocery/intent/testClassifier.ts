import assert from "node:assert/strict";

import { classifyDeterministically } from "./groceryIntentClassifier";

import type { GroceryIntent } from "./types";

const tests: {
  message: string;
  expected: GroceryIntent | null;
}[] = [
  {
    message: "Do you have bread?",
    expected: "product_inquiry",
  },
  {
    message: "Do you have breads?",
    expected: "product_inquiry",
  },
  {
    message: "Do you have eggs?",
    expected: "product_inquiry",
  },
  {
    message: "What types of milk do you have?",
    expected: "product_inquiry",
  },
  {
    message: "Is Wonder Bread available?",
    expected: "product_inquiry",
  },
  {
    message: "Do we have bread in our cart?",
    expected: "cart_inquiry",
  },
  {
    message: "How many eggs did I add?",
    expected: "cart_inquiry",
  },
  {
    message: "Show my cart",
    expected: "view_cart",
  },
  {
    message: "What's in our cart?",
    expected: "view_cart",
  },
  {
    message: "Clear my cart",
    expected: "clear_cart",
  },
  {
    message: "Remove everything from our cart",
    expected: "clear_cart",
  },
  {
    message: "Add 2 more milks",
    expected: "change_quantity",
  },
  {
    message: "Remove 2 breads",
    expected: "change_quantity",
  },
  {
    message: "Change milk quantity to 5",
    expected: "change_quantity",
  },
  {
    message: "Add two breads",
    expected: null,
  },
  {
    message: "Add sourdough bread",
    expected: null,
  },
  {
    message: "Remove eggs and add milk",
    expected: null,
  },
  {
    message: "Do not clear my cart",
    expected: null,
  },
  {
    message: "Do you have my saved preferences?",
    expected: null,
  },
  {
    message: "Do you have bread and eggs?",
    expected: null,
  },
];

let passed = 0;

for (const test of tests) {
  const result = classifyDeterministically(test.message);

  const actual = result?.operations[0]?.intent ?? null;

  assert.equal(
    actual,
    test.expected,
    `Classification failed for: ${test.message}`,
  );

  if (result) {
    assert.equal(result.operations[0].allowPersonalization, false);
  }

  passed++;

  console.log(`PASS | ${test.message} → ${actual ?? "LLM fallback"}`);
}

console.log(`\n${passed}/${tests.length} tests passed.`);
