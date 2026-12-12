import assert from "node:assert/strict";

import { OperationExecutionManager } from "./operationExecutionManager";

import { ExecutionEvidenceStore } from "./executionEvidenceStore";

import { validateExistingCartOperation } from "./existingCartOperationGuard";

import { resolveCartMutationRequest } from "./cartMutationRequestResolver";

import type {
  GroceryOperation,
  GroceryIntentClassification,
} from "../intent/types";

import type { MutationRequest } from "./executionEvidenceStore";

// ========================================
// TEST FIXTURES
// ========================================

const bread = {
  id: 12,
  cart_id: 5,
  product_id: 101,
  name: "Wonder Bread",
  brand: "Wonder",
  pack_size: "20 oz",
  price_cents: 349,
  quantity: 3,
  added_by: 4,
};

const milk = {
  id: 13,
  cart_id: 5,
  product_id: 102,
  name: "Whole Milk",
  brand: "Example",
  pack_size: "1 gallon",
  price_cents: 499,
  quantity: 2,
  added_by: 5,
};

function createOperation(
  overrides: Partial<GroceryOperation> = {},
): GroceryOperation {
  return {
    intent: "remove_item",
    request: "Remove Wonder Bread",
    itemHint: "Wonder Bread",
    quantity: null,
    allowPersonalization: false,
    ...overrides,
  };
}

function createEnvironment(
  operations = [createOperation()],

  overrides: Partial<GroceryIntentClassification> = {},
) {
  const manager = new OperationExecutionManager({
    operations,
    requiresClarification: false,
    clarificationQuestion: null,
    source: "llm",
    ...overrides,
  });

  const store = new ExecutionEvidenceStore({
    userId: 4,
    groupId: 2,
  });

  return { manager, store };
}

type Environment = ReturnType<typeof createEnvironment>;

function recordCart(
  env: Environment,

  items = [bread, milk],

  operationIndex = 0,
) {
  env.store.recordCartSnapshot({
    success: true,
    cartId: 5,
    groupId: 2,
    items,

    itemCount: items.reduce((total, item) => total + item.quantity, 0),

    subtotalCents: items.reduce(
      (total, item) => total + item.quantity * item.price_cents,
      0,
    ),
  });

  env.manager.recordExecution(operationIndex, "display_cart", "success");
}

function validate(
  env: Environment,

  toolName = "remove_from_cart",

  args: unknown = {
    cartItemId: 12,
  },
) {
  return validateExistingCartOperation(env.manager, env.store, toolName, args);
}

function quantityOperation(
  request: string,

  itemHint: string | null = "Wonder Bread",
): GroceryOperation {
  return createOperation({
    intent: "change_quantity",
    request,
    itemHint,
  });
}

function clearOperation(): GroceryOperation {
  return createOperation({
    intent: "clear_cart",
    request: "Clear the cart",
    itemHint: null,
  });
}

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

// ========================================
// REQUEST RESOLVER
// ========================================

test("Resolves exact product removal", () => {
  assert.deepEqual(resolveCartMutationRequest(createOperation()), {
    type: "remove",
    itemHint: "wonder bread",
  });
});

test("Resolves absolute quantity", () => {
  assert.deepEqual(
    resolveCartMutationRequest(quantityOperation("Make Wonder Bread 4")),
    {
      type: "set_quantity",
      itemHint: "wonder bread",
      quantity: 4,
    },
  );
});

test("Resolves quantity with written number", () => {
  assert.deepEqual(
    resolveCartMutationRequest(quantityOperation("Set Wonder Bread to three")),
    {
      type: "set_quantity",
      itemHint: "wonder bread",
      quantity: 3,
    },
  );
});

test("Resolves relative increase", () => {
  assert.deepEqual(
    resolveCartMutationRequest(quantityOperation("Increase Wonder Bread by 2")),
    {
      type: "adjust_quantity",
      itemHint: "wonder bread",
      quantityChange: 2,
    },
  );
});

test("Resolves relative decrease", () => {
  assert.deepEqual(
    resolveCartMutationRequest(quantityOperation("Reduce Wonder Bread by 1")),
    {
      type: "adjust_quantity",
      itemHint: "wonder bread",
      quantityChange: -1,
    },
  );
});

test("Resolves add more request", () => {
  assert.deepEqual(
    resolveCartMutationRequest(quantityOperation("Add two more Wonder Breads")),
    {
      type: "adjust_quantity",
      itemHint: "wonder bread",
      quantityChange: 2,
    },
  );
});

test("Resolves remove quantity request", () => {
  assert.deepEqual(
    resolveCartMutationRequest(quantityOperation("Remove one Wonder Bread")),
    {
      type: "adjust_quantity",
      itemHint: "wonder bread",
      quantityChange: -1,
    },
  );
});

test("Resolves explicit clear cart", () => {
  assert.deepEqual(resolveCartMutationRequest(clearOperation()), {
    type: "clear_cart",
  });
});

test("Rejects conditional removal", () => {
  assert.equal(
    resolveCartMutationRequest(
      createOperation({
        request: "Remove Wonder Bread if it is expensive",
      }),
    ),
    null,
  );
});

