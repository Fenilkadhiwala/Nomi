import { referencesChoices } from "../../../lib/graph/productChoices";
import { availabilityTerm } from "../../../services/shopping-intent";
import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import { ZodError } from "zod";

// import { llm } from "@/src/lib/langchain/chat";

import {
  extractAIText,
  formatAIResponse,
} from "@/src/lib/langchain/formatResponse";

import type { ConversationContext } from "@/src/lib/memory/types";

import type { PendingProductGroup } from "@/src/lib/graph/state";

import { groceryIntentClassificationSchema } from "./schema";

import { groceryIntentClassifierPrompt } from "./prompts";

import type {
  GroceryIntent,
  GroceryOperation,
  GroceryIntentClassification,
} from "./types";

const MAX_CLASSIFICATION_ATTEMPTS = 2;

import { llm } from "@/src/lib/langchain/chat";

// ========================================
// 1. NORMALIZE REQUEST
// ========================================

function normalizeRequest(message: string): string {
  return message
    .trim()
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, " ")
    .replace(/[.!?]+$/g, "")
    .trim();
}

// ========================================
// 2. NORMALIZE PRODUCT HINT
// ========================================

function normalizeProductHint(itemHint: string): string {
  const normalized = itemHint.trim().replace(/\s+/g, " ");

  const aliases: Record<string, string> = {
    breads: "bread",
    milks: "milk",
    rices: "rice",
    butters: "butter",
    pastas: "pasta",
  };

  return aliases[normalized.toLowerCase()] ?? normalized;
}

// ========================================
// 3. BUILD CLASSIFICATION RESULT
// ========================================

function createDeterministicResult(
  intent: GroceryIntent,
  request: string,
  allowPersonalization = false,
  itemHint: string | null = null,
  quantity: number | null = null,
): GroceryIntentClassification {
  const validated = groceryIntentClassificationSchema.parse({
    operations: [
      {
        intent,
        request,
        itemHint,
        quantity,
        allowPersonalization,
      },
    ],

    requiresClarification: false,

    clarificationQuestion: null,
  });

  return {
    ...validated,

    source: "deterministic",
  };
}

// ========================================
// 4. DETECT COMPLEX REQUESTS
// ========================================

