import type { GroceryOperation } from "../intent/types";

export type ResolvedCartMutation =
  | {
      type: "remove";
      itemHint: string;
    }
  | {
      type: "set_quantity";
      itemHint: string;
      quantity: number;
    }
  | {
      type: "adjust_quantity";
      itemHint: string;
      quantityChange: number;
    }
  | {
      type: "clear_cart";
    };

export function normalizeCartItemHint(value: string): string {
  const normalized = value.trim().toLowerCase().replace(/\s+/g, " ");

  const aliases: Record<string, string> = {
    breads: "bread",
    milks: "milk",
    eggs: "egg",
    butters: "butter",
    rices: "rice",
    pastas: "pasta",
    apples: "apple",
    bananas: "banana",
    onions: "onion",
    tomatoes: "tomato",
    potatoes: "potato",
    carrots: "carrot",
    oranges: "orange",
  };

  return normalized
    .split(" ")
    .map((word) => aliases[word] ?? word)
    .join(" ");
}

function normalizeRequest(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[.!?]+$/, "");
}

function parseQuantity(value: string): number | null {
  const words: Record<string, number> = {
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

  const quantity = words[value] ?? Number(value);

  return Number.isSafeInteger(quantity) && quantity > 0 ? quantity : null;
}

const QUANTITY_PATTERN =
  "(\\d+|one|two|three|four|five|six|seven|eight|nine|ten)";

function resolveItemHint(
  extractedHint: string,
  operation: GroceryOperation,
): string | null {
  const hint = normalizeCartItemHint(extractedHint);

  if (!hint) {
    return null;
  }

  // Do not accept unresolved references or
  // ambiguous ownership and conditional requests.

  if (
    /\b(and|or|if|unless|except|not|never|without|all|every|my|our|his|her|their|some|any|only|please)\b/.test(
      hint,
    ) ||
    /^(it|this|that|them|these|those|one)$/.test(hint) ||
    /[,;:!?]/.test(hint)
  ) {
    return null;
  }

  // If the classifier extracted an item hint,
  // it must agree with the deterministic resolver.

  if (
    operation.itemHint &&
    normalizeCartItemHint(operation.itemHint) !== hint
  ) {
    return null;
  }

  return hint;
}

export function resolveCartMutationRequest(
  operation: GroceryOperation,
): ResolvedCartMutation | null {
  const request = normalizeRequest(operation.request);

  // ======================================
  // 1. CLEAR CART
  // ======================================

  if (operation.intent === "clear_cart") {
    const valid =
      /^(?:please )?(?:clear|empty) (?:my|our|the) cart$/.test(request) ||
      /^(?:please )?remove (?:all items|everything) from (?:my|our|the) cart$/.test(
        request,
      );

    return valid ? { type: "clear_cart" } : null;
  }

  // ======================================
  // 2. REMOVE ITEM
  // ======================================

  if (operation.intent === "remove_item") {
    const match = request.match(
      /^(?:please )?(?:remove|delete) (.+?)(?: from (?:my|our|the) cart)?$/,
    );

    if (!match) {
      return null;
    }

    // "Remove two eggs" is a quantity adjustment,
    // not authorization to delete the entire entry.

    if (new RegExp(`^${QUANTITY_PATTERN}\\s`).test(match[1])) {
      return null;
    }

    const itemHint = resolveItemHint(match[1], operation);

    return itemHint
      ? {
          type: "remove",
          itemHint,
        }
      : null;
  }

  // ======================================
  // 3. QUANTITY MODIFICATION
  // ======================================

  if (operation.intent !== "change_quantity") {
    return null;
  }

  // Absolute quantity:
  // "Make eggs 3"
  // "Set milk to 2"
  // "Change bread quantity to 4"

  const absolutePatterns = [
    new RegExp(
      `^(?:please )?(?:make|set|change|update) (.+?)(?: quantity)? to ${QUANTITY_PATTERN}$`,
    ),

    new RegExp(`^(?:please )?make (.+?) ${QUANTITY_PATTERN}$`),
  ];

  for (const pattern of absolutePatterns) {
    const match = request.match(pattern);

    if (!match) {
      continue;
    }

    const itemHint = resolveItemHint(match[1], operation);

    const quantity = parseQuantity(match[2]);

    if (!itemHint || quantity === null) {
      return null;
    }

    return {
      type: "set_quantity",
      itemHint,
      quantity,
    };
  }

  // Relative quantity:
  // "Increase milk by 2"
  // "Reduce bread by 1"

  const relativeMatch = request.match(
    new RegExp(
      `^(?:please )?(increase|decrease|reduce) (.+?)(?: quantity)? by ${QUANTITY_PATTERN}$`,
    ),
  );

  if (relativeMatch) {
    const itemHint = resolveItemHint(relativeMatch[2], operation);

    const quantity = parseQuantity(relativeMatch[3]);

    if (!itemHint || quantity === null) {
      return null;
    }

    return {
      type: "adjust_quantity",

      itemHint,

      quantityChange: relativeMatch[1] === "increase" ? quantity : -quantity,
    };
  }

  // "Add two more eggs"
  // "Remove one egg"

  const addMoreMatch = request.match(
    new RegExp(`^(?:please )?add ${QUANTITY_PATTERN} more (.+)$`),
  );

  const removeQuantityMatch = request.match(
    new RegExp(`^(?:please )?remove ${QUANTITY_PATTERN} (.+)$`),
  );

  const match = addMoreMatch ?? removeQuantityMatch;

  if (match) {
    const quantity = parseQuantity(match[1]);

    const itemHint = resolveItemHint(match[2], operation);

    if (!itemHint || quantity === null) {
      return null;
    }

    return {
      type: "adjust_quantity",

      itemHint,

      quantityChange: addMoreMatch ? quantity : -quantity,
    };
  }

  // Unsupported wording must not authorize
  // an unverified database mutation.

  return null;
}