test("Rejects negated removal", () => {
  assert.equal(
    resolveCartMutationRequest(
      createOperation({
        request: "Do not remove Wonder Bread",
      }),
    ),
    null,
  );
});

test("Rejects classifier product mismatch", () => {
  assert.equal(
    resolveCartMutationRequest(
      createOperation({
        itemHint: "milk",
      }),
    ),
    null,
  );
});

test("Rejects quantity removal classified as full removal", () => {
  assert.equal(
    resolveCartMutationRequest(
      createOperation({
        request: "Remove two Wonder Breads",
      }),
    ),
    null,
  );
});

// ========================================
// REMOVE FROM CART
// ========================================

test("Verified matching removal is allowed", () => {
  const env = createEnvironment();
  recordCart(env);

  const result = validate(env);

  assert.equal(result.allowed, true);

  if (result.allowed) {
    assert.deepEqual(result.request, {
      toolName: "remove_from_cart",
      cartItemId: 12,
    });
  }
});

test("Removal without cart retrieval is blocked", () => {
  const env = createEnvironment();

  assert.equal(validate(env).allowed, false);
});

test("Cart retrieval status without snapshot is insufficient", () => {
  const env = createEnvironment();

  env.manager.recordExecution(0, "display_cart", "success");

  assert.equal(validate(env).allowed, false);
});

test("Invented cart item ID is blocked", () => {
  const env = createEnvironment();
  recordCart(env);

  assert.equal(
    validate(env, "remove_from_cart", { cartItemId: 999 }).allowed,
    false,
  );
});

test("Unrelated cart product is blocked", () => {
  const env = createEnvironment();
  recordCart(env);

  assert.equal(
    validate(env, "remove_from_cart", { cartItemId: 13 }).allowed,
    false,
  );
});

test("Ambiguous duplicate cart entries are blocked", () => {
  const env = createEnvironment();

  recordCart(env, [
    bread,
    {
      ...bread,
      id: 14,
      added_by: 5,
    },
  ]);

  assert.equal(validate(env).allowed, false);
});

test("Generic partial product name is blocked", () => {
  const env = createEnvironment([
    createOperation({
      request: "Remove bread",
      itemHint: "bread",
    }),
  ]);

  recordCart(env);

  assert.equal(validate(env).allowed, false);
});

// ========================================
// ABSOLUTE QUANTITY
// ========================================

test("Correct absolute quantity is allowed", () => {
  const env = createEnvironment([quantityOperation("Set Wonder Bread to 4")]);

  recordCart(env);

  assert.equal(
    validate(env, "update_cart_quantity", {
      cartItemId: 12,
      quantity: 4,
    }).allowed,
    true,
  );
});

test("Incorrect absolute quantity is blocked", () => {
  const env = createEnvironment([quantityOperation("Set Wonder Bread to 4")]);

  recordCart(env);

  assert.equal(
    validate(env, "update_cart_quantity", {
      cartItemId: 12,
      quantity: 8,
    }).allowed,
    false,
  );
});

test("Absolute request cannot authorize relative adjustment", () => {
  const env = createEnvironment([quantityOperation("Set Wonder Bread to 4")]);

  recordCart(env);

  assert.equal(
    validate(env, "adjust_cart_quantity", {
      cartItemId: 12,
      quantityChange: 4,
    }).allowed,
    false,
  );
});

// ========================================
// RELATIVE QUANTITY
// ========================================

test("Correct relative increase is allowed", () => {
  const env = createEnvironment([
    quantityOperation("Add two more Wonder Breads"),
  ]);

  recordCart(env);

  assert.equal(
    validate(env, "adjust_cart_quantity", {
      cartItemId: 12,
      quantityChange: 2,
    }).allowed,
    true,
  );
});

test("Correct relative decrease is allowed", () => {
  const env = createEnvironment([
    quantityOperation("Reduce Wonder Bread by 1"),
  ]);

  recordCart(env);

  assert.equal(
    validate(env, "adjust_cart_quantity", {
      cartItemId: 12,
      quantityChange: -1,
    }).allowed,
    true,
  );
});

test("Incorrect relative quantity is blocked", () => {
  const env = createEnvironment([
    quantityOperation("Increase Wonder Bread by 2"),
  ]);

  recordCart(env);

  assert.equal(
    validate(env, "adjust_cart_quantity", {
      cartItemId: 12,
      quantityChange: 5,
    }).allowed,
    false,
  );
});

test("Incorrect adjustment direction is blocked", () => {
  const env = createEnvironment([
    quantityOperation("Reduce Wonder Bread by 1"),
  ]);

  recordCart(env);

  assert.equal(
    validate(env, "adjust_cart_quantity", {
      cartItemId: 12,
      quantityChange: 1,
    }).allowed,
    false,
  );
});

test("Resulting zero quantity is blocked", () => {
  const env = createEnvironment([
    quantityOperation("Reduce Wonder Bread by 3"),
  ]);

  recordCart(env);

  assert.equal(
    validate(env, "adjust_cart_quantity", {
      cartItemId: 12,
      quantityChange: -3,
    }).allowed,
    false,
  );
});

