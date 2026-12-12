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

  const seenItems = new Set<string>();

  for (const operation of classification.operations) {
    const itemHint = operation.itemHint!.trim();

    const normalizedItem = itemHint.toLowerCase().replace(/\s+/g, " ");

    if (seenItems.has(normalizedItem)) {
      continue;
    }

    seenItems.add(normalizedItem);

    if (process.env.NODE_ENV === "development") {
      console.log("DETERMINISTIC CATALOG SEARCH:", {
        allowPersonalization: false,
      });
    }

    try {
      // Direct MCP search.
      //
      // No preference resolver.
      // No user memories.
      // No LLM tool selection.

      const rawProducts = await client.searchProducts(itemHint);

      const sanitized = sanitizeProductResults(rawProducts);

      results.push({
        itemHint,

        status: sanitized.products.length ? "success" : "empty",

        products: sanitized.products,
      });

      if (process.env.NODE_ENV === "development") {
        console.log("CATALOG SEARCH RESULT:", {
          productCount: sanitized.validCount,

          invalidCount: sanitized.invalidCount,

          duplicateCount: sanitized.duplicateCount,
        });
      }
    } catch (error) {
      console.error(
        "Deterministic catalog search failed:",
        error instanceof Error ? error.name : "Unknown error",
      );

      // Continue processing other requested
      // products even if one search fails.

      results.push({
        itemHint,

        status: "error",

        products: [],
      });
    }
  }

  return {
    response: formatCatalogResponse(results),

    results,

    responseMode: "deterministic",
  };
}
