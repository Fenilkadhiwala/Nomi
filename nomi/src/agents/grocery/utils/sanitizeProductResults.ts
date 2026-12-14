import { z } from "zod";

import type { PendingProduct } from "@/src/lib/graph/state";

// ========================================
// 1. PRODUCT VALIDATION SCHEMA
// ========================================

const sanitizedProductSchema = z.object({
  image_url: z.string().nullish(),
  id: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),

  name: z.string().trim().min(1),

  brand: z.string().trim().nullable().optional(),

  pack_size: z.string().trim().nullable().optional(),

  price_cents: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
});

// ========================================
// 2. SANITIZATION RESULT
// ========================================

export type ProductSanitizationResult = {
  products: PendingProduct[];

  originalCount: number;

  validCount: number;

  invalidCount: number;

  duplicateCount: number;
};

// ========================================
// 3. SANITIZE PRODUCT RESULTS
// ========================================

export function sanitizeProductResults(
  rawProducts: unknown,
): ProductSanitizationResult {
  // The MCP search response must be an array.

  if (!Array.isArray(rawProducts)) {
    throw new Error("Invalid product search response: expected an array.");
  }

  const products: PendingProduct[] = [];

  const seenProductIds = new Set<number>();

  let invalidCount = 0;

  let duplicateCount = 0;

  // ======================================
  // 4. VALIDATE INDIVIDUAL PRODUCTS
  // ======================================

  for (const rawProduct of rawProducts) {
    const parsed = sanitizedProductSchema.safeParse(rawProduct);

    if (!parsed.success) {
      invalidCount++;

      continue;
    }

    const product = parsed.data;

    // ====================================
    // 5. REMOVE DUPLICATE PRODUCTS
    // ====================================

    if (seenProductIds.has(product.id)) {
      duplicateCount++;

      continue;
    }

    seenProductIds.add(product.id);

    // ====================================
    // 6. BUILD ALLOWED PRODUCT STRUCTURE
    // ====================================

    products.push({
      id: product.id,
      ...(product.image_url ? { image_url: product.image_url } : {}),

      name: product.name,

      brand: product.brand || null,

      pack_size: product.pack_size || null,

      price_cents: product.price_cents,
    });
  }

  // ======================================
  // 7. HANDLE COMPLETELY INVALID RESULTS
  // ======================================

  if (rawProducts.length > 0 && products.length === 0) {
    throw new Error("Product search returned no valid product records.");
  }

  // ======================================
  // 8. RETURN SANITIZED RESULTS
  // ======================================

  return {
    products,

    originalCount: rawProducts.length,

    validCount: products.length,

    invalidCount,

    duplicateCount,
  };
}
