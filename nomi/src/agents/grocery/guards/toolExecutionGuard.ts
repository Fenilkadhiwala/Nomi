import type { GroceryIntent } from "../intent/types";

import { GROCERY_TOOL_NAMES } from "./types";

import type {
  GroceryToolName,
  GroceryToolExecutionStatus,
  GroceryOperationExecutionState,
  GroceryCompletionResult,
  ToolPermissionResult,
} from "./types";

import {
  getGroceryToolPolicy,
  isCartMutationTool,
  requiresExistingCart,
} from "./toolPolicies";

export class ToolExecutionGuard {
  private state: GroceryOperationExecutionState;

  constructor(intent: GroceryIntent) {
    this.state = {
      intent,

      executions: [],

      hasPendingSelection: false,

      hasValidProductSelection: false,

      selectionAuthorizesAddition: false,

      requiresClarification: false,

      cartVerifiedEmpty: false,
    };
  }

  // ========================================
  // 1. VALIDATE TOOL NAME
  // ========================================

  private isKnownTool(toolName: string): toolName is GroceryToolName {
    return GROCERY_TOOL_NAMES.includes(toolName as GroceryToolName);
  }

  // ========================================
  // 2. CHECK SUCCESSFUL EXECUTION
  // ========================================

  hasSuccessfulExecution(toolName: GroceryToolName): boolean {
    return this.state.executions.some(
      (execution) =>
        execution.toolName === toolName && execution.status === "success",
    );
  }

  // ========================================
  // 3. VALIDATE TOOL PERMISSION
  // ========================================

  canExecuteTool(toolName: string): ToolPermissionResult {
    if (!this.isKnownTool(toolName)) {
      return {
        allowed: false,

        reason: `Unknown grocery tool: ${toolName}`,
      };
    }

    const policy = getGroceryToolPolicy(this.state.intent);

    if (!policy.allowedTools.includes(toolName)) {
      return {
        allowed: false,

        reason:
          `Tool ${toolName} is not permitted ` +
          `for intent ${this.state.intent}.`,
      };
    }

    // Do not execute operations while waiting
    // for essential clarification.

    if (this.state.requiresClarification) {
      return {
        allowed: false,

        reason: "The current operation requires clarification.",
      };
    }

    // Do not mutate the cart while waiting
    // for the user to select a product.

    if (this.state.hasPendingSelection && isCartMutationTool(toolName)) {
      return {
        allowed: false,

        reason: "The user must select a product first.",
      };
    }

    // Existing cart modifications require
    // a successful cart retrieval.

    if (
      requiresExistingCart(toolName) &&
      !this.hasSuccessfulExecution("display_cart")
    ) {
      return {
        allowed: false,

        reason: "Retrieve the current cart before modifying existing items.",
      };
    }

    // Adding a product requires either a
    // successful search or a valid selection.

    if (toolName === "add_to_cart") {
      if (this.state.intent === "select_product") {
        if (
          !this.state.hasValidProductSelection ||
          !this.state.selectionAuthorizesAddition
        ) {
          return {
            allowed: false,

            reason:
              "A valid product selection and addition authorization are required.",
          };
        }
      }

      if (
        this.state.intent === "add_item" &&
        !this.hasSuccessfulExecution("search_products") &&
        !(
          this.state.hasValidProductSelection &&
          this.state.selectionAuthorizesAddition
        )
      ) {
        return {
          allowed: false,

          reason:
            "Search for the product or resolve a valid selection before adding it.",
        };
      }
    }

    return {
      allowed: true,

      reason: null,
    };
  }

  // ========================================
  // 4. RECORD TOOL EXECUTION
  // ========================================

  recordExecution(
    toolName: GroceryToolName,

    status: GroceryToolExecutionStatus,

    error?: string,
  ): void {
    this.state.executions.push({
      toolName,

      status,

      executedAt: Date.now(),

      ...(error ? { error } : {}),
    });

    // Any attempted mutation may invalidate
    // a previous empty-cart verification.

    if (status !== "blocked" && isCartMutationTool(toolName)) {
      this.state.cartVerifiedEmpty = false;
    }
  }

