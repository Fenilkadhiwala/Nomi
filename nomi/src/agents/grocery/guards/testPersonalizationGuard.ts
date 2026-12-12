import assert from "node:assert/strict";

import { enforcePersonalizationGuard } from "./personalizationGuard";

import type {
  PersonalizationGuardInput,
  PersonalizationGuardResult,
} from "./personalizationGuard";

const defaultInput: PersonalizationGuardInput = {
  operation: {
    intent: "add_item",

    request: "Add bread",

    allowPersonalization: true,
  },

  requestedPersonalization: true,

  memoryProcessingFailed: false,

  userMemoryCount: 2,
};

const tests: {
  name: string;

  input: PersonalizationGuardInput;

  expected: PersonalizationGuardResult;
}[] = [
  {
    name: "Generic addition permits personalization",

    input: defaultInput,

    expected: {
      allowPersonalization: true,
      overridden: false,
      reason: "allowed",
    },
  },

  {
    name: "Catalog inquiry blocks personalization",

    input: {
      ...defaultInput,

      operation: {
        intent: "product_inquiry",
        request: "Do you have breads?",
        allowPersonalization: false,
      },
    },

    expected: {
      allowPersonalization: false,
      overridden: true,
      reason: "unsupported_intent",
    },
  },

  {
    name: "Catalog inquiry blocks incorrect classifier permission",

    input: {
      ...defaultInput,

      operation: {
        intent: "product_inquiry",
        request: "Do you have eggs?",
        allowPersonalization: true,
      },
    },

    expected: {
      allowPersonalization: false,
      overridden: true,
      reason: "unsupported_intent",
    },
  },

  {
    name: "Explicit product requirement blocks personalization",

    input: {
      ...defaultInput,

      operation: {
        intent: "add_item",
        request: "Add sourdough bread",
        allowPersonalization: false,
      },
    },

    expected: {
      allowPersonalization: false,
      overridden: true,
      reason: "operation_disallows_personalization",
    },
  },

  {
    name: "Explicit brand blocks personalization",

    input: {
      ...defaultInput,

      operation: {
        intent: "add_item",
        request: "Add Wonder Bread",
        allowPersonalization: false,
      },
    },

    expected: {
      allowPersonalization: false,
      overridden: true,
      reason: "operation_disallows_personalization",
    },
  },

  {
    name: "Purchase for another person blocks personalization",

    input: {
      ...defaultInput,

      operation: {
        intent: "add_item",
        request: "Add milk for my roommate",
        allowPersonalization: false,
      },
    },

    expected: {
      allowPersonalization: false,
      overridden: true,
      reason: "operation_disallows_personalization",
    },
  },

  {
    name: "Memory processing failure blocks personalization",

    input: {
      ...defaultInput,

      memoryProcessingFailed: true,
    },

    expected: {
      allowPersonalization: false,
      overridden: true,
      reason: "memory_processing_failed",
    },
  },

  {
    name: "No saved memories disables personalization",

    input: {
      ...defaultInput,

      userMemoryCount: 0,
    },

    expected: {
      allowPersonalization: false,
      overridden: true,
      reason: "no_saved_memories",
    },
  },

  {
    name: "Non-personalized fallback search remains disabled",

    input: {
      ...defaultInput,

      requestedPersonalization: false,
    },

    expected: {
      allowPersonalization: false,
      overridden: false,
      reason: "personalization_not_requested",
    },
  },

  {
    name: "Removal blocks personalization",

    input: {
      ...defaultInput,

      operation: {
        intent: "remove_item",
        request: "Remove bread",
        allowPersonalization: true,
      },
    },

    expected: {
      allowPersonalization: false,
      overridden: true,
      reason: "unsupported_intent",
    },
  },

  {
    name: "Quantity modification blocks personalization",

    input: {
      ...defaultInput,

      operation: {
        intent: "change_quantity",
        request: "Add two more breads",
        allowPersonalization: true,
      },
    },

    expected: {
      allowPersonalization: false,
      overridden: true,
      reason: "unsupported_intent",
    },
  },

  {
    name: "Product selection blocks personalization",

    input: {
      ...defaultInput,

      operation: {
        intent: "select_product",
        request: "Add the second one",
        allowPersonalization: true,
      },
    },

    expected: {
      allowPersonalization: false,
      overridden: true,
      reason: "unsupported_intent",
    },
  },

  {
    name: "Cart inquiry blocks personalization",

    input: {
      ...defaultInput,

      operation: {
        intent: "cart_inquiry",
        request: "Do we have bread in our cart?",
        allowPersonalization: true,
      },
    },

    expected: {
      allowPersonalization: false,
      overridden: true,
      reason: "unsupported_intent",
    },
  },

  {
    name: "Already disabled personalization is not overridden",

    input: {
      ...defaultInput,

      requestedPersonalization: false,

      operation: {
        intent: "product_inquiry",
        request: "What rice do you have?",
        allowPersonalization: false,
      },
    },

    expected: {
      allowPersonalization: false,
      overridden: false,
      reason: "unsupported_intent",
    },
  },
];

let passed = 0;

for (const test of tests) {
  const result = enforcePersonalizationGuard(test.input);

  assert.deepEqual(result, test.expected, test.name);

  passed++;

  console.log(`PASS | ${test.name}`);
}

// ========================================
// MIXED PRODUCT REQUEST
// ========================================

const genericMilkResult = enforcePersonalizationGuard({
  ...defaultInput,

  operation: {
    intent: "add_item",
    request: "Add milk",
    allowPersonalization: true,
  },
});

const explicitBreadResult = enforcePersonalizationGuard({
  ...defaultInput,

  operation: {
    intent: "add_item",
    request: "Add sourdough bread",
    allowPersonalization: false,
  },
});

assert.equal(genericMilkResult.allowPersonalization, true);

assert.equal(explicitBreadResult.allowPersonalization, false);

passed++;

console.log("PASS | Mixed request preserves per-operation personalization");

console.log(`\n${passed}/${tests.length + 1} tests passed.`);
