import { z } from "zod";

import type { AgentContext } from "@/src/types/agentContext";

import type { PendingProduct } from "@/src/lib/graph/state";

import { sanitizeProductResults } from "../utils/sanitizeProductResults";

// ========================================
// 1. VALIDATION SCHEMAS
// ========================================

const positiveInteger = z
  .number()
  .int()
  .positive()
  .max(Number.MAX_SAFE_INTEGER);

const nonnegativeInteger = z
  .number()
  .int()
  .nonnegative()
  .max(Number.MAX_SAFE_INTEGER);

const cartItemSchema = z.object({
  id: positiveInteger,

  cart_id: positiveInteger,

  product_id: positiveInteger,

  quantity: positiveInteger,

  added_by: positiveInteger,
});

const displayCartItemSchema = cartItemSchema.extend({
  name: z.string().trim().min(1),

  brand: z.string().nullable().optional(),

  pack_size: z.string().nullable().optional(),

  price_cents: nonnegativeInteger,
});

const cartSnapshotSchema = z.object({
  success: z.literal(true),

  cartId: positiveInteger.nullable(),

  groupId: positiveInteger,

  items: z.array(displayCartItemSchema),

  itemCount: nonnegativeInteger,

  subtotalCents: nonnegativeInteger,
});

const searchResponseSchema = z.object({
  originalItemHint: z.string().trim().min(1),

  resolvedItemHint: z.string().trim().min(1),

  quantity: positiveInteger,

  preferenceApplied: z.boolean(),

  preferenceSource: z.string().trim().min(1),

  products: z.array(z.unknown()),
});

const wrappedCartItemSchema = z.object({
  success: z.literal(true),

  cartItem: cartItemSchema,
});

const removedCartItemSchema = z.object({
  success: z.literal(true),

  deletedItem: cartItemSchema,
});

// ========================================
// 2. EVIDENCE TYPES
// ========================================

export type VerifiedCartItem = z.infer<typeof cartItemSchema>;

export type VerifiedDisplayCartItem = z.infer<typeof displayCartItemSchema>;

export type VerifiedCartSnapshot = z.infer<typeof cartSnapshotSchema>;

export type VerifiedSearchEvidence = {
  operationIndex: number;

  originalItemHint: string;

  resolvedItemHint: string;

  quantity: number;

  preferenceApplied: boolean;

  preferenceSource: string;

  products: PendingProduct[];
};

export type CartMutationTool =
  | "add_to_cart"
  | "update_cart_quantity"
  | "adjust_cart_quantity"
  | "remove_from_cart";

export type MutationStatus =
  | "not_started"
  | "in_progress"
  | "succeeded"
  | "failed"
  | "unknown";

export type MutationRequest =
  | {
      toolName: "add_to_cart";

      productId: number;

      quantity: number;
    }
  | {
      toolName: "update_cart_quantity";

      cartItemId: number;

      quantity: number;
    }
  | {
      toolName: "adjust_cart_quantity";

      cartItemId: number;

      quantityChange: number;
    }
  | {
      toolName: "remove_from_cart";

      cartItemId: number;
    };

export type MutationEvidence = {
  operationIndex: number;

  request: MutationRequest;

  status: Exclude<MutationStatus, "not_started">;

  attemptedAt: number;

  completedAt?: number;

  cartItem?: VerifiedCartItem;

  error?: string;
};

// ========================================
// 3. EXECUTION EVIDENCE STORE
// ========================================

export class ExecutionEvidenceStore {
  private readonly context: AgentContext;

  private readonly searches = new Map<number, VerifiedSearchEvidence>();

  private cartSnapshot: VerifiedCartSnapshot | null = null;

  private readonly mutations = new Map<string, MutationEvidence>();

  constructor(context: AgentContext) {
    positiveInteger.parse(context.userId);

    positiveInteger.parse(context.groupId);

    this.context = Object.freeze({
      ...context,
    });
  }

  // ======================================
  // 4. INTERNAL HELPERS
  // ======================================

  private validateOperationIndex(operationIndex: number): void {
    nonnegativeInteger.parse(operationIndex);
  }

  private mutationKey(
    operationIndex: number,

    request: MutationRequest,
  ): string {
    // Each ordinary operation permits one mutation.
    // Clear-cart operations will explicitly use
    // separate removal targets in the cart guard.

    if (request.toolName === "remove_from_cart") {
      return `${operationIndex}:remove:${request.cartItemId}`;
    }

    return `${operationIndex}:mutation`;
  }

  private clone<T>(value: T): T {
    return structuredClone(value);
  }

  private validateMutationRequest(request: MutationRequest): void {
    switch (request.toolName) {
      case "add_to_cart":
        positiveInteger.parse(request.productId);

        positiveInteger.parse(request.quantity);

        break;

      case "update_cart_quantity":
        positiveInteger.parse(request.cartItemId);

        positiveInteger.parse(request.quantity);

        break;

      case "adjust_cart_quantity":
        positiveInteger.parse(request.cartItemId);

        z.number()
          .int()
          .min(-Number.MAX_SAFE_INTEGER)
          .max(Number.MAX_SAFE_INTEGER)
          .refine((value) => value !== 0)
          .parse(request.quantityChange);

        break;

      case "remove_from_cart":
        positiveInteger.parse(request.cartItemId);

        break;

      default:
        throw new Error("Unknown cart mutation.");
    }
  }

