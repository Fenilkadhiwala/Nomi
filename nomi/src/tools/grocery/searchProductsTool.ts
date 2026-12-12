import { tool } from "@langchain/core/tools";

import { z } from "zod";

import { GroceryMCPClient } from "../../mcp/grocery/GroceryMCPClient";

import type { UserMemoryContext } from "@/src/lib/memory/user/types";

import { resolvePreference } from "@/src/lib/memory/preferences/preferenceResolver";

import { sanitizeProductResults } from "@/src/agents/grocery/utils/sanitizeProductResults";

export function createSearchProductsTool(
  groceryClient: GroceryMCPClient,

  userMemories: UserMemoryContext[],
) {
  return tool(
    async ({ itemHint, quantity, allowPersonalization }) => {
      // ========================================
      // 1. RESOLVE PERSONAL PREFERENCE
      // ========================================

      const resolution = resolvePreference({
        itemHint,

        userMemories,

        allowPersonalization,
      });

      if (process.env.NODE_ENV === "development") {
        console.log("PREFERENCE RESOLUTION:", {
          allowPersonalization,

          source: resolution.source,

          preferenceApplied: resolution.preferenceApplied,

          quantity,
        });
      }

      // ========================================
      // 2. SEARCH PRODUCT CATALOG
      // ========================================

      const rawProducts = await groceryClient.searchProducts(
        resolution.resolvedItemHint,
      );

      // ========================================
      // 3. VALIDATE AND SANITIZE PRODUCTS
      // ========================================

      const sanitized = sanitizeProductResults(rawProducts);

      if (process.env.NODE_ENV === "development") {
        console.log("PRODUCT SANITIZATION:", {
          originalCount: sanitized.originalCount,

          validCount: sanitized.validCount,

          invalidCount: sanitized.invalidCount,

          duplicateCount: sanitized.duplicateCount,
        });
      }

      // ========================================
      // 4. RETURN CLEAN SEARCH RESULTS
      // ========================================

      return JSON.stringify({
        originalItemHint: resolution.originalItemHint,

        resolvedItemHint: resolution.resolvedItemHint,

        quantity,

        preferenceApplied: resolution.preferenceApplied,

        preferenceSource: resolution.source,

        products: sanitized.products,
      });
    },

    {
      name: "search_products",

      description: `
Search the Nomi grocery catalog for products.

This tool can apply the authenticated user's
saved grocery preferences.

PERSONALIZATION RULES:

- Enable personalization for generic grocery
  addition requests such as "add milk" or
  "add two breads".

- Disable personalization when the user explicitly
  specifies a brand, product type, flavor,
  package size or other product requirement.

- Disable personalization when the user wants
  to browse or compare available products.

- Disable personalization when purchasing
  explicitly for another person.

- Pass the original requested grocery item.

- Do not replace the requested item with a
  preference inferred from conversation history.

- The preference resolver handles saved
  personal preferences internally.

- Preserve the requested quantity.

- Search results must be checked before adding
  any product to the cart.

- A saved preference does not guarantee that
  the preferred product is available.

PRODUCT RESULT RULES:

- Products contain validated catalog information.

- Preserve actual product names, brands,
  package sizes and prices.

- Product IDs are for internal operations only.

- Never display internal product IDs.

- Never display preference resolution metadata.

- Never display the resolved search query.

- Do not invent additional product information.

- An empty products array means no matching
  products were returned by the catalog search.

- A search error is not proof that a product
  is unavailable.
      `.trim(),

      schema: z.object({
        itemHint: z
          .string()
          .trim()
          .min(1)
          .describe(
            "The original grocery item requested by the user, including any explicit product requirements",
          ),

        quantity: z
          .number()
          .int()
          .positive()
          .default(1)
          .describe("The requested quantity of the grocery item"),

        allowPersonalization: z
          .boolean()
          .describe(
            "True for generic grocery additions. False for explicit product requests, purchases for another person, or catalog browsing.",
          ),
      }),
    },
  );
}
