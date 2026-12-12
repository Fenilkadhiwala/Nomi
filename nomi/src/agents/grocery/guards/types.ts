import type { GroceryIntent } from "../intent/types";

export const GROCERY_TOOL_NAMES = [
  "search_products",
  "add_to_cart",
  "display_cart",
  "remove_from_cart",
  "update_cart_quantity",
  "adjust_cart_quantity",
] as const;

export type GroceryToolName = (typeof GROCERY_TOOL_NAMES)[number];

export type GroceryToolExecutionStatus = "success" | "failed" | "blocked";

export type GroceryToolExecution = {
  toolName: GroceryToolName;

  status: GroceryToolExecutionStatus;

  executedAt: number;

  error?: string;
};

export type GroceryToolPolicy = {
  allowedTools: readonly GroceryToolName[];

  requiredToolGroups: readonly (readonly GroceryToolName[])[];
};

export type ToolPermissionResult = {
  allowed: boolean;

  reason: string | null;
};

export type GroceryCompletionStatus =
  | "completed"
  | "awaiting_selection"
  | "awaiting_clarification"
  | "incomplete"
  | "failed";

export type GroceryCompletionResult = {
  canComplete: boolean;

  status: GroceryCompletionStatus;

  missingToolGroups: GroceryToolName[][];

  reason: string | null;
};

export type GroceryOperationExecutionState = {
  intent: GroceryIntent;

  executions: GroceryToolExecution[];

  hasPendingSelection: boolean;

  hasValidProductSelection: boolean;

  selectionAuthorizesAddition: boolean;

  requiresClarification: boolean;

  cartVerifiedEmpty: boolean;
};
