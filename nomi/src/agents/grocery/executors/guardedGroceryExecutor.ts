import { z } from "zod";

import type { AgentContext } from "@/src/types/agentContext";

import type {
  PendingProduct,
  PendingProductGroup,
} from "@/src/lib/graph/state";

import type { ConversationContext } from "@/src/lib/memory/types";

import type {
  GroceryIntentClassification,
  GroceryOperation,
} from "../intent/types";

import { OperationExecutionManager } from "../guards/operationExecutionManager";

import { ExecutionEvidenceStore } from "../guards/executionEvidenceStore";

import type {
  MutationRequest,
  VerifiedCartItem,
  VerifiedCartSnapshot,
} from "../guards/executionEvidenceStore";

import { validateSearchOperation } from "../guards/searchOperationGuard";

import { validateAddOperation } from "../guards/cartOperationGuard";

import { validateExistingCartOperation } from "../guards/existingCartOperationGuard";

import { resolveCartMutationRequest } from "../guards/cartMutationRequestResolver";

import { enforceRequestPersonalization } from "../guards/requestPersonalizationGuard";

import { sanitizeProductResults } from "../utils/sanitizeProductResults";

import { formatVerifiedGroceryResponse } from "../utils/formatVerifiedGroceryResponse";

import type { VerifiedGroceryOutcome } from "../utils/formatVerifiedGroceryResponse";

// ========================================
// 1. EXECUTOR TYPES
// ========================================

export type GuardedToolName =
  | "search_products"
  | "display_cart"
  | "add_to_cart"
  | "remove_from_cart"
  | "update_cart_quantity"
  | "adjust_cart_quantity";

export type GuardedToolInvoker = (
  toolName: GuardedToolName,
  args: Record<string, unknown>,
  selection?: PendingProductGroup,
) => Promise<unknown>;

export type GuardedExecutorInput = {
  context: AgentContext;

  conversationContext: ConversationContext;

  originalRequest: string;

  classification: GroceryIntentClassification;

  pendingOptions: PendingProductGroup[];

  invokeTool: GuardedToolInvoker;
};

const PENDING_OPTION_TTL = 30 * 60 * 1000;

const MAX_CLEAR_CART_ITEMS = 100;

// ========================================
// 2. INTERNAL HELPERS
// ========================================

function parseResult(result: unknown): unknown {
  return typeof result === "string" ? JSON.parse(result) : result;
}

function normalize(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[.!]+$/, "");
}

function mutationArguments(request: MutationRequest): Record<string, unknown> {
  const { toolName, ...args } = request;

  return args;
}

function isOwnedPurchaseGroup(
  group: PendingProductGroup,
  context: AgentContext,
): boolean {
  return (
    group.requestedByUserId === context.userId &&
    group.groupId === context.groupId &&
    group.purpose === "purchase" &&
    Number.isSafeInteger(group.sourceMessageId) &&
    typeof group.expiresAt === "string" &&
    Date.parse(group.expiresAt) > Date.now()
  );
}

// ========================================
// 3. PRODUCT SELECTION RESOLUTION
// ========================================

function resolveSelection(
  request: string,
  groups: PendingProductGroup[],
): {
  group: PendingProductGroup;
  product: PendingProduct;
} | null {
  const text = normalize(request);

  // Only one active purchase group may be
  // resolved by a short selection reference.

  if (groups.length !== 1) {
    return null;
  }

  const group = groups[0];

  const ordinalMap: Record<string, number> = {
    first: 1,
    second: 2,
    third: 3,
    fourth: 4,
    fifth: 5,
  };

  const ordinal = text.match(
    /^(?:the )?(first|second|third|fourth|fifth)(?: one)?$/,
  );

  const numeric = text.match(/^(?:option )?(\d+)$/);

  let product: PendingProduct | undefined;

  if (ordinal) {
    product = group.products[ordinalMap[ordinal[1]] - 1];
  } else if (numeric) {
    product = group.products[Number(numeric[1]) - 1];
  } else {
    const matching = group.products.filter(
      (item) => normalize(item.name) === text,
    );

    if (matching.length === 1) {
      product = matching[0];
    }
  }

  if (!product) {
    return null;
  }

  return {
    group,
    product,
  };
}

