export const GROCERY_INTENTS = [
  "product_inquiry",
  "add_item",
  "remove_item",
  "change_quantity",
  "view_cart",
  "cart_inquiry",
  "select_product",
  "clear_cart",
  "other",
] as const;

export type GroceryIntent = (typeof GROCERY_INTENTS)[number];

export type GroceryClassificationSource = "deterministic" | "llm" | "fallback";

export type GroceryOperation = {
  intent: GroceryIntent;

  request: string;

  allowPersonalization: boolean;

  // Original product requested by the user.
  // Never rewritten using saved preferences.
  itemHint?: string | null;

  // Number of product packages or units requested.
  quantity?: number | null;
};

export type GroceryIntentClassification = {
  operations: GroceryOperation[];

  requiresClarification: boolean;

  clarificationQuestion: string | null;

  source: GroceryClassificationSource;
};
