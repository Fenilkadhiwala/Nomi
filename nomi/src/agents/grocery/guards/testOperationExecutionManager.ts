import assert from "node:assert/strict";

import { OperationExecutionManager } from "./operationExecutionManager";

import type {
  GroceryOperation,
  GroceryIntentClassification,
} from "../intent/types";

function createOperation(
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

function createClassification(
  operations: GroceryOperation[],

  overrides: Partial<GroceryIntentClassification> = {},
): GroceryIntentClassification {
  return {
    operations,

    requiresClarification: false,

    clarificationQuestion: null,

    source: "llm",

    ...overrides,
  };
}

function createMixedManager() {
  return new OperationExecutionManager(
    createClassification([
      createOperation({
        intent: "remove_item",
        request: "Remove eggs",
        itemHint: "eggs",
        quantity: null,
        allowPersonalization: false,
      }),

      createOperation({
        request: "Add two breads",
        itemHint: "bread",
        quantity: 2,
      }),
    ]),
  );
}

function createMultiAddManager() {
  return new OperationExecutionManager(
    createClassification([
      createOperation({
        request: "Add milk",
        itemHint: "milk",
      }),

      createOperation({
        request: "Add eggs",
        itemHint: "eggs",
      }),
    ]),
  );
}

let passed = 0;

let failed = 0;

function test(
  name: string,

  callback: () => void,
): void {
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
// OPERATION INITIALIZATION
// ========================================

test("Creates independent operation guards", () => {
  const manager = createMixedManager();

  assert.equal(manager.getOperations().length, 2);

  assert.equal(manager.getOperation(0)?.intent, "remove_item");

  assert.equal(manager.getOperation(1)?.intent, "add_item");
});

test("Preserves extracted product and quantity", () => {
  const manager = createMixedManager();

  assert.equal(manager.getOperation(1)?.itemHint, "bread");

  assert.equal(manager.getOperation(1)?.quantity, 2);
});

test("Invalid operation index is rejected", () => {
  const manager = createMixedManager();

  assert.equal(manager.canExecuteTool(99, "add_to_cart").allowed, false);
});

test("Negative operation index is rejected", () => {
  const manager = createMixedManager();

  assert.equal(manager.canExecuteTool(-1, "search_products").allowed, false);
});

test("Fractional operation index is rejected", () => {
  const manager = createMixedManager();

  assert.equal(manager.canExecuteTool(0.5, "search_products").allowed, false);
});

// ========================================
// TOOL AUTHORIZATION
// ========================================

test("Removal operation cannot add products", () => {
  const manager = createMixedManager();

  assert.equal(manager.canExecuteTool(0, "add_to_cart").allowed, false);
});

test("Addition operation cannot remove products", () => {
  const manager = createMixedManager();

  assert.equal(manager.canExecuteTool(1, "remove_from_cart").allowed, false);
});

test("Addition requires its own product search", () => {
  const manager = createMultiAddManager();

  manager.recordExecution(0, "search_products", "success");

  assert.equal(manager.canExecuteTool(0, "add_to_cart").allowed, true);

  assert.equal(manager.canExecuteTool(1, "add_to_cart").allowed, false);
});

test("Failed search does not authorize addition", () => {
  const manager = createMultiAddManager();

  manager.recordExecution(0, "search_products", "failed");

  assert.equal(manager.canExecuteTool(0, "add_to_cart").allowed, false);
});

test("Blocked search does not authorize addition", () => {
  const manager = createMultiAddManager();

  manager.recordExecution(0, "search_products", "blocked");

  assert.equal(manager.canExecuteTool(0, "add_to_cart").allowed, false);
});

test("Removal requires successful cart retrieval", () => {
  const manager = createMixedManager();

  assert.equal(manager.canExecuteTool(0, "remove_from_cart").allowed, false);

  manager.recordExecution(0, "display_cart", "success");

  assert.equal(manager.canExecuteTool(0, "remove_from_cart").allowed, true);
});

// ========================================
// COMPLETION VALIDATION
// ========================================

test("One completed operation cannot complete all operations", () => {
  const manager = createMultiAddManager();

  manager.recordExecution(0, "search_products", "success");

  manager.recordExecution(0, "add_to_cart", "success");

  const result = manager.evaluateCompletion();

  assert.equal(result.canComplete, false);

  assert.equal(result.allOperationsCompleted, false);
});

test("All successful operations complete the request", () => {
  const manager = createMultiAddManager();

  for (const index of [0, 1]) {
    manager.recordExecution(index, "search_products", "success");

    manager.recordExecution(index, "add_to_cart", "success");
  }

  const result = manager.evaluateCompletion();

  assert.equal(result.canComplete, true);

  assert.equal(result.allOperationsCompleted, true);
});

test("Pending selection permits conversational completion", () => {
  const manager = createMultiAddManager();

  manager.recordExecution(0, "search_products", "success");

  manager.recordExecution(0, "add_to_cart", "success");

  manager.recordExecution(1, "search_products", "success");

  manager.setPendingSelection(1, true);

  const result = manager.evaluateCompletion();

  assert.equal(result.canComplete, true);

  assert.equal(result.allOperationsCompleted, false);

  assert.equal(result.operations[1].completion.status, "awaiting_selection");
});

test("Pending selection blocks only its own mutation", () => {
  const manager = createMultiAddManager();

  for (const index of [0, 1]) {
    manager.recordExecution(index, "search_products", "success");
  }

  manager.setPendingSelection(0, true);

  assert.equal(manager.canExecuteTool(0, "add_to_cart").allowed, false);

  assert.equal(manager.canExecuteTool(1, "add_to_cart").allowed, true);
});

test("Clarification blocks all classified operations", () => {
  const manager = new OperationExecutionManager(
    createClassification([createOperation(), createOperation()], {
      requiresClarification: true,
      clarificationQuestion: "Which product?",
    }),
  );

  assert.equal(manager.canExecuteTool(0, "search_products").allowed, false);

  assert.equal(manager.canExecuteTool(1, "search_products").allowed, false);

  assert.equal(manager.evaluateCompletion().allOperationsCompleted, false);
});

test("Fallback classification blocks execution", () => {
  const manager = new OperationExecutionManager(
    createClassification([createOperation()], { source: "fallback" }),
  );

  assert.equal(manager.canExecuteTool(0, "search_products").allowed, false);
});

test("Empty classification cannot complete", () => {
  const manager = new OperationExecutionManager(createClassification([]));

  assert.equal(manager.evaluateCompletion().canComplete, false);

  assert.equal(manager.evaluateCompletion().allOperationsCompleted, false);
});

// ========================================
// PRODUCT SELECTION
// ========================================

test("Informational selection cannot authorize addition", () => {
  const manager = new OperationExecutionManager(
    createClassification([
      createOperation({
        intent: "select_product",
        allowPersonalization: false,
      }),
    ]),
  );

  manager.setValidProductSelection(0, true, false);

  assert.equal(manager.canExecuteTool(0, "add_to_cart").allowed, false);
});

test("Validated purchase selection permits addition", () => {
  const manager = new OperationExecutionManager(
    createClassification([
      createOperation({
        intent: "select_product",
        allowPersonalization: false,
      }),
    ]),
  );

  manager.setValidProductSelection(0, true, true);

  assert.equal(manager.canExecuteTool(0, "add_to_cart").allowed, true);
});

// ========================================
// EXECUTION STATE ISOLATION
// ========================================

test("Execution history is isolated by operation", () => {
  const manager = createMultiAddManager();

  manager.recordExecution(0, "search_products", "success");

  const summary = manager.getExecutionSummary();

  assert.equal(summary[0].execution.executions.length, 1);

  assert.equal(summary[1].execution.executions.length, 0);
});

test("Returned operations cannot modify internal classification", () => {
  const manager = createMultiAddManager();

  const operation = manager.getOperation(0)!;

  operation.intent = "clear_cart";

  assert.equal(manager.getOperation(0)?.intent, "add_item");
});

test("Invalid operation cannot record execution", () => {
  const manager = createMultiAddManager();

  assert.throws(() => {
    manager.recordExecution(99, "add_to_cart", "success");
  });
});

test("Execution summary cannot modify internal execution history", () => {
  const manager = createMultiAddManager();

  manager.recordExecution(0, "search_products", "success");

  const summary = manager.getExecutionSummary();

  summary[0].execution.executions.length = 0;

  assert.equal(manager.hasSuccessfulExecution(0, "search_products"), true);
});

console.log("\n========================================");

console.log(`${passed}/${passed + failed} tests passed.`);

console.log("========================================");

if (failed > 0) {
  process.exitCode = 1;
}
