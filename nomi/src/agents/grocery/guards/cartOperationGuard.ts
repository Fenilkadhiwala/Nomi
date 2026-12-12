import { z } from "zod";

import { OperationExecutionManager } from "./operationExecutionManager";

import { ExecutionEvidenceStore } from "./executionEvidenceStore";

import type { MutationRequest } from "./executionEvidenceStore";

import type { GroceryOperation } from "../intent/types";

// ========================================
// 1. ARGUMENT VALIDATION
// ========================================

const positiveInteger = z
  .number()
  .int()
  .positive()
  .max(Number.MAX_SAFE_INTEGER);

const addArgumentsSchema = z
  .object({
    productId: positiveInteger,

    quantity: positiveInteger,
  })
  .strict();

export type AddToolArguments = z.infer<typeof addArgumentsSchema>;

// ========================================
// 2. AUTHORIZATION RESULT
// ========================================

export type CartOperationGuardResult =
  | {
      allowed: true;

      operationIndex: number;

      operation: GroceryOperation;

      request: MutationRequest;
    }
  | {
      allowed: false;

      reason: string;
    };

// ========================================
// 3. DENIED RESULT HELPER
// ========================================

function deny(reason: string): CartOperationGuardResult {
  return {
    allowed: false,

    reason,
  };
}

// ========================================
// 4. VALIDATE ADDITION
// ========================================

export function validateAddOperation(
  manager: OperationExecutionManager,

  evidenceStore: ExecutionEvidenceStore,

  rawArgs: unknown,
): CartOperationGuardResult {
  // ======================================
  // VALIDATE TOOL ARGUMENTS
  // ======================================

  const parsed = addArgumentsSchema.safeParse(rawArgs);

  if (!parsed.success) {
    return deny("Invalid cart addition arguments.");
  }

  const args = parsed.data;

  // ======================================
  // FIND MATCHING ADDITION OPERATIONS
  // ======================================

  const matchingOperations = manager
    .getOperations()
    .filter(({ operationIndex, operation }) => {
      if (operation.intent !== "add_item") {
        return false;
      }

      const searchEvidence = evidenceStore.getSearchEvidence(operationIndex);

      if (!searchEvidence) {
        return false;
      }

      return searchEvidence.products.some(
        (product) => product.id === args.productId,
      );
    });

  if (matchingOperations.length === 0) {
    return deny("The product was not returned by a verified addition search.");
  }

  // ======================================
  // FIND ELIGIBLE OPERATIONS
  // ======================================

  const eligibleOperations = matchingOperations.filter(({ operationIndex }) => {
    const permission = manager.canExecuteTool(
      operationIndex,

      "add_to_cart",
    );

    if (!permission.allowed) {
      return false;
    }

    const completion = manager.evaluateOperation(operationIndex);

    return (
      completion.status !== "completed" &&
      completion.status !== "awaiting_selection" &&
      completion.status !== "awaiting_clarification"
    );
  });

  if (eligibleOperations.length === 0) {
    return deny("No matching operation permits cart addition.");
  }

  // ======================================
  // REJECT AMBIGUOUS ASSOCIATION
  // ======================================

  if (eligibleOperations.length > 1) {
    return deny("The product matches multiple addition operations.");
  }

  const selected = eligibleOperations[0];

  const { operationIndex, operation } = selected;

  const searchEvidence = evidenceStore.getSearchEvidence(operationIndex);

  if (!searchEvidence) {
    return deny("Verified search evidence is missing.");
  }

  // ======================================
  // VALIDATE SEARCH ASSOCIATION
  // ======================================

  if (searchEvidence.originalItemHint !== operation.itemHint) {
    return deny("Search evidence does not match the classified product.");
  }

  // ======================================
  // REQUIRE UNAMBIGUOUS PRODUCT CHOICE
  // ======================================

  if (searchEvidence.products.length !== 1) {
    return deny("Multiple product options require user selection.");
  }

  // ======================================
  // VALIDATE CLASSIFIED QUANTITY
  // ======================================

  const expectedQuantity = operation.quantity;

  if (
    typeof expectedQuantity !== "number" ||
    !Number.isSafeInteger(expectedQuantity) ||
    expectedQuantity <= 0
  ) {
    return deny("The classified addition quantity is invalid.");
  }

  // ======================================
  // VERIFY SEARCH QUANTITY
  // ======================================

  if (searchEvidence.quantity !== expectedQuantity) {
    return deny("Search quantity does not match the classified request.");
  }

  // ======================================
  // VERIFY MUTATION QUANTITY
  // ======================================

  if (args.quantity !== expectedQuantity) {
    return deny(`The requested addition quantity must be ${expectedQuantity}.`);
  }

  // ======================================
  // CREATE VERIFIED MUTATION REQUEST
  // ======================================

  const request: MutationRequest = {
    toolName: "add_to_cart",

    productId: args.productId,

    quantity: expectedQuantity,
  };

  // ======================================
  // PREVENT DUPLICATE MUTATIONS
  // ======================================

  if (
    !evidenceStore.canStartMutation(
      operationIndex,

      request,
    )
  ) {
    return deny(
      "The mutation was already attempted or an unresolved mutation exists.",
    );
  }

  // ======================================
  // AUTHORIZE MUTATION
  // ======================================

  return {
    allowed: true,

    operationIndex,

    operation,

    request,
  };
}