// ========================================
// 4. EXECUTOR
// ========================================

export async function executeGuardedGrocery(input: GuardedExecutorInput) {
  const {
    context,
    conversationContext,
    originalRequest,
    classification,
    invokeTool,
  } = input;

  if (
    context.userId !== conversationContext.currentUser.id ||
    context.groupId !== conversationContext.group.id
  ) {
    throw new Error("Invalid grocery execution context.");
  }

  const manager = new OperationExecutionManager(classification);

  const evidence = new ExecutionEvidenceStore(context);

  const outcomes: VerifiedGroceryOutcome[] = [];

  let pendingOptions = structuredClone(input.pendingOptions);

  let stopMutations = false;

  // ======================================
  // 5. VERIFIED CART RETRIEVAL
  // ======================================

  async function retrieveCart(
    operationIndex: number,
  ): Promise<VerifiedCartSnapshot> {
    const permission = manager.canExecuteTool(operationIndex, "display_cart");

    if (!permission.allowed) {
      throw new Error("Cart retrieval is not authorized.");
    }

    evidence.invalidateCartSnapshot();

    try {
      const raw = parseResult(await invokeTool("display_cart", {}));

      const snapshot = evidence.recordCartSnapshot(raw);

      manager.recordExecution(operationIndex, "display_cart", "success");

      manager.setCartVerifiedEmpty(operationIndex, snapshot.items.length === 0);

      return snapshot;
    } catch (error) {
      manager.recordExecution(operationIndex, "display_cart", "failed");

      throw error;
    }
  }

  // ======================================
  // 6. VERIFIED MUTATION EXECUTION
  // ======================================

  async function executeMutation(
    operationIndex: number,
    request: MutationRequest,
    selection?: PendingProductGroup,
  ): Promise<VerifiedCartItem> {
    if (stopMutations) {
      throw new Error("A previous mutation has an unknown outcome.");
    }

    const before =
      request.toolName === "add_to_cart"
        ? null
        : evidence.getCartItem(request.cartItemId);

    evidence.beginMutation(operationIndex, request);

    try {
      const raw = parseResult(
        await invokeTool(
          request.toolName,
          mutationArguments(request),
          selection,
        ),
      );

      // Additional identity and quantity checks
      // before marking the mutation successful.

      if (request.toolName !== "add_to_cart" && before) {
        const responseSchema = z.object({
          success: z.literal(true),

          cartItem: z.unknown().optional(),

          deletedItem: z.unknown().optional(),
        });

        const response = responseSchema.parse(raw);

        const rowSchema = z.object({
          id: z.number(),
          cart_id: z.number(),
          product_id: z.number(),
          added_by: z.number(),
          quantity: z.number(),
        });

        const returned = rowSchema.parse(
          request.toolName === "remove_from_cart"
            ? response.deletedItem
            : response.cartItem,
        );

        if (
          returned.id !== before.id ||
          returned.cart_id !== before.cart_id ||
          returned.product_id !== before.product_id ||
          returned.added_by !== before.added_by
        ) {
          throw new Error("Mutation response identity mismatch.");
        }

        if (
          request.toolName === "adjust_cart_quantity" &&
          returned.quantity !== before.quantity + request.quantityChange
        ) {
          throw new Error("Relative quantity response mismatch.");
        }
      }

      const result = evidence.recordMutationSuccess(
        operationIndex,
        request,
        raw,
      );

      manager.recordExecution(operationIndex, request.toolName, "success");

      if (!result.cartItem) {
        throw new Error("Verified cart item is missing.");
      }

      return result.cartItem;
    } catch (error) {
      if (
        evidence.getMutationStatus(operationIndex, request) === "in_progress"
      ) {
        evidence.recordMutationFailure(
          operationIndex,
          request,
          "Mutation outcome could not be verified.",
        );
      }

      manager.recordExecution(operationIndex, request.toolName, "failed");

      stopMutations = true;

      throw error;
    }
  }

  // ======================================
  // 7. SEARCH EXECUTION
  // ======================================

  async function searchProducts(
    operationIndex: number,
    operation: GroceryOperation,
  ) {
    const decision = validateSearchOperation(manager, {
      itemHint: operation.itemHint,

      quantity: operation.quantity ?? 1,

      allowPersonalization: operation.allowPersonalization,
    });

    if (!decision.allowed || decision.operationIndex !== operationIndex) {
      throw new Error("Product search could not be authorized.");
    }

    const personalization = enforceRequestPersonalization({
      originalRequest,
      operation,

      memoryProcessingFailed:
        conversationContext.memoryProcessingFailed === true,

      userMemoryCount: conversationContext.userMemories.length,
    });

    const args = {
      ...decision.args,

      allowPersonalization: personalization.allowPersonalization,
    };

    try {
      const raw = parseResult(await invokeTool("search_products", args));

      const result = evidence.recordSearchResult(operationIndex, raw, args);

      manager.recordExecution(operationIndex, "search_products", "success");

      return result;
    } catch (error) {
      manager.recordExecution(operationIndex, "search_products", "failed");

      throw error;
    }
  }

  // ======================================
  // 8. CREATE PURCHASE OPTIONS
  // ======================================

  function savePurchaseOptions(
    operation: GroceryOperation,
    products: PendingProduct[],
  ) {
    pendingOptions = pendingOptions.filter(
      (group) =>
        !(
          group.requestedByUserId === context.userId &&
          group.groupId === context.groupId &&
          normalize(group.itemHint) === normalize(operation.itemHint!)
        ),
    );

    const itemIndex =
      pendingOptions.reduce(
        (max, group) => Math.max(max, group.itemIndex),
        -1,
      ) + 1;

    const now = Date.now();

    pendingOptions.push({
      shared: /\bcommon\b/i.test(originalRequest) || undefined,
      itemIndex,

      itemHint: operation.itemHint!,

      quantity: operation.quantity!,

      products: structuredClone(products),

      requestedByUserId: context.userId,

      groupId: context.groupId,

      sourceMessageId: conversationContext.currentMessageId,

      purpose: "purchase",

      createdAt: new Date(now).toISOString(),

      expiresAt: new Date(now + PENDING_OPTION_TTL).toISOString(),
    });
  }

  // ======================================
  // 9. PROCESS CLASSIFIED OPERATIONS
  // ======================================

  if (
    classification.requiresClarification ||
    classification.source === "fallback"
  ) {
    return {
      response:
        classification.clarificationQuestion ??
        "Could you clarify your grocery request?",

      pendingOptions,

      responseMode: "deterministic" as const,

      completion: manager.evaluateCompletion(),
    };
  }

  for (const { operationIndex, operation } of manager.getOperations()) {
    try {
      if (
        stopMutations &&
        [
          "add_item",
          "select_product",
          "remove_item",
          "change_quantity",
          "clear_cart",
        ].includes(operation.intent)
      ) {
        outcomes.push({
          status: "unknown",

          message:
            "I stopped the remaining cart changes because a previous change could not be verified.",
        });

        continue;
      }

      switch (operation.intent) {
        // ================================
        // PRODUCT INQUIRY
        // ================================

        case "product_inquiry": {
          const result = await searchProducts(operationIndex, operation);

          outcomes.push({
            status: "catalog",

            itemHint: result.originalItemHint,

            products: result.products,
          });

          break;
        }

        // ================================
        // ADD ITEM
        // ================================

        case "add_item": {
          const result = await searchProducts(operationIndex, operation);

          if (!result.products.length) {
            outcomes.push({
              status: "not_found",

              itemHint: result.originalItemHint,
            });

            break;
          }

          if (result.products.length > 1) {
            savePurchaseOptions(operation, result.products);

            manager.setPendingSelection(operationIndex, true);

            outcomes.push({
              status: "awaiting_selection",

              itemHint: result.originalItemHint,

              quantity: result.quantity,

              products: result.products,
            });

            break;
          }

          const product = result.products[0];

          const decision = validateAddOperation(manager, evidence, {
            productId: product.id,

            quantity: result.quantity,
          });

          if (!decision.allowed || decision.operationIndex !== operationIndex) {
            throw new Error("Addition was not authorized.");
          }

          await executeMutation(operationIndex, decision.request);

          outcomes.push({
            status: "added",
            product,
            quantity: result.quantity,
          });

          break;
        }

        // ================================
        // SELECT PRODUCT
        // ================================

        case "select_product": {
          const eligible = pendingOptions.filter((group) =>
            isOwnedPurchaseGroup(group, context),
          );

          const selection = resolveSelection(originalRequest, eligible);

          if (!selection) {
            manager.setRequiresClarification(operationIndex, true);

            outcomes.push({
              status: "clarification",

              message:
                "I couldn't identify an active product selection belonging to you. Please specify the product again.",
            });

            break;
          }

          const { group, product } = selection;

          const validatedProducts = sanitizeProductResults(
            group.products,
          ).products;

          const verifiedProduct = validatedProducts.find(
            (item) => item.id === product.id,
          );

          if (
            !verifiedProduct ||
            !Number.isSafeInteger(group.quantity) ||
            group.quantity <= 0
          ) {
            throw new Error("Invalid pending purchase.");
          }

          manager.setValidProductSelection(operationIndex, true, true);

          const permission = manager.canExecuteTool(
            operationIndex,
            "add_to_cart",
          );

          if (!permission.allowed) {
            throw new Error("Selection is not authorized.");
          }

          const request: MutationRequest = {
            toolName: "add_to_cart",

            productId: verifiedProduct.id,

            quantity: group.quantity,
          };

          // Consume selection before dispatch.
          // Unknown outcomes must not permit a
          // simple repeated selection next turn.

          pendingOptions = pendingOptions.filter(
            (item) => item.itemIndex !== group.itemIndex,
          );

          await executeMutation(operationIndex, request, group);

          outcomes.push({
            status: "added",

            product: verifiedProduct,

            quantity: group.quantity,
          });

          break;
        }

        // ================================
        // DISPLAY CART
        // ================================

        case "view_cart": {
          const cart = await retrieveCart(operationIndex);

          outcomes.push({
            status: "cart",
            cart,
          });

          break;
        }

        // ================================
        // CART INQUIRY
        // ================================

        case "cart_inquiry": {
          await retrieveCart(operationIndex);

          outcomes.push({
            status: "clarification",

            message:
              "I retrieved the current cart, but this specific cart question requires a more precise request. You can ask me to show the cart.",
          });

          break;
        }

        // ================================
        // EXISTING CART MODIFICATIONS
        // ================================

        case "remove_item":
        case "change_quantity": {
          const resolved = resolveCartMutationRequest(operation);

          if (!resolved || resolved.type === "clear_cart") {
            manager.setRequiresClarification(operationIndex, true);

            outcomes.push({
              status: "clarification",

              message:
                "Please specify the exact product name and requested cart change.",
            });

            break;
          }

          const cart = await retrieveCart(operationIndex);

          const decisions = cart.items
            .map((item) => {
              let toolName: GuardedToolName;

              let args: Record<string, unknown>;

              if (resolved.type === "remove") {
                toolName = "remove_from_cart";

                args = {
                  cartItemId: item.id,
                };
              } else if (resolved.type === "set_quantity") {
                toolName = "update_cart_quantity";

                args = {
                  cartItemId: item.id,

                  quantity: resolved.quantity,
                };
              } else {
                toolName = "adjust_cart_quantity";

                args = {
                  cartItemId: item.id,

                  quantityChange: resolved.quantityChange,
                };
              }

              return {
                item,

                decision: validateExistingCartOperation(
                  manager,
                  evidence,
                  toolName,
                  args,
                ),
              };
            })
            .filter(
              ({ decision }) =>
                decision.allowed && decision.operationIndex === operationIndex,
            );

          if (decisions.length !== 1) {
            manager.setRequiresClarification(operationIndex, true);

            outcomes.push({
              status: "clarification",

              message:
                "I couldn't uniquely identify the cart item or verify the requested quantity change. Please specify the exact product.",
            });

            break;
          }

          const { item, decision } = decisions[0];

          if (!decision.allowed) {
            throw new Error("Cart mutation was not authorized.");
          }

          const result = await executeMutation(
            operationIndex,
            decision.request,
          );

          if (decision.request.toolName === "remove_from_cart") {
            outcomes.push({
              status: "removed",

              productName: item.name,
            });
          } else {
            outcomes.push({
              status: "quantity_updated",

              productName: item.name,

              quantity: result.quantity,
            });
          }

          break;
        }

        // ================================
        // CLEAR CART
        // ================================

        case "clear_cart": {
          // Independently verify the original
          // request, not only the LLM extraction.

          const originalClearRequest = resolveCartMutationRequest({
            ...operation,

            request: originalRequest,
          });

          if (originalClearRequest?.type !== "clear_cart") {
            manager.setRequiresClarification(operationIndex, true);

            outcomes.push({
              status: "clarification",

              message:
                "Please explicitly confirm that you want to clear the entire group cart.",
            });

            break;
          }

          let cart = await retrieveCart(operationIndex);

          if (cart.items.length > MAX_CLEAR_CART_ITEMS) {
            outcomes.push({
              status: "failed",

              message:
                "The cart is too large for a single clear-cart execution.",
            });

            break;
          }

          // Freeze the original targets.
          // Do not remove newly added items.

          const targets = cart.items.map((item) => item.id);

          const originalCartId = cart.cartId;

          for (const cartItemId of targets) {
            if (cart.cartId !== originalCartId) {
              throw new Error("The active cart changed.");
            }

            if (!cart.items.some((item) => item.id === cartItemId)) {
              continue;
            }

            const decision = validateExistingCartOperation(
              manager,
              evidence,
              "remove_from_cart",
              { cartItemId },
            );

            if (
              !decision.allowed ||
              decision.operationIndex !== operationIndex
            ) {
              throw new Error("Clear-cart removal was blocked.");
            }

            await executeMutation(operationIndex, decision.request);

            cart = await retrieveCart(operationIndex);
          }

          if (evidence.isCartVerifiedEmpty()) {
            manager.setCartVerifiedEmpty(operationIndex, true);

            outcomes.push({
              status: "cart_cleared",
            });
          } else {
            outcomes.push({
              status: "failed",

              message:
                "The cart is not empty. Some items may have been added while I was clearing it.",
            });
          }

          break;
        }

        // ================================
        // OTHER REQUESTS
        // ================================

        default:
          outcomes.push({
            status: "clarification",

            message:
              "I can help you find groceries, add products and manage your group cart.",
          });
      }
    } catch (error) {
      console.error("Guarded grocery operation failed:", {
        operationIndex,

        intent: operation.intent,

        errorType: error instanceof Error ? error.name : "UnknownError",
      });

      outcomes.push(
        stopMutations
          ? {
              status: "unknown",

              message:
                "I couldn't verify whether the cart change completed. Please check your cart before trying again.",
            }
          : {
              status: "failed",

              message: "I couldn't complete this grocery operation.",
            },
      );
    }
  }

  // ======================================
  // 10. COMPLETION ENFORCEMENT
  // ======================================

  const completion = manager.evaluateCompletion();

  if (process.env.NODE_ENV === "development") {
    console.log("GUARDED GROCERY COMPLETION:", {
      canComplete: completion.canComplete,

      allOperationsCompleted: completion.allOperationsCompleted,

      operations: completion.operations.map((entry) => ({
        operationIndex: entry.operationIndex,

        intent: entry.operation.intent,

        status: entry.completion.status,
      })),

      mutationCount: evidence.getMutationHistory().length,
    });
  }

  return {
    response: formatVerifiedGroceryResponse(outcomes),

    pendingOptions,

    responseMode: "deterministic" as const,

    completion,
  };
}