  // ======================================
  // 5. RECORD VERIFIED SEARCH RESULTS
  // ======================================

  recordSearchResult(
    operationIndex: number,

    rawResult: unknown,

    expected: {
      itemHint: string;
      quantity: number;
      allowPersonalization: boolean;
    },
  ): VerifiedSearchEvidence {
    this.validateOperationIndex(operationIndex);

    // Never retain stale evidence if a replacement
    // search produces an invalid response.

    this.searches.delete(operationIndex);

    const result = searchResponseSchema.parse(rawResult);

    if (
      result.originalItemHint !== expected.itemHint ||
      result.quantity !== expected.quantity
    ) {
      throw new Error("Search response does not match the authorized request.");
    }

    if (
      !expected.allowPersonalization &&
      (result.preferenceApplied ||
        result.resolvedItemHint !== expected.itemHint)
    ) {
      throw new Error("Unauthorized personalization in search response.");
    }

    const sanitized = sanitizeProductResults(result.products);

    const evidence: VerifiedSearchEvidence = {
      operationIndex,

      originalItemHint: result.originalItemHint,

      resolvedItemHint: result.resolvedItemHint,

      quantity: result.quantity,

      preferenceApplied: result.preferenceApplied,

      preferenceSource: result.preferenceSource,

      products: sanitized.products,
    };

    this.searches.set(operationIndex, this.clone(evidence));

    return this.clone(evidence);
  }

  // ======================================
  // 6. RETRIEVE SEARCH EVIDENCE
  // ======================================

  getSearchEvidence(operationIndex: number): VerifiedSearchEvidence | null {
    const evidence = this.searches.get(operationIndex);

    return evidence ? this.clone(evidence) : null;
  }

  getSearchProduct(
    operationIndex: number,

    productId: number,
  ): PendingProduct | null {
    const evidence = this.searches.get(operationIndex);

    const product = evidence?.products.find((item) => item.id === productId);

    return product ? this.clone(product) : null;
  }

  // ======================================
  // 7. RECORD VERIFIED CART SNAPSHOT
  // ======================================

  recordCartSnapshot(rawResult: unknown): VerifiedCartSnapshot {
    // Failed retrieval must not leave an older
    // snapshot available for authorization.

    this.cartSnapshot = null;

    const snapshot = cartSnapshotSchema.parse(rawResult);

    if (snapshot.groupId !== this.context.groupId) {
      throw new Error("Cart response belongs to another group.");
    }

    if (snapshot.cartId === null && snapshot.items.length > 0) {
      throw new Error("Cart items exist without an active cart.");
    }

    const seenIds = new Set<number>();

    let itemCount = 0;

    let subtotalCents = 0;

    for (const item of snapshot.items) {
      if (item.cart_id !== snapshot.cartId) {
        throw new Error("Cart item belongs to another cart.");
      }

      if (seenIds.has(item.id)) {
        throw new Error("Duplicate cart item ID.");
      }

      seenIds.add(item.id);

      itemCount += item.quantity;

      subtotalCents += item.quantity * item.price_cents;
    }

    if (
      !Number.isSafeInteger(itemCount) ||
      !Number.isSafeInteger(subtotalCents) ||
      itemCount !== snapshot.itemCount ||
      subtotalCents !== snapshot.subtotalCents
    ) {
      throw new Error("Invalid cart totals.");
    }

    this.cartSnapshot = this.clone(snapshot);

    return this.clone(snapshot);
  }

  // ======================================
  // 8. RETRIEVE CART EVIDENCE
  // ======================================

  getCartSnapshot(): VerifiedCartSnapshot | null {
    return this.cartSnapshot ? this.clone(this.cartSnapshot) : null;
  }

  getCartItem(cartItemId: number): VerifiedDisplayCartItem | null {
    const item = this.cartSnapshot?.items.find(
      (entry) => entry.id === cartItemId,
    );

    return item ? this.clone(item) : null;
  }

  invalidateCartSnapshot(): void {
    this.cartSnapshot = null;
  }

  isCartVerifiedEmpty(): boolean {
    return this.cartSnapshot !== null && this.cartSnapshot.items.length === 0;
  }

  // ======================================
  // 9. CHECK MUTATION STATUS
  // ======================================

  getMutationStatus(
    operationIndex: number,

    request: MutationRequest,
  ): MutationStatus {
    const key = this.mutationKey(
      operationIndex,

      request,
    );

    return this.mutations.get(key)?.status ?? "not_started";
  }

