import { z } from "zod";

import { OperationExecutionManager } from "./operationExecutionManager";

import type { GroceryOperation } from "../intent/types";

// ========================================
// 1. SEARCH ARGUMENT SCHEMA
// ========================================

const searchArgumentsSchema = z
  .object({
    itemHint: z.string().trim().min(1).max(300),

    quantity: z
      .number()
      .int()
      .positive()
      .max(Number.MAX_SAFE_INTEGER)
      .default(1),

    allowPersonalization: z.boolean(),
  })
  .strict();

export type SearchToolArguments = z.infer<typeof searchArgumentsSchema>;

// ========================================
// 2. GUARD RESULT TYPES
// ========================================

export type SearchOperationGuardResult =
  | {
      allowed: true;

      operationIndex: number;

      operation: GroceryOperation;

      args: SearchToolArguments;

      quantityCorrected: boolean;
    }
  | {
      allowed: false;

      reason: string;
    };

// ========================================
// 3. NORMALIZE SEARCH HINT
// ========================================

function normalizeSearchHint(value: string): string {
  const normalized = value.trim().toLowerCase().replace(/\s+/g, " ");

  // Only normalize known generic plurals.
  // Do not remove explicit brands, flavors,
  // package sizes or product requirements.

  const aliases: Record<string, string> = {
    breads: "bread",

    milks: "milk",

    rices: "rice",

    butters: "butter",

    pastas: "pasta",
  };

  return aliases[normalized] ?? normalized;
}

// ========================================
// 4. VALIDATE SEARCH OPERATION
// ========================================

export function validateSearchOperation(
  manager: OperationExecutionManager,

  rawArgs: unknown,
): SearchOperationGuardResult {
  // ======================================
  // VALIDATE LLM TOOL ARGUMENTS
  // ======================================

  const parsed = searchArgumentsSchema.safeParse(rawArgs);

  if (!parsed.success) {
    return {
      allowed: false,

      reason: "Invalid product search arguments.",
    };
  }

  const args = parsed.data;

  const requestedHint = normalizeSearchHint(args.itemHint);

  // ======================================
  // FIND MATCHING CLASSIFIED OPERATIONS
  // ======================================

  const matchingOperations = manager.getOperations().filter(({ operation }) => {
    if (
      operation.intent !== "add_item" &&
      operation.intent !== "product_inquiry"
    ) {
      return false;
    }

    if (!operation.itemHint) {
      return false;
    }

    return normalizeSearchHint(operation.itemHint) === requestedHint;
  });

  // ======================================
  // REJECT UNREQUESTED PRODUCTS
  // ======================================

  if (matchingOperations.length === 0) {
    return {
      allowed: false,

      reason:
        "The search does not match a classified grocery product. " +
        "Use the original requested product without rewriting it.",
    };
  }

  // ======================================
  // FIND OPERATIONS THAT PERMIT SEARCH
  // ======================================

  const eligibleOperations = matchingOperations.filter(({ operationIndex }) => {
    const permission = manager.canExecuteTool(
      operationIndex,

      "search_products",
    );

    if (!permission.allowed) {
      return false;
    }

    const completion = manager.evaluateOperation(operationIndex);

    if (
      completion.status === "completed" ||
      completion.status === "awaiting_selection" ||
      completion.status === "awaiting_clarification"
    ) {
      return false;
    }

    return true;
  });

  if (eligibleOperations.length === 0) {
    return {
      allowed: false,

      reason: "No matching operation currently permits a product search.",
    };
  }

  // ======================================
  // REJECT AMBIGUOUS OPERATION ASSOCIATION
  // ======================================

  if (eligibleOperations.length > 1) {
    return {
      allowed: false,

      reason:
        "The search matches multiple grocery operations " +
        "and cannot be associated safely.",
    };
  }

  const selected = eligibleOperations[0];

  const operation = selected.operation;

  // ======================================
  // PRESERVE CLASSIFIED PRODUCT
  // ======================================

  const originalItemHint = operation.itemHint!;

  // ======================================
  // PRESERVE CLASSIFIED QUANTITY
  // ======================================

  const quantity = operation.intent === "add_item" ? operation.quantity : 1;

  if (
    typeof quantity !== "number" ||
    !Number.isSafeInteger(quantity) ||
    quantity <= 0
  ) {
    return {
      allowed: false,

      reason: "The classified operation has an invalid quantity.",
    };
  }

  // ======================================
  // RETURN VERIFIED SEARCH ARGUMENTS
  // ======================================

  return {
    allowed: true,

    operationIndex: selected.operationIndex,

    operation,

    args: {
      itemHint: originalItemHint,

      quantity,

      // The personalization guard will
      // validate this separately before MCP.

      allowPersonalization: args.allowPersonalization,
    },

    quantityCorrected: args.quantity !== quantity,
  };
}
