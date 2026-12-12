import assert from "node:assert/strict";

import { OperationExecutionManager } from "./operationExecutionManager";

import { validateSearchOperation } from "./searchOperationGuard";

import type {
  GroceryOperation,
  GroceryIntentClassification,
} from "../intent/types";

// ========================================
// TEST HELPERS
// ========================================

function createOperation(
  overrides: Partial<GroceryOperation> = {},
): GroceryOperation {
  return {
    intent: "add_item",

    request: "Add two breads",

    itemHint: "bread",

    quantity: 2,

    allowPersonalization: true,

    ...overrides,
  };
}

function createManager(
  operations: GroceryOperation[] = [createOperation()],

  overrides: Partial<GroceryIntentClassification> = {},
) {
  return new OperationExecutionManager({
    operations,

    requiresClarification: false,

    clarificationQuestion: null,

    source: "llm",

    ...overrides,
  });
}

function createArgs(overrides: Record<string, unknown> = {}) {
  return {
    itemHint: "bread",

    quantity: 2,

    allowPersonalization: true,

    ...overrides,
  };
}

let passed = 0;

let failed = 0;

function test(
  name: string,

  callback: () => void,
) {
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

// ========================================
// VALID SEARCH ARGUMENTS
// ========================================

test("Matching product search is allowed", () => {
  const result: any = validateSearchOperation(
    createManager(),

    createArgs(),
  );

  assert.equal(result.allowed, true);

  if (!result.allowed) {
    throw new Error(result.reason);
  }

  assert.equal(result.operationIndex, 0);

  assert.equal(result.args.itemHint, "bread");

  assert.equal(result.args.quantity, 2);

  assert.equal(result.quantityCorrected, false);
});

test("Case differences are normalized", () => {
  const result = validateSearchOperation(
    createManager(),

    createArgs({ itemHint: "BREAD" }),
  );

  assert.equal(result.allowed, true);
});

test("Known generic plurals are normalized", () => {
  const result = validateSearchOperation(
    createManager(),

    createArgs({ itemHint: "breads" }),
  );

  assert.equal(result.allowed, true);
});

test("Extra whitespace is normalized", () => {
  const result = validateSearchOperation(
    createManager(),

    createArgs({ itemHint: "  bread  " }),
  );

  assert.equal(result.allowed, true);
});

// ========================================
// PRODUCT VALIDATION
// ========================================

test("Unrequested product is blocked", () => {
  const result = validateSearchOperation(
    createManager(),

    createArgs({ itemHint: "milk" }),
  );

  assert.equal(result.allowed, false);
});

test("LLM cannot rewrite generic product using memory", () => {
  const result = validateSearchOperation(
    createManager(),

    createArgs({ itemHint: "Wonder Bread" }),
  );

  assert.equal(result.allowed, false);
});

test("Explicit product requirement is preserved", () => {
  const manager = createManager([
    createOperation({
      request: "Add almond milk",

      itemHint: "almond milk",

      quantity: 1,

      allowPersonalization: false,
    }),
  ]);

  const result = validateSearchOperation(
    manager,

    createArgs({
      itemHint: "almond milk",

      quantity: 1,
    }),
  );

  assert.equal(result.allowed, true);

  if (result.allowed) {
    assert.equal(result.args.itemHint, "almond milk");
  }
});

test("Removing explicit product requirement is blocked", () => {
  const manager = createManager([
    createOperation({
      request: "Add almond milk",

      itemHint: "almond milk",

      quantity: 1,

      allowPersonalization: false,
    }),
  ]);

  const result = validateSearchOperation(
    manager,

    createArgs({ itemHint: "milk" }),
  );

  assert.equal(result.allowed, false);
});

// ========================================
// QUANTITY VALIDATION
// ========================================

test("Incorrect quantity is corrected", () => {
  const result = validateSearchOperation(
    createManager(),

    createArgs({ quantity: 5 }),
  );

  assert.equal(result.allowed, true);

  if (result.allowed) {
    assert.equal(result.args.quantity, 2);

    assert.equal(result.quantityCorrected, true);
  }
});

test("Missing quantity uses classified quantity", () => {
  const result = validateSearchOperation(
    createManager(),

    {
      itemHint: "bread",

      allowPersonalization: true,
    },
  );

  assert.equal(result.allowed, true);

  if (result.allowed) {
    assert.equal(result.args.quantity, 2);
  }
});

test("Negative quantity is rejected", () => {
  assert.equal(
    validateSearchOperation(
      createManager(),

      createArgs({ quantity: -1 }),
    ).allowed,

    false,
  );
});

test("Zero quantity is rejected", () => {
  assert.equal(
    validateSearchOperation(
      createManager(),

      createArgs({ quantity: 0 }),
    ).allowed,

    false,
  );
});

test("Fractional quantity is rejected", () => {
  assert.equal(
    validateSearchOperation(
      createManager(),

      createArgs({ quantity: 1.5 }),
    ).allowed,

    false,
  );
});

test("String quantity is rejected", () => {
  assert.equal(
    validateSearchOperation(
      createManager(),

      createArgs({ quantity: "2" }),
    ).allowed,

    false,
  );
});

test("Invalid classified quantity is rejected", () => {
  const manager = createManager([createOperation({ quantity: null })]);

  assert.equal(
    validateSearchOperation(
      manager,

      createArgs(),
    ).allowed,

    false,
  );
});

// ========================================
// MULTIPLE OPERATIONS
// ========================================

test("Search matches correct product operation", () => {
  const manager = createManager([
    createOperation(),

    createOperation({
      request: "Add three milks",

      itemHint: "milk",

      quantity: 3,
    }),
  ]);

  const result = validateSearchOperation(
    manager,

    createArgs({
      itemHint: "milk",

      quantity: 3,
    }),
  );

  assert.equal(result.allowed, true);

  if (result.allowed) {
    assert.equal(result.operationIndex, 1);

    assert.equal(result.args.quantity, 3);
  }
});

test("Multiple matching operations are rejected", () => {
  const manager = createManager([
    createOperation(),

    createOperation({ quantity: 3 }),
  ]);

  assert.equal(
    validateSearchOperation(
      manager,

      createArgs(),
    ).allowed,

    false,
  );
});

test("Completed operation cannot search again", () => {
  const manager = createManager();

  manager.recordExecution(0, "search_products", "success");

  manager.recordExecution(0, "add_to_cart", "success");

  assert.equal(
    validateSearchOperation(
      manager,

      createArgs(),
    ).allowed,

    false,
  );
});

test("Pending selection cannot trigger another search", () => {
  const manager = createManager();

  manager.recordExecution(0, "search_products", "success");

  manager.setPendingSelection(0, true);

  assert.equal(
    validateSearchOperation(
      manager,

      createArgs(),
    ).allowed,

    false,
  );
});

test("Failed search can be retried", () => {
  const manager = createManager();

  manager.recordExecution(0, "search_products", "failed");

  assert.equal(
    validateSearchOperation(
      manager,

      createArgs(),
    ).allowed,

    true,
  );
});

// ========================================
// INTENT VALIDATION
// ========================================

test("Removal cannot authorize product search", () => {
  const manager = createManager([
    createOperation({
      intent: "remove_item",

      quantity: null,
    }),
  ]);

  assert.equal(
    validateSearchOperation(
      manager,

      createArgs(),
    ).allowed,

    false,
  );
});

test("Catalog inquiry uses neutral search quantity", () => {
  const manager = createManager([
    createOperation({
      intent: "product_inquiry",

      quantity: null,

      allowPersonalization: false,
    }),
  ]);

  const result = validateSearchOperation(
    manager,

    createArgs({ quantity: 5 }),
  );

  assert.equal(result.allowed, true);

  if (result.allowed) {
    assert.equal(result.args.quantity, 1);
  }
});

test("Clarification blocks search", () => {
  const manager = createManager(
    [createOperation()],

    {
      requiresClarification: true,

      clarificationQuestion: "Which product?",
    },
  );

  assert.equal(
    validateSearchOperation(
      manager,

      createArgs(),
    ).allowed,

    false,
  );
});

test("Fallback classification blocks search", () => {
  const manager = createManager(
    [createOperation()],

    { source: "fallback" },
  );

  assert.equal(
    validateSearchOperation(
      manager,

      createArgs(),
    ).allowed,

    false,
  );
});

// ========================================
// MALFORMED TOOL ARGUMENTS
// ========================================

test("Missing product hint is rejected", () => {
  assert.equal(
    validateSearchOperation(
      createManager(),

      {
        quantity: 2,

        allowPersonalization: true,
      },
    ).allowed,

    false,
  );
});

test("Empty product hint is rejected", () => {
  assert.equal(
    validateSearchOperation(
      createManager(),

      createArgs({ itemHint: "   " }),
    ).allowed,

    false,
  );
});

test("Invalid personalization type is rejected", () => {
  assert.equal(
    validateSearchOperation(
      createManager(),

      createArgs({
        allowPersonalization: "true",
      }),
    ).allowed,

    false,
  );
});

test("Unexpected arguments are rejected", () => {
  assert.equal(
    validateSearchOperation(
      createManager(),

      createArgs({
        userId: 999,

        groupId: 999,
      }),
    ).allowed,

    false,
  );
});

test("Null tool arguments are rejected", () => {
  assert.equal(
    validateSearchOperation(
      createManager(),

      null,
    ).allowed,

    false,
  );
});

console.log("\n========================================");

console.log(`${passed}/${passed + failed} tests passed.`);

console.log("========================================");

if (failed > 0) {
  process.exitCode = 1;
}
