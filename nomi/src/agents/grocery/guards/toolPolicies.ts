import type { GroceryIntent } from "../intent/types";

import type { GroceryToolName, GroceryToolPolicy } from "./types";

export const CART_MUTATION_TOOLS: readonly GroceryToolName[] = [
  "add_to_cart",
  "remove_from_cart",
  "update_cart_quantity",
  "adjust_cart_quantity",
];

export const EXISTING_CART_MODIFICATION_TOOLS: readonly GroceryToolName[] = [
  "remove_from_cart",
  "update_cart_quantity",
  "adjust_cart_quantity",
];

export const GROCERY_TOOL_POLICIES: Record<GroceryIntent, GroceryToolPolicy> = {
  product_inquiry: {
    allowedTools: ["search_products"],

    requiredToolGroups: [["search_products"]],
  },

  add_item: {
    allowedTools: ["search_products", "add_to_cart"],

    requiredToolGroups: [["search_products"], ["add_to_cart"]],
  },

  remove_item: {
    allowedTools: ["display_cart", "remove_from_cart"],

    requiredToolGroups: [["display_cart"], ["remove_from_cart"]],
  },

  change_quantity: {
    allowedTools: [
      "display_cart",
      "update_cart_quantity",
      "adjust_cart_quantity",
    ],

    requiredToolGroups: [
      ["display_cart"],
      ["update_cart_quantity", "adjust_cart_quantity"],
    ],
  },

  view_cart: {
    allowedTools: ["display_cart"],

    requiredToolGroups: [["display_cart"]],
  },

  cart_inquiry: {
    allowedTools: ["display_cart"],

    requiredToolGroups: [["display_cart"]],
  },

  select_product: {
    allowedTools: ["add_to_cart"],

    requiredToolGroups: [["add_to_cart"]],
  },

  clear_cart: {
    allowedTools: ["display_cart", "remove_from_cart"],

    requiredToolGroups: [["display_cart"]],
  },

  other: {
    allowedTools: [],

    requiredToolGroups: [],
  },
};

export function getGroceryToolPolicy(intent: GroceryIntent): GroceryToolPolicy {
  return GROCERY_TOOL_POLICIES[intent];
}

export function isCartMutationTool(toolName: GroceryToolName): boolean {
  return CART_MUTATION_TOOLS.includes(toolName);
}

export function requiresExistingCart(toolName: GroceryToolName): boolean {
  return EXISTING_CART_MODIFICATION_TOOLS.includes(toolName);
}
