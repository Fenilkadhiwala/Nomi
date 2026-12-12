import type { GroceryOperation } from "../intent/types";

import { enforcePersonalizationGuard } from "./personalizationGuard";

const GENERIC_PRODUCTS = new Set([
  "bread",
  "milk",
  "egg",
  "rice",
  "pasta",
  "butter",
  "cheese",
  "peanut butter",
  "cream cheese",
  "orange juice",
  "apple juice",
  "mac and cheese",
  "ice cream",
  "potato chips",
  "apple",
  "banana",
  "onion",
  "tomato",
  "potato",
  "carrot",
  "yogurt",
  "coffee",
  "tea",
]);

const ALIASES: Record<string, string> = {
  breads: "bread",
  milks: "milk",
  eggs: "egg",
  rices: "rice",
  pastas: "pasta",
  butters: "butter",
  cheeses: "cheese",
  apples: "apple",
  bananas: "banana",
  onions: "onion",
  tomatoes: "tomato",
  potatoes: "potato",
  carrots: "carrot",
  yogurts: "yogurt",
};

const NUMBER_WORDS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};

function normalize(value: string): string {
  const normalized = value
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[.!]+$/, "");

  return ALIASES[normalized] ?? normalized;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export type RequestPersonalizationInput = {
  originalRequest: string;
  operation: GroceryOperation;
  memoryProcessingFailed: boolean;
  userMemoryCount: number;
};

export function isVerifiedGenericAddition(
  originalRequest: string,
  operation: GroceryOperation,
): boolean {
  if (operation.intent !== "add_item" || !operation.itemHint) {
    return false;
  }

  const hint = normalize(operation.itemHint);

  if (!GENERIC_PRODUCTS.has(hint)) {
    return false;
  }

  const request = normalize(originalRequest);

  // Reject conditional, hypothetical and
  // third-party requests conservatively.

  if (
    /\b(if|unless|except|without|not|never|maybe|instead|for|would|could|should)\b/.test(
      request,
    )
  ) {
    return false;
  }

  const aliases = Object.entries(ALIASES)
    .filter(([, value]) => value === hint)
    .map(([key]) => key);

  const productPattern = [hint, ...aliases].map(escapeRegex).join("|");

  const quantityPattern =
    "(\\d+|one|two|three|four|five|six|seven|eight|nine|ten|a|an)";

  const unitPattern =
    "(?:bags?|bottles?|cartons?|boxes?|packs?|packets?|cans?)";

  const pattern = new RegExp(
    `^(?:please )?add ` +
      `(?:${quantityPattern}\\s+)?` +
      `(?:${unitPattern}\\s+of\\s+)?` +
      `(?:${productPattern})$`,
  );

  const match = request.match(pattern);

  if (!match) {
    return false;
  }

  const rawQuantity = match[1];

  const quantity = !rawQuantity
    ? 1
    : rawQuantity === "a" || rawQuantity === "an"
      ? 1
      : (NUMBER_WORDS[rawQuantity] ?? Number(rawQuantity));

  return (
    Number.isSafeInteger(quantity) &&
    quantity > 0 &&
    operation.quantity === quantity
  );
}

export function enforceRequestPersonalization(
  input: RequestPersonalizationInput,
) {
  const verifiedGenericAddition = isVerifiedGenericAddition(
    input.originalRequest,
    input.operation,
  );

  // A classifier false-negative can be corrected
  // only when the original request independently
  // proves that this is a generic addition.

  const verifiedOperation: GroceryOperation = {
    ...input.operation,
    allowPersonalization: verifiedGenericAddition,
  };

  const decision = enforcePersonalizationGuard({
    operation: verifiedOperation,

    requestedPersonalization: verifiedGenericAddition,

    memoryProcessingFailed: input.memoryProcessingFailed,

    userMemoryCount: input.userMemoryCount,
  });

  return {
    ...decision,

    verifiedGenericAddition,

    classifierPermissionCorrected:
      input.operation.allowPersonalization !== decision.allowPersonalization,
  };
}
