import assert from "node:assert/strict";

import { ExecutionEvidenceStore } from "./executionEvidenceStore";

import type { MutationRequest } from "./executionEvidenceStore";

// ========================================
// TEST FIXTURES
// ========================================

function createStore() {
  return new ExecutionEvidenceStore({
    userId: 4,

    groupId: 2,
  });
}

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

function createSearchResult(overrides: Record<string, unknown> = {}) {
  return {
    originalItemHint: "bread",

    resolvedItemHint: "bread",

    quantity: 2,

    preferenceApplied: false,

    preferenceSource: "default",

    products: [bread],

    ...overrides,
  };
}

const expectedSearch = {
  itemHint: "bread",

  quantity: 2,

  allowPersonalization: false,
};

function createCartItem(overrides: Record<string, unknown> = {}) {
  return {
    id: 12,

    cart_id: 5,

    product_id: 101,

    quantity: 2,

    added_by: 4,

    ...overrides,
  };
}

function createCartSnapshot(overrides: Record<string, unknown> = {}) {
  return {
    success: true,

    cartId: 5,

    groupId: 2,

    items: [
      {
        ...createCartItem(),

        name: "Wonder Bread",

        brand: "Wonder",

        pack_size: "20 oz",

        price_cents: 349,
      },
    ],

    itemCount: 2,

    subtotalCents: 698,

    ...overrides,
  };
}

const addRequest: MutationRequest = {
  toolName: "add_to_cart",

  productId: 101,

  quantity: 2,
};

const removeRequest: MutationRequest = {
  toolName: "remove_from_cart",

  cartItemId: 12,
};

const updateRequest: MutationRequest = {
  toolName: "update_cart_quantity",

  cartItemId: 12,

  quantity: 4,
};

const adjustRequest: MutationRequest = {
  toolName: "adjust_cart_quantity",

  cartItemId: 12,

  quantityChange: 2,
};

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
// SEARCH EVIDENCE
// ========================================

test("Records valid search evidence", () => {
  const store = createStore();

  store.recordSearchResult(
    0,

    createSearchResult(),

    expectedSearch,
  );

  assert.equal(store.getSearchEvidence(0)?.quantity, 2);

  assert.equal(store.getSearchProduct(0, 101)?.name, "Wonder Bread");
});

test("Search evidence is isolated by operation", () => {
  const store = createStore();

  store.recordSearchResult(
    0,

    createSearchResult(),

    expectedSearch,
  );

  assert.equal(store.getSearchEvidence(1), null);
});

test("Unknown product ID is not found", () => {
  const store = createStore();

  store.recordSearchResult(
    0,

    createSearchResult(),

    expectedSearch,
  );

  assert.equal(store.getSearchProduct(0, 999), null);
});

test("Multiple products are preserved", () => {
  const store = createStore();

  store.recordSearchResult(
    0,

    createSearchResult({
      products: [bread, milk],
    }),

    expectedSearch,
  );

  assert.equal(store.getSearchEvidence(0)?.products.length, 2);
});

test("Empty search results remain valid", () => {
  const store = createStore();

  store.recordSearchResult(
    0,

    createSearchResult({
      products: [],
    }),

    expectedSearch,
  );

  assert.deepEqual(store.getSearchEvidence(0)?.products, []);
});

test("Invalid search response is rejected", () => {
  const store = createStore();

  assert.throws(() => {
    store.recordSearchResult(
      0,

      null,

      expectedSearch,
    );
  });
});

test("Incorrect search quantity is rejected", () => {
  const store = createStore();

  assert.throws(() => {
    store.recordSearchResult(
      0,

      createSearchResult({
        quantity: 5,
      }),

      expectedSearch,
    );
  });
});

test("Incorrect search hint is rejected", () => {
  const store = createStore();

  assert.throws(() => {
    store.recordSearchResult(
      0,

      createSearchResult({
        originalItemHint: "milk",
      }),

      expectedSearch,
    );
  });
});

test("Unauthorized personalization is rejected", () => {
  const store = createStore();

  assert.throws(() => {
    store.recordSearchResult(
      0,

      createSearchResult({
        resolvedItemHint: "Wonder Bread",

        preferenceApplied: true,
      }),

      expectedSearch,
    );
  });
});

test("Authorized personalization is accepted", () => {
  const store = createStore();

  store.recordSearchResult(
    0,

    createSearchResult({
      resolvedItemHint: "Wonder Bread",

      preferenceApplied: true,

      preferenceSource: "personal_explicit",
    }),

    {
      ...expectedSearch,

      allowPersonalization: true,
    },
  );

  assert.equal(store.getSearchEvidence(0)?.preferenceApplied, true);
});

test("Search evidence cannot be externally modified", () => {
  const store = createStore();

  const result = store.recordSearchResult(
    0,

    createSearchResult(),

    expectedSearch,
  );

  result.products[0].id = 999;

  assert.equal(store.getSearchProduct(0, 101)?.id, 101);
});

