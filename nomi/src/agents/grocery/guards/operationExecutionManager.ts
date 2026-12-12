import type {
  GroceryIntentClassification,
  GroceryOperation,
} from "../intent/types";

import { ToolExecutionGuard } from "./toolExecutionGuard";

import type {
  GroceryToolName,
  GroceryToolExecutionStatus,
  GroceryCompletionResult,
  ToolPermissionResult,
} from "./types";

// ========================================
// OPERATION EXECUTION TYPES
// ========================================

export type ManagedGroceryOperation = {
  operationIndex: number;

  operation: GroceryOperation;

  guard: ToolExecutionGuard;
};

export type OperationCompletionSummary = {
  operationIndex: number;

  operation: GroceryOperation;

  completion: GroceryCompletionResult;
};

export type ExecutionCompletionSummary = {
  canComplete: boolean;

  allOperationsCompleted: boolean;

  operations: OperationCompletionSummary[];
};

// ========================================
// OPERATION EXECUTION MANAGER
// ========================================

export class OperationExecutionManager {
  private readonly operations: ManagedGroceryOperation[];

  constructor(classification: GroceryIntentClassification) {
    this.operations = classification.operations.map(
      (operation, operationIndex) => {
        const guard = new ToolExecutionGuard(operation.intent);

        guard.setRequiresClarification(
          classification.requiresClarification ||
            classification.source === "fallback",
        );

        return {
          operationIndex,

          operation: { ...operation },

          guard,
        };
      },
    );
  }

  // ========================================
  // 1. RETRIEVE OPERATION
  // ========================================

  private getManagedOperation(
    operationIndex: number,
  ): ManagedGroceryOperation | undefined {
    if (!Number.isSafeInteger(operationIndex) || operationIndex < 0) {
      return undefined;
    }

    return this.operations[operationIndex];
  }

  // ========================================
  // 2. GET CLASSIFIED OPERATION
  // ========================================

  getOperation(operationIndex: number): GroceryOperation | undefined {
    const managed = this.getManagedOperation(operationIndex);

    return managed ? { ...managed.operation } : undefined;
  }

  // ========================================
  // 3. GET ALL CLASSIFIED OPERATIONS
  // ========================================

  getOperations(): {
    operationIndex: number;
    operation: GroceryOperation;
  }[] {
    return this.operations.map((managed) => ({
      operationIndex: managed.operationIndex,

      operation: { ...managed.operation },
    }));
  }

  // ========================================
  // 4. VALIDATE TOOL PERMISSION
  // ========================================

  canExecuteTool(
    operationIndex: number,

    toolName: string,
  ): ToolPermissionResult {
    const managed = this.getManagedOperation(operationIndex);

    if (!managed) {
      return {
        allowed: false,

        reason: "Invalid grocery operation index.",
      };
    }

    return managed.guard.canExecuteTool(toolName);
  }

  // ========================================
  // 5. RECORD EXECUTION
  // ========================================

  recordExecution(
    operationIndex: number,

    toolName: GroceryToolName,

    status: GroceryToolExecutionStatus,

    error?: string,
  ): void {
    const managed = this.getManagedOperation(operationIndex);

    if (!managed) {
      throw new Error("Cannot record execution for an invalid operation.");
    }

    managed.guard.recordExecution(toolName, status, error);
  }

  // ========================================
  // 6. MANAGE PENDING SELECTION
  // ========================================

  setPendingSelection(
    operationIndex: number,

    hasPendingSelection: boolean,
  ): void {
    const managed = this.getManagedOperation(operationIndex);

    if (!managed) {
      throw new Error("Invalid grocery operation.");
    }

    managed.guard.setPendingSelection(hasPendingSelection);
  }

  // ========================================
  // 7. MANAGE VALIDATED SELECTION
  // ========================================

  setValidProductSelection(
    operationIndex: number,

    hasValidProductSelection: boolean,

    authorizesAddition = false,
  ): void {
    const managed = this.getManagedOperation(operationIndex);

    if (!managed) {
      throw new Error("Invalid grocery operation.");
    }

    managed.guard.setValidProductSelection(
      hasValidProductSelection,

      authorizesAddition,
    );
  }

  // ========================================
  // 8. MANAGE CLARIFICATION
  // ========================================

  setRequiresClarification(
    operationIndex: number,

    requiresClarification: boolean,
  ): void {
    const managed = this.getManagedOperation(operationIndex);

    if (!managed) {
      throw new Error("Invalid grocery operation.");
    }

    managed.guard.setRequiresClarification(requiresClarification);
  }

  // ========================================
  // 9. VERIFY EMPTY CART
  // ========================================

  setCartVerifiedEmpty(
    operationIndex: number,

    isEmpty: boolean,
  ): void {
    const managed = this.getManagedOperation(operationIndex);

    if (!managed) {
      throw new Error("Invalid grocery operation.");
    }

    managed.guard.setCartVerifiedEmpty(isEmpty);
  }

  // ========================================
  // 10. CHECK SUCCESSFUL EXECUTION
  // ========================================

  hasSuccessfulExecution(
    operationIndex: number,

    toolName: GroceryToolName,
  ): boolean {
    const managed = this.getManagedOperation(operationIndex);

    return managed?.guard.hasSuccessfulExecution(toolName) ?? false;
  }

  // ========================================
  // 11. EVALUATE INDIVIDUAL OPERATION
  // ========================================

  evaluateOperation(operationIndex: number): GroceryCompletionResult {
    const managed = this.getManagedOperation(operationIndex);

    if (!managed) {
      throw new Error("Invalid grocery operation.");
    }

    return managed.guard.evaluateCompletion();
  }

  // ========================================
  // 12. EVALUATE ALL OPERATIONS
  // ========================================

  evaluateCompletion(): ExecutionCompletionSummary {
    const operations = this.operations.map((managed) => ({
      operationIndex: managed.operationIndex,

      operation: { ...managed.operation },

      completion: managed.guard.evaluateCompletion(),
    }));

    return {
      canComplete:
        operations.length > 0 &&
        operations.every((entry) => entry.completion.canComplete),

      allOperationsCompleted:
        operations.length > 0 &&
        operations.every((entry) => entry.completion.status === "completed"),

      operations,
    };
  }

  // ========================================
  // 13. GET EXECUTION SUMMARY
  // ========================================

  getExecutionSummary() {
    return this.operations.map((managed) => ({
      operationIndex: managed.operationIndex,

      operation: { ...managed.operation },

      execution: managed.guard.getExecutionSummary(),

      completion: managed.guard.evaluateCompletion(),
    }));
  }
}