test("Resulting negative quantity is blocked", () => {
  const env = createEnvironment([
    quantityOperation("Reduce Wonder Bread by 5"),
  ]);

  recordCart(env);

  assert.equal(
    validate(env, "adjust_cart_quantity", {
      cartItemId: 12,
      quantityChange: -5,
    }).allowed,
    false,
  );
});

test("Relative adjustment cannot authorize full removal", () => {
  const env = createEnvironment([quantityOperation("Remove one Wonder Bread")]);

  recordCart(env);

  assert.equal(validate(env).allowed, false);
});

// ========================================
// CLEAR CART
// ========================================

test("Clear cart permits verified removal", () => {
  const env = createEnvironment([clearOperation()]);

  recordCart(env);

  assert.equal(validate(env).allowed, true);
});

test("Clear cart blocks invented item IDs", () => {
  const env = createEnvironment([clearOperation()]);

  recordCart(env);

  assert.equal(
    validate(env, "remove_from_cart", { cartItemId: 999 }).allowed,
    false,
  );
});

test("Clear cart requires fresh snapshot after removal", () => {
  const env = createEnvironment([clearOperation()]);

  recordCart(env);

  const request: MutationRequest = {
    toolName: "remove_from_cart",
    cartItemId: 12,
  };

  env.store.beginMutation(0, request);

  env.store.recordMutationSuccess(0, request, {
    success: true,
    deletedItem: bread,
  });

  env.manager.recordExecution(0, "remove_from_cart", "success");

  assert.equal(
    validate(env, "remove_from_cart", { cartItemId: 13 }).allowed,
    false,
  );

  recordCart(env, [milk]);

  assert.equal(
    validate(env, "remove_from_cart", { cartItemId: 13 }).allowed,
    true,
  );
});

// ========================================
// SAFETY AND OPERATION STATE
// ========================================

test("Cart inquiry cannot authorize removal", () => {
  const env = createEnvironment([
    createOperation({
      intent: "cart_inquiry",
      request: "Do we have Wonder Bread in our cart?",
    }),
  ]);

  recordCart(env);

  assert.equal(validate(env).allowed, false);
});

test("Clarification blocks mutation", () => {
  const env = createEnvironment([createOperation()], {
    requiresClarification: true,
    clarificationQuestion: "Which bread?",
  });

  recordCart(env);

  assert.equal(validate(env).allowed, false);
});

test("Fallback classification blocks mutation", () => {
  const env = createEnvironment([createOperation()], { source: "fallback" });

  recordCart(env);

  assert.equal(validate(env).allowed, false);
});

test("Completed removal cannot execute again", () => {
  const env = createEnvironment();
  recordCart(env);

  env.manager.recordExecution(0, "remove_from_cart", "success");

  assert.equal(validate(env).allowed, false);
});

test("Unknown mutation blocks subsequent removal", () => {
  const env = createEnvironment();

  recordCart(env);

  const request: MutationRequest = {
    toolName: "remove_from_cart",
    cartItemId: 12,
  };

  env.store.beginMutation(0, request);

  env.store.recordMutationFailure(0, request, "MCP timeout");

  recordCart(env);

  assert.equal(validate(env).allowed, false);
});

test("Duplicate matching operations are blocked", () => {
  const env = createEnvironment([createOperation(), createOperation()]);

  recordCart(env, [bread], 0);
  recordCart(env, [bread], 1);

  assert.equal(validate(env).allowed, false);
});

test("Correct operation is selected in mixed request", () => {
  const env = createEnvironment([
    createOperation(),

    createOperation({
      request: "Remove Whole Milk",
      itemHint: "Whole Milk",
    }),
  ]);

  recordCart(env, [bread, milk], 0);
  recordCart(env, [bread, milk], 1);

  const result = validate(env, "remove_from_cart", { cartItemId: 13 });

  assert.equal(result.allowed, true);

  if (result.allowed) {
    assert.equal(result.operationIndex, 1);
  }
});

// ========================================
// INVALID ARGUMENTS
// ========================================

const invalidArguments: unknown[] = [
  null,
  {},
  { cartItemId: 0 },
  { cartItemId: -1 },
  { cartItemId: 1.5 },
  { cartItemId: "12" },
  { cartItemId: 12, userId: 999 },
];

for (let i = 0; i < invalidArguments.length; i++) {
  test(`Invalid removal arguments ${i + 1} are rejected`, () => {
    const env = createEnvironment();

    recordCart(env);

    assert.equal(
      validate(env, "remove_from_cart", invalidArguments[i]).allowed,
      false,
    );
  });
}

test("Unknown mutation tool is blocked", () => {
  const env = createEnvironment();
  recordCart(env);

  assert.equal(
    validate(env, "unknown_tool", { cartItemId: 12 }).allowed,
    false,
  );
});

console.log("\n========================================");

console.log(`${passed}/${passed + failed} tests passed.`);

console.log("========================================");

if (failed > 0) {
  process.exitCode = 1;
}