test("Invalid replacement clears stale search evidence", () => {
  const store = createStore();

  store.recordSearchResult(
    0,

    createSearchResult(),

    expectedSearch,
  );

  assert.throws(() => {
    store.recordSearchResult(
      0,

      null,

      expectedSearch,
    );
  });

  assert.equal(store.getSearchEvidence(0), null);
});

// ========================================
// CART SNAPSHOT EVIDENCE
// ========================================

test("Records valid cart snapshot", () => {
  const store = createStore();

  store.recordCartSnapshot(createCartSnapshot());

  assert.equal(store.getCartSnapshot()?.cartId, 5);

  assert.equal(store.getCartItem(12)?.quantity, 2);
});

test("Rejects another group's cart", () => {
  const store = createStore();

  assert.throws(() => {
    store.recordCartSnapshot(
      createCartSnapshot({
        groupId: 999,
      }),
    );
  });
});

test("Rejects unsuccessful cart response", () => {
  const store = createStore();

  assert.throws(() => {
    store.recordCartSnapshot(
      createCartSnapshot({
        success: false,
      }),
    );
  });
});

test("Rejects inconsistent cart totals", () => {
  const store = createStore();

  assert.throws(() => {
    store.recordCartSnapshot(
      createCartSnapshot({
        subtotalCents: 999,
      }),
    );
  });
});

test("Rejects incorrect cart item count", () => {
  const store = createStore();

  assert.throws(() => {
    store.recordCartSnapshot(
      createCartSnapshot({
        itemCount: 1,
      }),
    );
  });
});

test("Rejects duplicate cart item IDs", () => {
  const store = createStore();

  const snapshot = createCartSnapshot();

  assert.throws(() => {
    store.recordCartSnapshot({
      ...snapshot,

      items: [snapshot.items[0], snapshot.items[0]],

      itemCount: 4,

      subtotalCents: 1396,
    });
  });
});

test("Rejects items belonging to another cart", () => {
  const store = createStore();

  const snapshot = createCartSnapshot();

  assert.throws(() => {
    store.recordCartSnapshot({
      ...snapshot,

      items: [
        {
          ...snapshot.items[0],

          cart_id: 999,
        },
      ],
    });
  });
});

test("Empty cart without active cart ID is valid", () => {
  const store = createStore();

  store.recordCartSnapshot(
    createCartSnapshot({
      cartId: null,

      items: [],

      itemCount: 0,

      subtotalCents: 0,
    }),
  );

  assert.equal(store.isCartVerifiedEmpty(), true);
});

test("Missing snapshot is not a verified empty cart", () => {
  const store = createStore();

  assert.equal(store.isCartVerifiedEmpty(), false);
});

test("Invalid replacement clears stale cart snapshot", () => {
  const store = createStore();

  store.recordCartSnapshot(createCartSnapshot());

  assert.throws(() => {
    store.recordCartSnapshot(null);
  });

  assert.equal(store.getCartSnapshot(), null);
});

test("Cart snapshot cannot be externally modified", () => {
  const store = createStore();

  const snapshot = store.recordCartSnapshot(createCartSnapshot());

  snapshot.items[0].quantity = 999;

  assert.equal(store.getCartItem(12)?.quantity, 2);
});

// ========================================
// MUTATION LIFECYCLE
// ========================================

test("New mutation has not_started status", () => {
  const store = createStore();

  assert.equal(
    store.getMutationStatus(0, addRequest),

    "not_started",
  );
});

test("Mutation begins before execution", () => {
  const store = createStore();

  store.beginMutation(0, addRequest);

  assert.equal(
    store.getMutationStatus(0, addRequest),

    "in_progress",
  );
});

test("Duplicate in-progress mutation is blocked", () => {
  const store = createStore();

  store.beginMutation(0, addRequest);

  assert.throws(() => {
    store.beginMutation(0, addRequest);
  });
});

test("Starting mutation invalidates cart snapshot", () => {
  const store = createStore();

  store.recordCartSnapshot(createCartSnapshot());

  store.beginMutation(0, addRequest);

  assert.equal(store.getCartSnapshot(), null);
});

test("Direct addition response is supported", () => {
  const store = createStore();

  store.beginMutation(0, addRequest);

  store.recordMutationSuccess(
    0,

    addRequest,

    createCartItem(),
  );

  assert.equal(
    store.getMutationStatus(0, addRequest),

    "succeeded",
  );
});

test("Wrapped addition response is supported", () => {
  const store = createStore();

  store.beginMutation(0, addRequest);

  store.recordMutationSuccess(
    0,

    addRequest,

    {
      success: true,

      cartItem: createCartItem(),
    },
  );

  assert.equal(
    store.getMutationStatus(0, addRequest),

    "succeeded",
  );
});

test("Accumulated cart quantity is accepted", () => {
  const store = createStore();

  store.beginMutation(0, addRequest);

  store.recordMutationSuccess(
    0,

    addRequest,

    createCartItem({
      quantity: 5,
    }),
  );

  assert.equal(
    store.getMutationStatus(0, addRequest),

    "succeeded",
  );
});