  // ========================================
  // 5. MANAGE PRODUCT SELECTION
  // ========================================

  setPendingSelection(hasPendingSelection: boolean): void {
    this.state.hasPendingSelection = hasPendingSelection;
  }

  setValidProductSelection(
    hasValidProductSelection: boolean,

    authorizesAddition = false,
  ): void {
    this.state.hasValidProductSelection = hasValidProductSelection;

    this.state.selectionAuthorizesAddition =
      hasValidProductSelection && authorizesAddition;

    if (hasValidProductSelection) {
      this.state.hasPendingSelection = false;
    }
  }

  // ========================================
  // 6. MANAGE CLARIFICATION
  // ========================================

  setRequiresClarification(requiresClarification: boolean): void {
    this.state.requiresClarification = requiresClarification;
  }

  // ========================================
  // 7. VERIFY EMPTY CART
  // ========================================

  setCartVerifiedEmpty(isEmpty: boolean): void {
    this.state.cartVerifiedEmpty =
      isEmpty && this.hasSuccessfulExecution("display_cart");
  }

  // ========================================
  // 8. IDENTIFY MISSING REQUIRED TOOLS
  // ========================================

  getMissingToolGroups(): GroceryToolName[][] {
    const policy = getGroceryToolPolicy(this.state.intent);

    return policy.requiredToolGroups
      .filter((toolGroup) => {
        // A validated existing selection can
        // satisfy the search prerequisite.

        if (
          this.state.intent === "add_item" &&
          toolGroup.includes("search_products") &&
          this.state.hasValidProductSelection &&
          this.state.selectionAuthorizesAddition
        ) {
          return false;
        }

        return !toolGroup.some((toolName) =>
          this.hasSuccessfulExecution(toolName),
        );
      })
      .map((toolGroup) => [...toolGroup]);
  }

  // ========================================
  // 9. VALIDATE OPERATION COMPLETION
  // ========================================

  evaluateCompletion(): GroceryCompletionResult {
    const missingToolGroups = this.getMissingToolGroups();

    // Clarification is a legitimate response,
    // but not a completed grocery operation.

    if (this.state.requiresClarification) {
      return {
        canComplete: true,

        status: "awaiting_clarification",

        missingToolGroups,

        reason: "The operation requires clarification.",
      };
    }

    // An addition may pause while waiting
    // for product selection.

    if (
      this.state.intent === "add_item" &&
      this.state.hasPendingSelection &&
      this.hasSuccessfulExecution("search_products")
    ) {
      return {
        canComplete: true,

        status: "awaiting_selection",

        missingToolGroups,

        reason: "The user must select a product.",
      };
    }

    // Required tools must have succeeded.

    if (missingToolGroups.length > 0) {
      const hasFailedExecution = this.state.executions.some(
        (execution) => execution.status === "failed",
      );

      return {
        canComplete: false,

        status: hasFailedExecution ? "failed" : "incomplete",

        missingToolGroups,

        reason: "Required grocery tools have not completed successfully.",
      };
    }

    // Clearing a cart requires verification
    // that the latest cart is actually empty.

    if (this.state.intent === "clear_cart" && !this.state.cartVerifiedEmpty) {
      return {
        canComplete: false,

        status: "incomplete",

        missingToolGroups: [["display_cart"]],

        reason: "The cart must be verified empty before confirming completion.",
      };
    }

    // A product selection must be validated
    // and authorized.

    if (
      this.state.intent === "select_product" &&
      (!this.state.hasValidProductSelection ||
        !this.state.selectionAuthorizesAddition)
    ) {
      return {
        canComplete: false,

        status: "incomplete",

        missingToolGroups,

        reason: "The product selection has not been validated or authorized.",
      };
    }

    return {
      canComplete: true,

      status: "completed",

      missingToolGroups: [],

      reason: null,
    };
  }

  // ========================================
  // 10. EXECUTION SUMMARY
  // ========================================

  getExecutionSummary(): GroceryOperationExecutionState {
    return {
      ...this.state,

      executions: this.state.executions.map((execution) => ({
        ...execution,
      })),
    };
  }
}
