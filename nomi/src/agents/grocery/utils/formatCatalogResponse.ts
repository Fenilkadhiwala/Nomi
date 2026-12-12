import type { PendingProduct } from "@/src/lib/graph/state";

export type CatalogSearchResult = {
  itemHint: string;

  status: "success" | "empty" | "error";

  products: PendingProduct[];
};

const priceFormatter = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});

// ========================================
// FORMAT SAFE MARKDOWN TEXT
// ========================================

function escapeMarkdown(value: string): string {
  return value
    .replace(/[\r\n]+/g, " ")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/[\\`*_{}\[\]()#+!|~]/g, "\\$&")
    .trim();
}

// ========================================
// FORMAT PRODUCT NAME
// ========================================

function formatProductName(product: PendingProduct): string {
  const name = product.name.trim();

  const brand = product.brand?.trim();

  if (!brand) {
    return escapeMarkdown(name);
  }

  // Avoid repeating the brand when it is
  // already included in the product name.

  const normalizedName = name.toLowerCase();

  const normalizedBrand = brand.toLowerCase();

  if (
    normalizedName === normalizedBrand ||
    normalizedName.startsWith(`${normalizedBrand} `)
  ) {
    return escapeMarkdown(name);
  }

  return escapeMarkdown(`${brand} ${name}`);
}

// ========================================
// FORMAT INDIVIDUAL PRODUCT
// ========================================

function formatProduct(product: PendingProduct, index: number): string {
  const name = formatProductName(product);

  const packSize = product.pack_size
    ? ` (${escapeMarkdown(product.pack_size)})`
    : "";

  const price = priceFormatter.format(product.price_cents / 100);

  return `${index + 1}. **${name}**${packSize} — ${price}`;
}

// ========================================
// FORMAT COMPLETE CATALOG RESPONSE
// ========================================

export function formatCatalogResponse(results: CatalogSearchResult[]): string {
  if (!results.length) {
    return "I couldn't identify a product to search for.";
  }

  const sections = results.map((result) => {
    const itemHint = escapeMarkdown(result.itemHint);

    // Search failed.

    if (result.status === "error") {
      return `I couldn't complete the search for **${itemHint}**. Please try again.`;
    }

    // No matching products.

    if (result.status === "empty" || result.products.length === 0) {
      return `I couldn't find any matching products for **${itemHint}** in the catalog.`;
    }

    // Matching products found.

    const products = result.products.map((product, index) =>
      formatProduct(product, index),
    );

    return [
      `Here are the matching options for **${itemHint}**:`,
      "",
      ...products,
    ].join("\n");
  });

  return sections.join("\n\n");
}
