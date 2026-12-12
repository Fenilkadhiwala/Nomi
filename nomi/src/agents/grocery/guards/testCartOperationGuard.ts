import assert from "node:assert/strict";

import { OperationExecutionManager } from "./operationExecutionManager";

import { ExecutionEvidenceStore } from "./executionEvidenceStore";

import { validateAddOperation } from "./cartOperationGuard";

import type {
  GroceryOperation,
  GroceryIntentClassification,
} from "../intent/types";

import type { MutationRequest } from "./executionEvidenceStore";

// ========================================
// TEST FIXTURES
// ========================================

const bread = {
  id: 101,

  name: "Wonder Bread",

  brand: "Wonder",

  pack_size: "20 oz",

  price_cents: 349,
};

const milk = {
  id: 102,

  name: "Whole Milk",

  brand: "Example Brand",

  pack_size: "1 gallon",

  price_cents: 499,
};

const secondBread = {
  ...bread,

  id: 103,

  name: "Whole Wheat Bread",
};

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

function createEnvironment(
  operations: GroceryOperation[] = [createOperation()],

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

  return {
    manager,

    store,
  };
}

type Environment = ReturnType<typeof createEnvironment>;

function recordSearch(
  env: Environment,

  operationIndex = 0,

  products = [bread],

  itemHint = "bread",

  quantity = 2,
) {
  env.store.recordSearchResult(
    operationIndex,

    {
      originalItemHint: itemHint,

      resolvedItemHint: itemHint,

      quantity,

      preferenceApplied: false,

      preferenceSource: "default",

      products,
    },

    {
      itemHint,

      quantity,

      allowPersonalization: false,
    },
  );

  env.manager.recordExecution(
    operationIndex,

    "search_products",

    "success",
  );
}

function createArgs(overrides: Record<string, unknown> = {}) {
  return {
    productId: 101,

    quantity: 2,

    ...overrides,
  };
}

const addRequest: MutationRequest = {
  toolName: "add_to_cart",

  productId: 101,

  quantity: 2,
};