test("Addition returning another product is rejected", () => {
  const store = createStore();

  store.beginMutation(0, addRequest);

  assert.throws(() => {
    store.recordMutationSuccess(
      0,

      addRequest,

      createCartItem({
        product_id: 999,
      }),
    );
  });

  assert.equal(
    store.getMutationStatus(0, addRequest),

    "unknown",
  );
});

test("Addition returning another owner is rejected", () => {
  const store = createStore();

  store.beginMutation(0, addRequest);

  assert.throws(() => {
    store.recordMutationSuccess(
      0,

      addRequest,

      createCartItem({
        added_by: 999,
      }),
    );
  });
});

test("Completed mutation cannot be repeated", () => {
  const store = createStore();

  store.beginMutation(0, addRequest);

  store.recordMutationSuccess(
    0,

    addRequest,

    createCartItem(),
  );

  assert.equal(
    store.canStartMutation(0, addRequest),

    false,
  );
});

test("Unknown mutation outcome blocks further mutations", () => {
  const store = createStore();

  store.beginMutation(0, addRequest);

  store.recordMutationFailure(
    0,

    addRequest,

    "MCP timeout",
  );

  assert.equal(
    store.getMutationStatus(0, addRequest),

    "unknown",
  );

  assert.equal(
    store.canStartMutation(1, removeRequest),

    false,
  );
});

test("Definitive failure is recorded separately", () => {
  const store = createStore();

  store.beginMutation(0, addRequest);

  store.recordMutationFailure(
    0,

    addRequest,

    "Request was not executed",

    true,
  );

  assert.equal(
    store.getMutationStatus(0, addRequest),

    "failed",
  );

  assert.equal(
    store.canStartMutation(0, addRequest),

    false,
  );
});

test("Invalid mutation response becomes unknown", () => {
  const store = createStore();

  store.beginMutation(0, addRequest);

  assert.throws(() => {
    store.recordMutationSuccess(
      0,

      addRequest,

      null,
    );
  });

  assert.equal(
    store.getMutationStatus(0, addRequest),

    "unknown",
  );
});

test("Exact quantity update is verified", () => {
  const store = createStore();

  store.beginMutation(0, updateRequest);

  store.recordMutationSuccess(
    0,

    updateRequest,

    {
      success: true,

      cartItem: createCartItem({
        quantity: 4,
      }),
    },
  );

  assert.equal(
    store.getMutationStatus(0, updateRequest),

    "succeeded",
  );
});

test("Incorrect updated quantity is rejected", () => {
  const store = createStore();

  store.beginMutation(0, updateRequest);

  assert.throws(() => {
    store.recordMutationSuccess(
      0,

      updateRequest,

      {
        success: true,

        cartItem: createCartItem({
          quantity: 9,
        }),
      },
    );
  });
});

test("Quantity adjustment response is supported", () => {
  const store = createStore();

  store.beginMutation(0, adjustRequest);

  store.recordMutationSuccess(
    0,

    adjustRequest,

    {
      success: true,

      cartItem: createCartItem({
        quantity: 4,
      }),
    },
  );

  assert.equal(
    store.getMutationStatus(0, adjustRequest),

    "succeeded",
  );
});

test("Removal response is supported", () => {
  const store = createStore();

  store.beginMutation(0, removeRequest);

  store.recordMutationSuccess(
    0,

    removeRequest,

    {
      success: true,

      deletedItem: createCartItem(),
    },
  );

  assert.equal(
    store.getMutationStatus(0, removeRequest),

    "succeeded",
  );
});

test("Removal returning another item is rejected", () => {
  const store = createStore();

  store.beginMutation(0, removeRequest);

  assert.throws(() => {
    store.recordMutationSuccess(
      0,

      removeRequest,

      {
        success: true,

        deletedItem: createCartItem({
          id: 999,
        }),
      },
    );
  });
});

test("Different removal targets can be tracked separately", () => {
  const store = createStore();

  store.beginMutation(0, removeRequest);

  store.recordMutationSuccess(
    0,

    removeRequest,

    {
      success: true,

      deletedItem: createCartItem(),
    },
  );

  const secondRemoval: MutationRequest = {
    toolName: "remove_from_cart",

    cartItemId: 13,
  };

  assert.equal(
    store.canStartMutation(0, secondRemoval),

    true,
  );
});

test("Mutation cannot succeed without being started", () => {
  const store = createStore();

  assert.throws(() => {
    store.recordMutationSuccess(
      0,

      addRequest,

      createCartItem(),
    );
  });
});

test("Mutation history cannot be externally modified", () => {
  const store = createStore();

  store.beginMutation(0, addRequest);

  const history = store.getMutationHistory();

  history[0].status = "succeeded";

  assert.equal(
    store.getMutationStatus(0, addRequest),

    "in_progress",
  );
});

console.log("\n========================================");

console.log(`${passed}/${passed + failed} tests passed.`);

console.log("========================================");

if (failed > 0) {
  process.exitCode = 1;
}
