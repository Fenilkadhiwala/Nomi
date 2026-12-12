import type { UserMemoryContext } from "../user/types";

import type { PreferenceMatch } from "./types";

const SUPPORTED_CATEGORIES = new Set([
  "product_preference",
  "brand_preference",
]);

const SUPPORTED_KEY_SUFFIXES = new Set([
  "preference",
  "brand",
  "product",
  "type",
]);

const ITEM_ALIASES: Record<string, string> = {
  milks: "milk",
  breads: "bread",
  eggs: "egg",
  apples: "apple",
  bananas: "banana",
  oranges: "orange",
  tomatoes: "tomato",
  potatoes: "potato",
  onions: "onion",
  carrots: "carrot",
  cucumbers: "cucumber",
  yogurts: "yogurt",
  cheeses: "cheese",
  butters: "butter",
  juices: "juice",
  rices: "rice",
  pastas: "pasta",
};

export function normalizeItemHint(value: string): string {
  const normalized = value
    .toLowerCase()
    .trim()
    .replace(/[._-]+/g, " ")
    .replace(/[^a-z0-9\s]/g, "")
    .replace(/\s+/g, " ")
    .trim();

  return normalized
    .split(" ")
    .map((word) => ITEM_ALIASES[word] ?? word)
    .join(" ");
}

export function extractItemFromMemoryKey(memoryKey: string): string | null {
  const parts = memoryKey.toLowerCase().trim().split(".");

  if (parts.length !== 2) {
    return null;
  }

  const [item, suffix] = parts;

  if (!SUPPORTED_KEY_SUFFIXES.has(suffix)) {
    return null;
  }

  return normalizeItemHint(item) || null;
}

export function findMatchingPreferences(
  itemHint: string,
  memories: UserMemoryContext[],
): PreferenceMatch[] {
  const normalizedItem = normalizeItemHint(itemHint);

  if (!normalizedItem) {
    return [];
  }

  const matches: PreferenceMatch[] = [];

  for (const memory of memories) {
    // Only product and brand preferences
    // are supported in this checkpoint.

    if (!SUPPORTED_CATEGORIES.has(memory.category)) {
      continue;
    }

    // Behavioral learning is not implemented yet.

    if (memory.source !== "explicit") {
      continue;
    }

    if (
      !Number.isFinite(Number(memory.confidence)) ||
      Number(memory.confidence) < 0.9
    ) {
      continue;
    }

    if (!memory.value.trim()) {
      continue;
    }

    const memoryItem = extractItemFromMemoryKey(memory.key);

    if (!memoryItem) {
      continue;
    }

    // Require an exact normalized item match.
    // Never use partial substring matching.

    if (normalizedItem !== memoryItem) {
      continue;
    }

    matches.push({
      memory,
      matchedItem: memoryItem,
    });
  }

  return matches;
}
