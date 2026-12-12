import assert from "node:assert/strict";

import { enforceRequestPersonalization } from "./requestPersonalizationGuard";

import type { GroceryOperation } from "../intent/types";

function operation(
  overrides: Partial<GroceryOperation> = {},
): GroceryOperation {
  return {
    intent: "add_item",
    request: "Add bread",
    itemHint: "bread",
    quantity: 1,
    allowPersonalization: true,
    ...overrides,
  };
}

const cases: {
  name: string;
  request: string;
  operation: GroceryOperation;
  expected: boolean;
  memoryFailed?: boolean;
  memoryCount?: number;
}[] = [
  {
    name: "Generic bread addition",
    request: "Add bread",
    operation: operation(),
    expected: true,
  },
  {
    name: "Generic plural product",
    request: "Add two breads",
    operation: operation({ quantity: 2 }),
    expected: true,
  },
  {
    name: "Corrects classifier false negative",
    request: "Add two bags of rice",
    operation: operation({
      itemHint: "rice",
      quantity: 2,
      allowPersonalization: false,
    }),
    expected: true,
  },
  {
    name: "Generic counting unit",
    request: "Add three bottles of milk",
    operation: operation({
      itemHint: "milk",
      quantity: 3,
    }),
    expected: true,
  },
  {
    name: "Compound generic product",
    request: "Add mac and cheese",
    operation: operation({
      itemHint: "mac and cheese",
    }),
    expected: true,
  },
  {
    name: "Explicit brand",
    request: "Add Wonder Bread",
    operation: operation({
      itemHint: "Wonder Bread",
    }),
    expected: false,
  },
  {
    name: "Classifier omitted explicit brand",
    request: "Add Wonder Bread",
    operation: operation(),
    expected: false,
  },
  {
    name: "Explicit product type",
    request: "Add almond milk",
    operation: operation({
      itemHint: "almond milk",
    }),
    expected: false,
  },
  {
    name: "Explicit package size",
    request: "Add 20 oz bread",
    operation: operation(),
    expected: false,
  },
  {
    name: "Purchase for another person",
    request: "Add bread for my roommate",
    operation: operation(),
    expected: false,
  },
  {
    name: "Conditional addition",
    request: "Add bread if it is cheap",
    operation: operation(),
    expected: false,
  },
  {
    name: "Negated addition",
    request: "Do not add bread",
    operation: operation(),
    expected: false,
  },
  {
    name: "Hypothetical addition",
    request: "What if I add bread?",
    operation: operation(),
    expected: false,
  },
  {
    name: "Incorrect extracted quantity",
    request: "Add two breads",
    operation: operation({ quantity: 5 }),
    expected: false,
  },
  {
    name: "Catalog browsing",
    request: "Do you have bread?",
    operation: operation({
      intent: "product_inquiry",
      quantity: null,
    }),
    expected: false,
  },
  {
    name: "Memory processing failure",
    request: "Add bread",
    operation: operation(),
    memoryFailed: true,
    expected: false,
  },
  {
    name: "No saved memories",
    request: "Add bread",
    operation: operation(),
    memoryCount: 0,
    expected: false,
  },
  {
    name: "Mixed request remains conservative",
    request: "Add bread and milk",
    operation: operation(),
    expected: false,
  },
];

let passed = 0;

for (const entry of cases) {
  const result = enforceRequestPersonalization({
    originalRequest: entry.request,
    operation: entry.operation,
    memoryProcessingFailed: entry.memoryFailed ?? false,
    userMemoryCount: entry.memoryCount ?? 1,
  });

  assert.equal(result.allowPersonalization, entry.expected, entry.name);

  passed++;

  console.log(`PASS | ${entry.name}`);
}

console.log(`\n${passed}/${cases.length} tests passed.`);
