import assert from "node:assert/strict";

import { executeGuardedGrocery } from "./guardedGroceryExecutor";

import type {
  GuardedToolInvoker,
  GuardedToolName,
} from "./guardedGroceryExecutor";

import type { GroceryOperation } from "../intent/types";

import type { ConversationContext } from "@/src/lib/memory/types";

import type { PendingProductGroup } from "@/src/lib/graph/state";

const context = {
  userId: 4,
  groupId: 2,
};

const bread = {
  id: 101,
  name: "Wonder Bread",
  brand: "Wonder",
  pack_size: "20 oz",
  price_cents: 349,
};

const secondBread = {
  ...bread,
  id: 102,
  name: "Whole Wheat Bread",
};

const milk = {
  id: 103,
  name: "Whole Milk",
  brand: "Example",
  pack_size: "1 gallon",
  price_cents: 499,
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

function createConversationContext() {
  return {
    threadId: "test-group",

    currentMessageId: 100,

    currentUser: {
      id: 4,
      name: "Test User",
      firstName: "Test",
    },

    group: {
      id: 2,
      name: "Test Household",
      householdId: 1,
      householdName: "Test Household",
      type: "household",
      isDefault: true,
      members: [],
    },

    conversationHistory: [],

    userMemories: [
      {
        category: "product_preference",
        key: "bread.brand",
        value: "Wonder Bread",
        source: "explicit",
        confidence: 1,
      },
    ],

    memoryProcessingFailed: false,
  } as ConversationContext;
}

type ToolCall = {
  name: GuardedToolName;
  args: Record<string, unknown>;
};

function createMock(
  options: {
    products?: (typeof bread)[];
    failMutation?: boolean;
    invalidMutation?: boolean;
  } = {},
) {
  const calls: ToolCall[] = [];

  const items = [
    {
      id: 12,
      cart_id: 5,
      product_id: 101,
      name: bread.name,
      brand: bread.brand,
      pack_size: bread.pack_size,
      price_cents: bread.price_cents,
      quantity: 3,
      added_by: 4,
    },
  ];

  const invokeTool: GuardedToolInvoker = async (name, args) => {
    calls.push({
      name,
      args: structuredClone(args),
    });

    switch (name) {
      case "search_products":
        return {
          originalItemHint: args.itemHint,

          resolvedItemHint: args.itemHint,

          quantity: args.quantity,

          preferenceApplied: false,

          preferenceSource: "default",

          products: options.products ?? [bread],
        };

      case "add_to_cart":
        if (options.failMutation) {
          throw new Error("Simulated MCP timeout");
        }

        return {
          id: 15,

          cart_id: 5,

          product_id: options.invalidMutation ? 999 : args.productId,

          quantity: args.quantity,

          added_by: 4,
        };

      case "display_cart":
        return {
          success: true,

          cartId: 5,

          groupId: 2,

          items: structuredClone(items),

          itemCount: items.reduce((sum, item) => sum + item.quantity, 0),

          subtotalCents: items.reduce(
            (sum, item) => sum + item.quantity * item.price_cents,
            0,
          ),
        };

      case "remove_from_cart": {
        const index = items.findIndex((item) => item.id === args.cartItemId);

        if (index === -1) {
          throw new Error("Cart item not found");
        }

        const [deletedItem] = items.splice(index, 1);

        return {
          success: true,
          deletedItem,
        };
      }

      case "update_cart_quantity":
      case "adjust_cart_quantity": {
        const item = items.find((entry) => entry.id === args.cartItemId);

        if (!item) {
          throw new Error("Cart item not found");
        }

        item.quantity =
          name === "update_cart_quantity"
            ? Number(args.quantity)
            : item.quantity + Number(args.quantityChange);

        return {
          success: true,

          cartItem: structuredClone(item),
        };
      }
    }
  };

  return {
    calls,
    invokeTool,
    items,
  };
}

async function run(
  mock: ReturnType<typeof createMock>,

  request = "Add two breads",

  operations = [createOperation()],

  pendingOptions: PendingProductGroup[] = [],
) {
  return executeGuardedGrocery({
    context,

    conversationContext: createConversationContext(),

    originalRequest: request,

    classification: {
      operations,
      requiresClarification: false,
      clarificationQuestion: null,
      source: "llm",
    },

    pendingOptions,

    invokeTool: mock.invokeTool,
  });
}

let passed = 0;
let failed = 0;

async function test(name: string, callback: () => Promise<void>) {
  try {
    await callback();

    passed++;

    console.log(`PASS | ${name}`);
  } catch (error) {
    failed++;

    console.error(`FAIL | ${name}`);

    console.error(error);
  }
}

async function main() {
  await test("Single product addition completes", async () => {
    const mock = createMock();

    const result = await run(mock);

    assert.match(result.response, /Added/);

    assert.equal(result.completion.allOperationsCompleted, true);

    assert.deepEqual(
      mock.calls.map((call) => call.name),
      ["search_products", "add_to_cart"],
    );
  });

  await test("Correct quantity reaches MCP", async () => {
    const mock = createMock();

    await run(mock);

    assert.equal(mock.calls[1].args.quantity, 2);
  });

  await test("Generic request permits personalization", async () => {
    const mock = createMock();

    await run(mock);

    assert.equal(mock.calls[0].args.allowPersonalization, true);
  });

  await test("Explicit product disables personalization", async () => {
    const mock = createMock();

    await run(mock, "Add Wonder Bread", [
      createOperation({
        request: "Add Wonder Bread",
        itemHint: "Wonder Bread",
        quantity: 1,
      }),
    ]);

    assert.equal(mock.calls[0].args.allowPersonalization, false);
  });

  await test("Multiple products require selection", async () => {
    const mock = createMock({
      products: [bread, secondBread],
    });

    const result = await run(mock);

    assert.equal(mock.calls.length, 1);

    assert.equal(result.pendingOptions.length, 1);

    assert.equal(result.pendingOptions[0].purpose, "purchase");

    assert.equal(result.completion.allOperationsCompleted, false);
  });

  await test("Pending options record user ownership", async () => {
    const mock = createMock({
      products: [bread, secondBread],
    });

    const result = await run(mock);

    assert.equal(result.pendingOptions[0].requestedByUserId, 4);

    assert.equal(result.pendingOptions[0].groupId, 2);
  });

  await test("Owned purchase selection completes", async () => {
    const searchMock = createMock({
      products: [bread, secondBread],
    });

    const initial = await run(searchMock);

    const selectionMock = createMock();

    const result = await run(
      selectionMock,
      "The second one",
      [
        createOperation({
          intent: "select_product",
          request: "The second one",
          itemHint: null,
          quantity: null,
          allowPersonalization: false,
        }),
      ],
      initial.pendingOptions,
    );

    assert.equal(selectionMock.calls[0].name, "add_to_cart");

    assert.equal(selectionMock.calls[0].args.productId, 102);

    assert.equal(result.pendingOptions.length, 0);

    assert.match(result.response, /Added/);
  });

  await test("Another user's selection is blocked", async () => {
    const mock = createMock();

    await run(
      mock,
      "The first one",
      [
        createOperation({
          intent: "select_product",
          itemHint: null,
          quantity: null,
        }),
      ],
      [
        {
          itemIndex: 0,
          itemHint: "bread",
          quantity: 2,
          products: [bread],
          requestedByUserId: 999,
          groupId: 2,
          sourceMessageId: 90,
          purpose: "purchase",
          expiresAt: new Date(Date.now() + 60000).toISOString(),
        },
      ],
    );

    assert.equal(mock.calls.length, 0);
  });

  await test("Legacy pending options cannot authorize purchase", async () => {
    const mock = createMock();

    await run(
      mock,
      "The first one",
      [
        createOperation({
          intent: "select_product",
          itemHint: null,
          quantity: null,
        }),
      ],
      [
        {
          itemIndex: 0,
          itemHint: "bread",
          quantity: 2,
          products: [bread],
        },
      ],
    );

    assert.equal(mock.calls.length, 0);
  });

  await test("Expired purchase selection is blocked", async () => {
    const mock = createMock();

    await run(
      mock,
      "The first one",
      [
        createOperation({
          intent: "select_product",
          itemHint: null,
          quantity: null,
        }),
      ],
      [
        {
          itemIndex: 0,
          itemHint: "bread",
          quantity: 2,
          products: [bread],
          requestedByUserId: 4,
          groupId: 2,
          sourceMessageId: 90,
          purpose: "purchase",
          expiresAt: new Date(Date.now() - 60000).toISOString(),
        },
      ],
    );

    assert.equal(mock.calls.length, 0);
  });

  await test("Empty search does not claim addition", async () => {
    const mock = createMock({
      products: [],
    });

    const result = await run(mock);

    assert.equal(mock.calls.length, 1);

    assert.doesNotMatch(result.response, /^Added/);
  });

  await test("Catalog inquiry never mutates cart", async () => {
    const mock = createMock();

    await run(mock, "Do you have bread?", [
      createOperation({
        intent: "product_inquiry",
        quantity: null,
      }),
    ]);

    assert.deepEqual(
      mock.calls.map((call) => call.name),
      ["search_products"],
    );
  });

  await test("Mutation timeout does not claim success", async () => {
    const mock = createMock({
      failMutation: true,
    });

    const result = await run(mock);

    assert.match(result.response, /couldn't verify/);

    assert.equal(result.completion.allOperationsCompleted, false);
  });

  await test("Invalid mutation response does not claim success", async () => {
    const mock = createMock({
      invalidMutation: true,
    });

    const result = await run(mock);

    assert.doesNotMatch(result.response, /^Added/);
  });

  await test("Unknown mutation stops subsequent mutations", async () => {
    const mock = createMock({
      failMutation: true,
    });

    await run(mock, "Add bread and milk", [
      createOperation(),
      createOperation({
        request: "Add milk",
        itemHint: "milk",
        quantity: 1,
      }),
    ]);

    assert.equal(
      mock.calls.filter((call) => call.name === "add_to_cart").length,
      1,
    );
  });

  await test("View cart is read only", async () => {
    const mock = createMock();

    const result = await run(mock, "Show my cart", [
      createOperation({
        intent: "view_cart",
        itemHint: null,
        quantity: null,
      }),
    ]);

    assert.match(result.response, /Current group cart/);

    assert.equal(mock.calls.length, 1);
  });

  await test("Verified removal completes", async () => {
    const mock = createMock();

    const result = await run(mock, "Remove Wonder Bread", [
      createOperation({
        intent: "remove_item",
        request: "Remove Wonder Bread",
        itemHint: "Wonder Bread",
        quantity: null,
      }),
    ]);

    assert.match(result.response, /Removed/);

    assert.equal(mock.items.length, 0);
  });

  await test("Absolute quantity update completes", async () => {
    const mock = createMock();

    await run(mock, "Set Wonder Bread to 4", [
      createOperation({
        intent: "change_quantity",
        request: "Set Wonder Bread to 4",
        itemHint: "Wonder Bread",
        quantity: null,
      }),
    ]);

    assert.equal(mock.items[0].quantity, 4);
  });

  await test("Relative quantity update completes", async () => {
    const mock = createMock();

    await run(mock, "Increase Wonder Bread by 2", [
      createOperation({
        intent: "change_quantity",
        request: "Increase Wonder Bread by 2",
        itemHint: "Wonder Bread",
        quantity: null,
      }),
    ]);

    assert.equal(mock.items[0].quantity, 5);
  });

  await test("Clear cart verifies empty result", async () => {
    const mock = createMock();

    const result = await run(mock, "Clear the cart", [
      createOperation({
        intent: "clear_cart",
        request: "Clear the cart",
        itemHint: null,
        quantity: null,
      }),
    ]);

    assert.equal(mock.items.length, 0);

    assert.match(result.response, /cart has been cleared/);

    assert.equal(result.completion.allOperationsCompleted, true);
  });

  await test("Negated clear request cannot clear cart", async () => {
    const mock = createMock();

    await run(mock, "Do not clear the cart", [
      createOperation({
        intent: "clear_cart",
        request: "Clear the cart",
        itemHint: null,
        quantity: null,
      }),
    ]);

    assert.equal(mock.calls.length, 0);
  });

  console.log("\n========================================");

  console.log(`${passed}/${passed + failed} tests passed.`);

  console.log("========================================");

  if (failed > 0) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