  canStartMutation(
    operationIndex: number,

    request: MutationRequest,
  ): boolean {
    this.validateOperationIndex(operationIndex);

    this.validateMutationRequest(request);

    // An unresolved mutation may have changed
    // the cart. Stop further mutations this run.

    const hasUnresolvedMutation = [...this.mutations.values()].some(
      (mutation) =>
        mutation.status === "in_progress" || mutation.status === "unknown",
    );

    if (hasUnresolvedMutation) {
      return false;
    }

    return (
      this.getMutationStatus(
        operationIndex,

        request,
      ) === "not_started"
    );
  }

  // ======================================
  // 10. BEGIN MUTATION
  // ======================================

  beginMutation(
    operationIndex: number,

    request: MutationRequest,
  ): void {
    if (
      !this.canStartMutation(
        operationIndex,

        request,
      )
    ) {
      throw new Error(
        "Mutation has already been attempted or an unresolved mutation exists.",
      );
    }

    const key = this.mutationKey(
      operationIndex,

      request,
    );

    this.mutations.set(key, {
      operationIndex,

      request: this.clone(request),

      status: "in_progress",

      attemptedAt: Date.now(),
    });

    // Any dispatched mutation can change the cart.

    this.invalidateCartSnapshot();
  }

  // ======================================
  // 11. GET ACTIVE MUTATION
  // ======================================

  private getActiveMutation(
    operationIndex: number,

    request: MutationRequest,
  ): MutationEvidence {
    const key = this.mutationKey(
      operationIndex,

      request,
    );

    const evidence = this.mutations.get(key);

    if (!evidence || evidence.status !== "in_progress") {
      throw new Error("No matching in-progress mutation.");
    }

    // Validate the response against the exact
    // arguments originally dispatched.

    if (JSON.stringify(evidence.request) !== JSON.stringify(request)) {
      throw new Error(
        "Mutation arguments do not match the dispatched request.",
      );
    }

    return evidence;
  }

  // ======================================
  // 12. RECORD SUCCESSFUL MUTATION
  // ======================================

  recordMutationSuccess(
    operationIndex: number,

    request: MutationRequest,

    rawResult: unknown,
  ): MutationEvidence {
    const evidence = this.getActiveMutation(
      operationIndex,

      request,
    );

    try {
      let cartItem: VerifiedCartItem;

      switch (request.toolName) {
        case "add_to_cart": {
          // Support direct service response
          // and explicit MCP success wrapper.

          const wrapped = wrappedCartItemSchema.safeParse(rawResult);

          if (wrapped.success) {
            cartItem = wrapped.data.cartItem;
          } else {
            if (
              typeof rawResult === "object" &&
              rawResult !== null &&
              "success" in rawResult
            ) {
              throw new Error("Invalid addition response.");
            }

            cartItem = cartItemSchema.parse(rawResult);
          }

          if (
            cartItem.product_id !== request.productId ||
            cartItem.added_by !== this.context.userId ||
            cartItem.quantity < request.quantity
          ) {
            throw new Error(
              "Addition response does not match the dispatched request.",
            );
          }

          break;
        }

        case "update_cart_quantity": {
          cartItem = wrappedCartItemSchema.parse(rawResult).cartItem;

          if (
            cartItem.id !== request.cartItemId ||
            cartItem.quantity !== request.quantity
          ) {
            throw new Error(
              "Quantity update response does not match the request.",
            );
          }

          break;
        }

        case "adjust_cart_quantity": {
          cartItem = wrappedCartItemSchema.parse(rawResult).cartItem;

          if (cartItem.id !== request.cartItemId) {
            throw new Error("Quantity adjustment returned another cart item.");
          }

          break;
        }

        case "remove_from_cart": {
          cartItem = removedCartItemSchema.parse(rawResult).deletedItem;

          if (cartItem.id !== request.cartItemId) {
            throw new Error("Removal returned another cart item.");
          }

          break;
        }
      }

      evidence.status = "succeeded";

      evidence.completedAt = Date.now();

      evidence.cartItem = this.clone(cartItem);

      return this.clone(evidence);
    } catch (error) {
      // The database may have committed before
      // an invalid response reached the agent.

      evidence.status = "unknown";

      evidence.completedAt = Date.now();

      evidence.error = "Mutation response could not be verified.";

      throw error;
    }
  }

  // ======================================
  // 13. RECORD UNSUCCESSFUL MUTATION
  // ======================================

  recordMutationFailure(
    operationIndex: number,

    request: MutationRequest,

    error: string,

    definitelyNotExecuted = false,
  ): void {
    const evidence = this.getActiveMutation(
      operationIndex,

      request,
    );

    evidence.status = definitelyNotExecuted ? "failed" : "unknown";

    evidence.completedAt = Date.now();

    evidence.error = error;

    this.invalidateCartSnapshot();
  }

  // ======================================
  // 14. RETRIEVE MUTATION EVIDENCE
  // ======================================

  getMutationEvidence(
    operationIndex: number,

    request: MutationRequest,
  ): MutationEvidence | null {
    const key = this.mutationKey(
      operationIndex,

      request,
    );

    const evidence = this.mutations.get(key);

    return evidence ? this.clone(evidence) : null;
  }

  getMutationHistory(): MutationEvidence[] {
    return this.clone([...this.mutations.values()]);
  }
}