function validate(
  env: Environment,

  args: unknown = createArgs(),
) {
  return validateAddOperation(
    env.manager,

    env.store,

    args,
  );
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
// VALID ADDITION
// ========================================

test("Verified single-product addition is allowed", () => {
  const env = createEnvironment();

  recordSearch(env);

  const result = validate(env);

  assert.equal(result.allowed, true);

  if (result.allowed) {
    assert.equal(result.operationIndex, 0);

    assert.deepEqual(result.request, addRequest);
  }
});

test("Authorization does not dispatch mutation", () => {
  const env = createEnvironment();

  recordSearch(env);

  assert.equal(validate(env).allowed, true);

  assert.equal(
    env.store.getMutationStatus(0, addRequest),

    "not_started",
  );
});

// ========================================
// SEARCH EVIDENCE
// ========================================

test("Addition without search is blocked", () => {
  const env = createEnvironment();

  assert.equal(validate(env).allowed, false);
});

test("Successful search status without evidence is blocked", () => {
  const env = createEnvironment();

  env.manager.recordExecution(0, "search_products", "success");

  assert.equal(validate(env).allowed, false);
});

test("Search evidence without successful execution is blocked", () => {
  const env = createEnvironment();

  env.store.recordSearchResult(
    0,

    {
      originalItemHint: "bread",

      resolvedItemHint: "bread",

      quantity: 2,

      preferenceApplied: false,

      preferenceSource: "default",

      products: [bread],
    },

    {
      itemHint: "bread",

      quantity: 2,

      allowPersonalization: false,
    },
  );

  assert.equal(validate(env).allowed, false);
});

test("Invented product ID is blocked", () => {
  const env = createEnvironment();

  recordSearch(env);

  assert.equal(
    validate(env, createArgs({ productId: 999 })).allowed,

    false,
  );
});

test("Empty search results cannot authorize addition", () => {
  const env = createEnvironment();

  recordSearch(env, 0, []);

  assert.equal(validate(env).allowed, false);
});

test("Multiple product options require selection", () => {
  const env = createEnvironment();

  recordSearch(env, 0, [bread, secondBread]);

  assert.equal(validate(env).allowed, false);
});

test("Incorrect search hint is blocked", () => {
  const env = createEnvironment();

  recordSearch(env, 0, [bread], "milk");

  assert.equal(validate(env).allowed, false);
});

test("Incorrect search quantity is blocked", () => {
  const env = createEnvironment();

  recordSearch(env, 0, [bread], "bread", 5);

  assert.equal(validate(env).allowed, false);
});

// ========================================
// QUANTITY VALIDATION
// ========================================

test("Excess addition quantity is blocked", () => {
  const env = createEnvironment();

  recordSearch(env);

  assert.equal(
    validate(env, createArgs({ quantity: 5 })).allowed,

    false,
  );
});

test("Insufficient addition quantity is blocked", () => {
  const env = createEnvironment();

  recordSearch(env);

  assert.equal(
    validate(env, createArgs({ quantity: 1 })).allowed,

    false,
  );
});

test("Invalid classified quantity is blocked", () => {
  const env = createEnvironment([createOperation({ quantity: null })]);

  recordSearch(env);

  assert.equal(validate(env).allowed, false);
});

// ========================================
// MULTIPLE OPERATIONS
// ========================================

test("Addition matches the correct operation", () => {
  const env = createEnvironment([
    createOperation(),

    createOperation({
      request: "Add three milks",

      itemHint: "milk",

      quantity: 3,
    }),
  ]);

  recordSearch(env);

  recordSearch(env, 1, [milk], "milk", 3);

  const result = validate(
    env,

    {
      productId: 102,

      quantity: 3,
    },
  );

  assert.equal(result.allowed, true);

  if (result.allowed) {
    assert.equal(result.operationIndex, 1);
  }
});

test("Ambiguous operation association is blocked", () => {
  const env = createEnvironment([createOperation(), createOperation()]);

  recordSearch(env, 0);

  recordSearch(env, 1);

  assert.equal(validate(env).allowed, false);
});

test("Catalog inquiry evidence cannot authorize addition", () => {
  const env = createEnvironment([
    createOperation({
      intent: "product_inquiry",

      request: "Do you have bread?",

      quantity: null,

      allowPersonalization: false,
    }),
  ]);

  recordSearch(env, 0, [bread], "bread", 1);

  assert.equal(validate(env).allowed, false);
});

test("Inquiry search cannot authorize a separate addition", () => {
  const env = createEnvironment([
    createOperation({
      intent: "product_inquiry",

      request: "Do you have bread?",

      quantity: null,

      allowPersonalization: false,
    }),

    createOperation(),
  ]);

  recordSearch(env, 0, [bread], "bread", 1);

  assert.equal(validate(env).allowed, false);
});

// ========================================
// OPERATION STATE
// ========================================

test("Pending selection blocks addition", () => {
  const env = createEnvironment();

  recordSearch(env);

  env.manager.setPendingSelection(0, true);

  assert.equal(validate(env).allowed, false);
});

test("Completed operation blocks another addition", () => {
  const env = createEnvironment();

  recordSearch(env);

  env.manager.recordExecution(0, "add_to_cart", "success");

  assert.equal(validate(env).allowed, false);
});

test("Clarification blocks addition", () => {
  const env = createEnvironment(
    [createOperation()],

    {
      requiresClarification: true,

      clarificationQuestion: "Which bread?",
    },
  );

  recordSearch(env);

  assert.equal(validate(env).allowed, false);
});

test("Fallback classification blocks addition", () => {
  const env = createEnvironment(
    [createOperation()],

    {
      source: "fallback",
    },
  );

  recordSearch(env);

  assert.equal(validate(env).allowed, false);
});

test("Legacy product selection cannot authorize addition", () => {
  const env = createEnvironment([
    createOperation({
      intent: "select_product",

      request: "The first one",

      quantity: null,
    }),
  ]);

  assert.equal(validate(env).allowed, false);
});

// ========================================
// DUPLICATE MUTATION PROTECTION
// ========================================

test("In-progress mutation blocks addition", () => {
  const env = createEnvironment();

  recordSearch(env);

  env.store.beginMutation(0, addRequest);

  assert.equal(validate(env).allowed, false);
});

test("Succeeded mutation blocks duplicate addition", () => {
  const env = createEnvironment();

  recordSearch(env);

  env.store.beginMutation(0, addRequest);

  env.store.recordMutationSuccess(
    0,

    addRequest,

    {
      id: 12,

      cart_id: 5,

      product_id: 101,

      quantity: 2,

      added_by: 4,
    },
  );

  assert.equal(validate(env).allowed, false);
});

test("Failed mutation cannot automatically retry", () => {
  const env = createEnvironment();

  recordSearch(env);

  env.store.beginMutation(0, addRequest);

  env.store.recordMutationFailure(
    0,

    addRequest,

    "Definitive failure",

    true,
  );

  assert.equal(validate(env).allowed, false);
});

test("Unknown mutation blocks all further additions", () => {
  const env = createEnvironment([
    createOperation(),

    createOperation({
      request: "Add three milks",

      itemHint: "milk",

      quantity: 3,
    }),
  ]);

  recordSearch(env);

  recordSearch(env, 1, [milk], "milk", 3);

  env.store.beginMutation(0, addRequest);

  env.store.recordMutationFailure(
    0,

    addRequest,

    "MCP timeout",
  );

  assert.equal(
    validate(
      env,

      {
        productId: 102,

        quantity: 3,
      },
    ).allowed,

    false,
  );
});

// ========================================
// MALFORMED ARGUMENTS
// ========================================

const invalidArguments: {
  name: string;

  args: unknown;
}[] = [
  {
    name: "Negative product ID",

    args: createArgs({ productId: -1 }),
  },

  {
    name: "Zero product ID",

    args: createArgs({ productId: 0 }),
  },

  {
    name: "Fractional product ID",

    args: createArgs({ productId: 1.5 }),
  },

  {
    name: "String product ID",

    args: createArgs({ productId: "101" }),
  },

  {
    name: "Negative quantity",

    args: createArgs({ quantity: -2 }),
  },

  {
    name: "Zero quantity",

    args: createArgs({ quantity: 0 }),
  },

  {
    name: "Fractional quantity",

    args: createArgs({ quantity: 1.5 }),
  },

  {
    name: "String quantity",

    args: createArgs({ quantity: "2" }),
  },

  {
    name: "Missing quantity",

    args: { productId: 101 },
  },

  {
    name: "Unexpected user and group IDs",

    args: createArgs({
      userId: 999,

      groupId: 999,
    }),
  },

  {
    name: "Null arguments",

    args: null,
  },
];

for (const invalid of invalidArguments) {
  test(`${invalid.name} is rejected`, () => {
    const env = createEnvironment();

    recordSearch(env);

    assert.equal(
      validate(env, invalid.args).allowed,

      false,
    );
  });
}

console.log("\n========================================");

console.log(`${passed}/${passed + failed} tests passed.`);

console.log("========================================");

if (failed > 0) {
  process.exitCode = 1;
}
