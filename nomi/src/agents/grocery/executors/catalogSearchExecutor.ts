import type { GroceryIntentClassification } from "../intent/types";

import { sanitizeProductResults } from "../utils/sanitizeProductResults";

import {
  formatCatalogResponse,
  type CatalogSearchResult,
} from "../utils/formatCatalogResponse";

// ========================================
// CATALOG CLIENT CONTRACT
// ========================================

// Only catalog search access is required.
// No cart tools are exposed to this executor.

export type CatalogSearchClient = {
  searchProducts(itemHint: string): Promise<unknown>;
};

// ========================================
// EXECUTION RESULT
// ========================================

export type CatalogExecutionResult = {
  response: string;

  results: CatalogSearchResult[];

  responseMode: "deterministic";
};

// ========================================
// CHECK EXECUTION ELIGIBILITY
// ========================================

export function canExecuteCatalogSearch(
  classification: GroceryIntentClassification,
): boolean {
  if (classification.requiresClarification) {
    return false;
  }

  if (classification.source === "fallback") {
    return false;
  }

  if (!classification.operations.length) {
    return false;
  }

  return classification.operations.every(
    (operation) =>
      operation.intent === "product_inquiry" &&
      typeof operation.itemHint === "string" &&
      operation.itemHint.trim().length > 0 &&
      operation.quantity === null,
  );
}

// ========================================
// EXECUTE DETERMINISTIC CATALOG SEARCH
// ========================================

export async function executeCatalogSearch(
  classification: GroceryIntentClassification,

  client: CatalogSearchClient,
): Promise<CatalogExecutionResult> {
  if (!canExecuteCatalogSearch(classification)) {
    throw new Error(
      "Classification is not eligible for catalog-only execution.",
    );
  }

  const results: CatalogSearchResult[] = [];

  // Avoid repeating identical catalog searches.

  const terms: string[] = [];
  const seenItems = new Set<string>();

  for (const operation of classification.operations) {
    const itemHint = operation.itemHint!.trim();

    const normalizedItem = itemHint.toLowerCase().replace(/\s+/g, " ");

    if (seenItems.has(normalizedItem)) {
      continue;
    }

    seenItems.add(normalizedItem);

    terms.push(itemHint);
  }
  for (let start = 0; start < terms.length; start += 4) {
    const batch = await Promise.all(
      terms
        .slice(start, start + 4)
        .map(async (itemHint): Promise<CatalogSearchResult> => {
          try {
            const { products } = sanitizeProductResults(
              await client.searchProducts(itemHint),
            );
            return {
              itemHint,
              status: products.length ? "success" : "empty",
              products,
            };
          } catch {
            return { itemHint, status: "error", products: [] };
          }
        }),
    );
    results.push(...batch);
  }
  return {
    response: formatCatalogResponse(results),

    results,

    responseMode: "deterministic",
  };
}