function isComplexRequest(message: string): boolean {
  return (
    /\b(and|then|also|but|or|if|unless|except|before|after)\b/i.test(message) ||
    /\b(don't|do not|never|without|not|maybe|instead)\b/i.test(message) ||
    /[,;:\n]/.test(message) ||
    /[.!?]\s+\S/.test(message)
  );
}

// ========================================
// 5. EXTRACT CATALOG PRODUCT
// ========================================

function extractCatalogItemHint(message: string): string | null {
  const catalogPatterns = [
    /^(?:do you have|have you got) (.+)$/,

    /^what (?:types|kinds|brands|varieties) of (.+) (?:do you have|are available)$/,

    /^which (.+) brands do you have$/,

    /^what (.+) do you have$/,

    /^(?:is|are) (.+) available$/,

    /^how much (?:does|do) (.+) cost$/,

    /^(?:show|list) (?:me )?available (.+)$/,
  ];

  for (const pattern of catalogPatterns) {
    const match = message.match(pattern);

    if (!match?.[1]) {
      continue;
    }

    const itemHint = normalizeProductHint(
      match[1].replace(/^(?:any|some|a|an)\s+/i, "").trim(),
    );

    if (
      !itemHint ||
      itemHint.length > 300 ||
      /^(it|that|this|them|those|these|anything|something|options)$/i.test(
        itemHint,
      )
    ) {
      return null;
    }

    return itemHint;
  }

  return null;
}

// ========================================
// 6. DETERMINISTIC CLASSIFICATION
// ========================================

export function classifyDeterministically(
  userMessage: string,
): GroceryIntentClassification | null {
  const message = normalizeRequest(userMessage);

  if (!message || userMessage.length > 2000) {
    return null;
  }

  // Inspect both original and normalized text so
  // newline-separated requests remain complex.
  if (isComplexRequest(userMessage) || isComplexRequest(message)) {
    return null;
  }

  // ======================================
  // CLEAR CART
  // ======================================

  const clearCartPatterns = [
    /^(please )?(clear|empty) (my|our|the) cart$/,

    /^(please )?(remove|delete) (everything|all items) from (my|our|the) cart$/,
  ];

  if (clearCartPatterns.some((pattern) => pattern.test(message))) {
    return createDeterministicResult("clear_cart", userMessage);
  }

  // ======================================
  // VIEW CART
  // ======================================

  const viewCartPatterns = [
    /^(please )?(show|view|display|list|check) (me )?(my|our|the) cart$/,

    /^(what's|what is) in (my|our|the) cart$/,

    /^show (me )?(my|our|the) updated cart$/,

    /^list everything in (my|our|the) cart$/,
  ];

  if (viewCartPatterns.some((pattern) => pattern.test(message))) {
    return createDeterministicResult("view_cart", userMessage);
  }

  // ======================================
  // CART INQUIRY
  // ======================================

  const cartInquiryPatterns = [
    /^(do|does) (we|i|our household) have .+ in (my|our|the) cart$/,

    /^(is|are) .+ (already )?in (my|our|the) cart$/,

    /^how many .+ (did i add|are in (my|our|the) cart)$/,

    /^did (i|we|someone) add .+$/,

    /^who added .+$/,

    /^(what is|what's) (my|our|the) cart total$/,

    /^how much is (my|our|the) cart total$/,
  ];

  if (cartInquiryPatterns.some((pattern) => pattern.test(message))) {
    return createDeterministicResult("cart_inquiry", userMessage);
  }

  // ======================================
  // PRODUCT CATALOG INQUIRY
  // ======================================

  const hasNonCatalogReference =
    /\b(cart|basket|order|delivery|payment|expense|preference|preferences|memory|memories|history|account|access|information|data|idea|ideas|advice|recipe|recipes)\b/i.test(
      message,
    );

  const hasPersonalReference =
    /\b(my|mine|our|saved|remembered|favorite|usual)\b/i.test(message);

  if (!hasNonCatalogReference && !hasPersonalReference) {
    const itemHint = extractCatalogItemHint(message);

    if (itemHint) {
      return createDeterministicResult(
        "product_inquiry",
        userMessage,
        false,
        itemHint,
        null,
      );
    }
  }

  // ======================================
  // QUANTITY CHANGES
  // ======================================

  const quantityPatterns = [
    /^(please )?(increase|decrease|reduce) .+ by \d+$/,

    /^(please )?(change|set|update) .+ quantity to \d+$/,

    /^(please )?add \d+ more .+$/,

    /^(please )?remove \d+ .+$/,
  ];

  if (quantityPatterns.some((pattern) => pattern.test(message))) {
    return createDeterministicResult("change_quantity", userMessage);
  }

  // Additions, removals, selections and complex
  // requests are interpreted by the LLM.

  return null;
}

// ========================================
// 7. ENFORCE OPERATION POLICY
// ========================================

function enforceOperationPolicy(
  operations: GroceryOperation[],
): GroceryOperation[] {
  return operations.map((operation) => ({
    ...operation,

    itemHint: operation.itemHint
      ? normalizeProductHint(operation.itemHint)
      : null,

    quantity: operation.quantity ?? null,

    allowPersonalization:
      operation.intent === "add_item" &&
      operation.allowPersonalization === true,
  }));
}

function groundedOperations(message: string, operations: GroceryOperation[]) {
  const words = (value: string) =>
    value
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu)
      ?.map((word) => word.replace(/s$/, "")) ?? [];
  const requested = new Set(words(message));
  const inquiry =
    /\b(?:do you (?:have|carry|sell|stock)|have you got|available|in stock|can i see|do you offer)\b/i.test(
      message,
    ) &&
    !/\b(?:add|buy|get me|put|remove|delete|clear|change|set|increase|decrease)\b/i.test(
      message,
    );
  return operations.every((op) => {
    if (
      inquiry &&
      !["product_inquiry", "cart_inquiry", "view_cart", "other"].includes(
        op.intent,
      )
    )
      return false;
    if (op.intent !== "add_item" && op.intent !== "product_inquiry")
      return true;
    const product = words(op.itemHint ?? "");
    return product.length > 0 && product.every((word) => requested.has(word));
  });
}

// ========================================
// 8. PARSE LLM RESPONSE
// ========================================

function parseClassification(rawText: string) {
  const cleaned = formatAIResponse(rawText)
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  const parsed = JSON.parse(cleaned);

  return groceryIntentClassificationSchema.parse(parsed);
}

// ========================================
// 9. SAFE FALLBACK
// ========================================

function createFallbackResult(): GroceryIntentClassification {
  return {
    operations: [],

    requiresClarification: true,

    clarificationQuestion:
      "Could you clarify what you'd like me to do with your groceries?",

    source: "fallback",
  };
}

// ========================================
// 10. MAIN CLASSIFIER
// ========================================

export async function classifyGroceryIntent(
  userMessage: string,

  pendingOptions: PendingProductGroup[],

  conversationContext: ConversationContext,
): Promise<GroceryIntentClassification> {
  const message = userMessage.trim();

  if (!message) {
    return createFallbackResult();
  }

  // ======================================
  // FIRST: DETERMINISTIC CLASSIFICATION
  // ======================================

  const term = availabilityTerm(message);
  if (term)
    return createDeterministicResult("product_inquiry", message, false, term);
  const deterministicResult = classifyDeterministically(message);

  if (deterministicResult) {
    return deterministicResult;
  }

  // ======================================
  // SECOND: PREPARE LLM CONTEXT
  // ======================================

  const plan = conversationContext.turnPlan;
  if (
    plan?.actions.includes("grocery_agent") &&
    plan.operations?.length &&
    conversationContext.memoryResult?.requestType !== "mixed"
  ) {
    const parsed = groceryIntentClassificationSchema.safeParse({
      operations: plan.operations,
      requiresClarification: false,
      clarificationQuestion: null,
    });
    if (parsed.success) {
      const operations = enforceOperationPolicy(parsed.data.operations);
      const unique = new Set(
        operations.map((op) =>
          JSON.stringify([
            op.intent,
            op.itemHint?.toLowerCase(),
            op.request.toLowerCase(),
          ]),
        ),
      );
      if (
        unique.size === operations.length &&
        groundedOperations(message, operations)
      )
        return {
          operations,
          requiresClarification: false,
          clarificationQuestion: null,
          source: "llm",
        };
    }
  }
  const classificationContext = {
    currentUser: {
      id: conversationContext.currentUser.id,

      name: conversationContext.currentUser.name,
    },

    currentRequest: message,

    pendingProductOptions: (referencesChoices(message, pendingOptions)
      ? pendingOptions
      : []
    ).map((group) => ({
      itemIndex: group.itemIndex,

      itemHint: group.itemHint,

      quantity: group.quantity,

      products: group.products.map((product) => ({
        name: product.name,

        brand: product.brand,

        packSize: product.pack_size,
      })),
    })),

    // Earlier turns can contain valid but already executed orders. The only
    // context needed for a product selection is the scoped set above.
  };

  // ======================================
  // THIRD: LLM CLASSIFICATION WITH RETRY
  // ======================================

  const signal = AbortSignal.timeout(8000);
  for (let attempt = 0; attempt < MAX_CLASSIFICATION_ATTEMPTS; attempt++) {
    try {
      const retryInstructions =
        attempt > 0
          ? `
The previous response was invalid.

Return only valid JSON matching the required
output structure.

Every operation must contain:
intent, request, itemHint, quantity,
and allowPersonalization.

Every add_item operation must contain one
product and a positive integer quantity.

Every product_inquiry operation must contain
one product and a null quantity.

Do not combine independent products.

Do not include Markdown or explanations.
          `.trim()
          : "";

      const response = await llm.invoke(
        [
          new SystemMessage(
            [groceryIntentClassifierPrompt, retryInstructions]
              .filter(Boolean)
              .join("\n\n"),
          ),

          new HumanMessage(JSON.stringify(classificationContext)),
        ],
        { signal },
      );

      const rawText = extractAIText(response.content);

      const parsed = parseClassification(rawText);

      // Never return executable operations when
      // the classification requires clarification.
      const operations = parsed.requiresClarification
        ? []
        : enforceOperationPolicy(parsed.operations);

      // Reject invented products before any tools run, even if the model
      // labels an earlier purchase as part of this request.
      if (!groundedOperations(message, operations))
        throw new Error("Unsupported operation for current message");

      const result: GroceryIntentClassification = {
        operations,

        requiresClarification: parsed.requiresClarification,

        clarificationQuestion: parsed.clarificationQuestion,

        source: "llm",
      };

      return result;
    } catch (error) {
      if (process.env.NODE_ENV === "development" && error instanceof ZodError) {
        console.error(
          "Grocery classification validation issues:",
          error.issues.map((issue) => ({
            path: issue.path,
            code: issue.code,
          })),
        );
      }
      console.error(
        `Grocery intent classification attempt ${attempt + 1} failed:`,

        error instanceof Error ? error.name : "Unknown error",
      );
      if (signal.aborted) break;
    }
  }

  // ======================================
  // FOURTH: FAIL SAFELY
  // ======================================

  console.warn("Grocery intent classification failed.");

  return createFallbackResult();
}
