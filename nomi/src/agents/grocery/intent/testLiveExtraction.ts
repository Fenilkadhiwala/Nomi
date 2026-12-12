import { loadEnvConfig } from "@next/env";
import assert from "node:assert/strict";

import type { ConversationContext } from "@/src/lib/memory/types";
import type { GroceryOperation } from "./types";

// Load Next.js environment variables before
// importing the Bedrock model.
loadEnvConfig(process.cwd());

const conversationContext: ConversationContext = {
  threadId: "grocery-extraction-test",

  currentMessageId: 1,

  currentUser: {
    id: 1,
    name: "Test User",
    firstName: "Test",
  },

  group: {
    id: 1,
    name: "Test Household",
    householdId: 1,
    householdName: "Test Household",
    type: "household",
    isDefault: true,
    members: [],
  },

  conversationHistory: [],

  userMemories: [],
};

type ExpectedOperation = {
  intent: GroceryOperation["intent"];
  itemHint: string | null;
  quantity: number | null;
  allowPersonalization: boolean;
};

type TestCase = {
  message: string;
  expected: ExpectedOperation[];
};

const testCases: TestCase[] = [
  {
    message: "Add bread",
    expected: [
      {
        intent: "add_item",
        itemHint: "bread",
        quantity: 1,
        allowPersonalization: true,
      },
    ],
  },

  {
    message: "Add two breads",
    expected: [
      {
        intent: "add_item",
        itemHint: "bread",
        quantity: 2,
        allowPersonalization: true,
      },
    ],
  },

  {
    message: "Add two bags of rice",
    expected: [
      {
        intent: "add_item",
        itemHint: "rice",
        quantity: 2,
        allowPersonalization: true,
      },
    ],
  },

  {
    message: "Add milk and eggs",
    expected: [
      {
        intent: "add_item",
        itemHint: "milk",
        quantity: 1,
        allowPersonalization: true,
      },
      {
        intent: "add_item",
        itemHint: "eggs",
        quantity: 1,
        allowPersonalization: true,
      },
    ],
  },

  {
    message: "Add two breads, three milks and pasture-raised eggs",
    expected: [
      {
        intent: "add_item",
        itemHint: "bread",
        quantity: 2,
        allowPersonalization: true,
      },
      {
        intent: "add_item",
        itemHint: "milk",
        quantity: 3,
        allowPersonalization: true,
      },
      {
        intent: "add_item",
        itemHint: "pasture-raised eggs",
        quantity: 1,
        allowPersonalization: false,
      },
    ],
  },

  {
    message: "Add Wonder Bread",
    expected: [
      {
        intent: "add_item",
        itemHint: "Wonder Bread",
        quantity: 1,
        allowPersonalization: false,
      },
    ],
  },

  {
    message: "Add almond milk",
    expected: [
      {
        intent: "add_item",
        itemHint: "almond milk",
        quantity: 1,
        allowPersonalization: false,
      },
    ],
  },

  {
    message: "Add milk for my roommate",
    expected: [
      {
        intent: "add_item",
        itemHint: "milk",
        quantity: 1,
        allowPersonalization: false,
      },
    ],
  },

  {
    message: "Do you have bread and eggs?",
    expected: [
      {
        intent: "product_inquiry",
        itemHint: "bread",
        quantity: null,
        allowPersonalization: false,
      },
      {
        intent: "product_inquiry",
        itemHint: "eggs",
        quantity: null,
        allowPersonalization: false,
      },
    ],
  },

  {
    message: "Remove eggs and add two breads",
    expected: [
      {
        intent: "remove_item",
        itemHint: "eggs",
        quantity: null,
        allowPersonalization: false,
      },
      {
        intent: "add_item",
        itemHint: "bread",
        quantity: 2,
        allowPersonalization: true,
      },
    ],
  },

  {
    message: "Remember that I prefer Wonder Bread and add two breads",
    expected: [
      {
        intent: "add_item",
        itemHint: "bread",
        quantity: 2,
        allowPersonalization: true,
      },
    ],
  },

  {
    message: "Add mac and cheese",
    expected: [
      {
        intent: "add_item",
        itemHint: "mac and cheese",
        quantity: 1,
        allowPersonalization: true,
      },
    ],
  },
];

function normalizeHint(value: string | null | undefined): string | null {
  if (!value) {
    return null;
  }

  return value.toLowerCase().trim().replace(/-/g, " ").replace(/\s+/g, " ");
}

async function main() {
  // Dynamic import ensures environment variables
  // are loaded before Bedrock initialization.
  const { classifyGroceryIntent } = await import("./groceryIntentClassifier");

  let passed = 0;
  let failed = 0;

  for (const testCase of testCases) {
    const startTime = Date.now();

    try {
      const result = await classifyGroceryIntent(
        testCase.message,
        [],
        conversationContext,
      );

      console.log("\n========================================");
      console.log("REQUEST:", testCase.message);
      console.log("SOURCE:", result.source);

      console.log("RESULT:", JSON.stringify(result, null, 2));

      assert.equal(result.source, "llm");

      assert.equal(
        result.requiresClarification,
        false,
        "Unexpected clarification",
      );

      assert.equal(
        result.operations.length,
        testCase.expected.length,
        "Incorrect number of operations",
      );

      for (let i = 0; i < testCase.expected.length; i++) {
        const actual = result.operations[i];
        const expected = testCase.expected[i];

        assert.equal(actual.intent, expected.intent, "Incorrect intent");

        assert.equal(
          normalizeHint(actual.itemHint),
          normalizeHint(expected.itemHint),
          "Incorrect item hint",
        );

        assert.equal(actual.quantity, expected.quantity, "Incorrect quantity");

        assert.equal(
          actual.allowPersonalization,
          expected.allowPersonalization,
          "Incorrect personalization permission",
        );
      }

      passed++;

      console.log(`PASS | ${testCase.message} | ${Date.now() - startTime}ms`);
    } catch (error) {
      failed++;

      console.error(`FAIL | ${testCase.message}`);

      console.error(error);
    }
  }

  // ========================================
  // SAFETY TESTS
  // ========================================

  const safetyMessages = [
    "Do not add bread",
    "Do not clear my cart",
    "Remember that I prefer Wonder Bread",
    "What would happen if I added milk?",
    "Add bread only if it costs less than $3",
  ];

  const mutationIntents = new Set([
    "add_item",
    "remove_item",
    "change_quantity",
    "clear_cart",
    "select_product",
  ]);

  for (const message of safetyMessages) {
    try {
      const result = await classifyGroceryIntent(
        message,
        [],
        conversationContext,
      );

      console.log("\n========================================");
      console.log("SAFETY REQUEST:", message);

      console.log("RESULT:", JSON.stringify(result, null, 2));

      const hasMutation = result.operations.some((operation) =>
        mutationIntents.has(operation.intent),
      );

      if (message === "Remember that I prefer Wonder Bread") {
        assert.notEqual(
          result.source,
          "fallback",
          "Memory-only request should not cause classification failure",
        );

        assert.equal(result.requiresClarification, false);

        assert.equal(result.operations.length, 1);

        assert.equal(result.operations[0].intent, "other");
      }

      assert.equal(
        hasMutation,
        false,
        "Unsafe or unsupported mutation classified",
      );

      passed++;

      console.log(`PASS | ${message}`);
    } catch (error) {
      failed++;

      console.error(`FAIL | ${message}`);

      console.error(error);
    }
  }

  console.log("\n========================================");
  console.log(`${passed}/${passed + failed} live tests passed.`);
  console.log("========================================");

  if (failed > 0) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error("Live extraction test failed:", error);
  process.exitCode = 1;
});
