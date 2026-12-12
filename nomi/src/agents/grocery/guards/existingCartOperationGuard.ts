import { z } from "zod";

import { OperationExecutionManager } from "./operationExecutionManager";

import { ExecutionEvidenceStore } from "./executionEvidenceStore";

import {
  normalizeCartItemHint,
  resolveCartMutationRequest,
} from "./cartMutationRequestResolver";

import type {
  MutationRequest,
  VerifiedDisplayCartItem,
} from "./executionEvidenceStore";

import type { CartOperationGuardResult } from "./cartOperationGuard";

// ========================================
// 1. TOOL ARGUMENT SCHEMAS
// ========================================

const positiveInteger = z
  .number()
  .int()
  .positive()
  .max(Number.MAX_SAFE_INTEGER);

const removeSchema = z
  .object({
    cartItemId: positiveInteger,
  })
  .strict();

const updateSchema = z
  .object({
    cartItemId: positiveInteger,

    quantity: positiveInteger,
  })
  .strict();

const adjustSchema = z
  .object({
    cartItemId: positiveInteger,

    quantityChange: z
      .number()
      .int()
      .min(-Number.MAX_SAFE_INTEGER)
      .max(Number.MAX_SAFE_INTEGER)
      .refine((value) => value !== 0),
  })
  .strict();

export type ExistingCartMutationTool =
  | "remove_from_cart"
  | "update_cart_quantity"
  | "adjust_cart_quantity";

type ExistingCartMutationRequest = Exclude<
  MutationRequest,
  { toolName: "add_to_cart" }
>;

// ========================================
// 2. DENIED RESULT
// ========================================

function deny(reason: string): CartOperationGuardResult {
  return {
    allowed: false,
    reason,
  };
}

// ========================================
// 3. PARSE TOOL ARGUMENTS
// ========================================

function parseMutationArguments(
  toolName: string,
  rawArgs: unknown,
): ExistingCartMutationRequest | null {
  switch (toolName) {
    case "remove_from_cart": {
      const parsed = removeSchema.safeParse(rawArgs);

      return parsed.success
        ? {
            toolName,
            ...parsed.data,
          }
        : null;
    }

    case "update_cart_quantity": {
      const parsed = updateSchema.safeParse(rawArgs);

      return parsed.success
        ? {
            toolName,
            ...parsed.data,
          }
        : null;
    }

    case "adjust_cart_quantity": {
      const parsed = adjustSchema.safeParse(rawArgs);

      return parsed.success
        ? {
            toolName,
            ...parsed.data,
          }
        : null;
    }

    default:
      return null;
  }
}

// ========================================
// 4. MATCH VERIFIED CART PRODUCT
// ========================================

function matchesCartItem(
  item: VerifiedDisplayCartItem,
  itemHint: string,
): boolean {
  const hint = normalizeCartItemHint(itemHint);

  if (!hint) {
    return false;
  }

  const candidates = [
    item.name,

    `${item.brand ?? ""} ${item.name}`,

    `${item.name} ${item.pack_size ?? ""}`,

    `${item.brand ?? ""} ${item.name} ${item.pack_size ?? ""}`,
  ].map(normalizeCartItemHint);

  // Exact normalized product-name matches only.
  // Catalog similarity is not authorization.

  return candidates.includes(hint);
}

// ========================================
// 5. VALIDATE EXISTING CART MUTATION
// ========================================

export function validateExistingCartOperation(
  manager: OperationExecutionManager,

  evidenceStore: ExecutionEvidenceStore,

  toolName: string,

  rawArgs: unknown,
): CartOperationGuardResult {
  // ======================================
  // VALIDATE TOOL ARGUMENTS
  // ======================================

  const request = parseMutationArguments(toolName, rawArgs);

  if (!request) {
    return deny("Invalid existing cart mutation arguments.");
  }

  // ======================================
  // REQUIRE VERIFIED CART SNAPSHOT
  // ======================================

  const snapshot = evidenceStore.getCartSnapshot();

  if (!snapshot) {
    return deny("Retrieve and verify the current cart before modifying it.");
  }

  const cartItem = evidenceStore.getCartItem(request.cartItemId);

  if (!cartItem) {
    return deny("The cart item does not exist in the verified cart.");
  }

  // ======================================
  // FIND AUTHORIZED OPERATIONS
  // ======================================

  const matchingOperations = manager
    .getOperations()
    .filter(({ operationIndex, operation }) => {
      const permission = manager.canExecuteTool(
        operationIndex,
        request.toolName,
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

      const resolved = resolveCartMutationRequest(operation);

      if (!resolved) {
        return false;
      }

      // Clear-cart operations can remove
      // multiple verified cart entries.

      if (resolved.type === "clear_cart") {
        return request.toolName === "remove_from_cart";
      }

      // Find every cart entry that matches
      // the requested product.

      const matchingItems = snapshot.items.filter((item) =>
        matchesCartItem(item, resolved.itemHint),
      );

      // Multiple matching entries require
      // clarification rather than guessing.

      if (matchingItems.length !== 1) {
        return false;
      }

      if (matchingItems[0].id !== request.cartItemId) {
        return false;
      }

      // ==================================
      // VERIFY MUTATION TYPE AND QUANTITY
      // ==================================

      switch (resolved.type) {
        case "remove":
          return request.toolName === "remove_from_cart";

        case "set_quantity":
          return (
            request.toolName === "update_cart_quantity" &&
            request.quantity === resolved.quantity
          );

        case "adjust_quantity": {
          if (request.toolName !== "adjust_cart_quantity") {
            return false;
          }

          if (request.quantityChange !== resolved.quantityChange) {
            return false;
          }

          const resultingQuantity = cartItem.quantity + request.quantityChange;

          return (
            Number.isSafeInteger(resultingQuantity) && resultingQuantity > 0
          );
        }

        default:
          return false;
      }
    });

  if (matchingOperations.length === 0) {
    return deny(
      "The mutation does not match an authorized cart operation. " +
        "The product, mutation type or quantity may require clarification.",
    );
  }

  if (matchingOperations.length > 1) {
    return deny(
      "The mutation matches multiple operations and cannot be associated safely.",
    );
  }

  const selected = matchingOperations[0];

  // ======================================
  // PREVENT DUPLICATE EXECUTION
  // ======================================

  if (!evidenceStore.canStartMutation(selected.operationIndex, request)) {
    return deny(
      "The mutation was already attempted or an unresolved mutation exists.",
    );
  }

  // ======================================
  // RETURN VERIFIED MUTATION
  // ======================================

  return {
    allowed: true,

    operationIndex: selected.operationIndex,

    operation: selected.operation,

    request,
  };
}
