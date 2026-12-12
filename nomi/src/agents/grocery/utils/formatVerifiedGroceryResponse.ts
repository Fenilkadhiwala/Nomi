import type { PendingProduct } from "@/src/lib/graph/state";

import type { VerifiedCartSnapshot } from "../guards/executionEvidenceStore";

export type VerifiedGroceryOutcome =
  | {
      status: "added";
      product: PendingProduct;
      quantity: number;
    }
  | {
      status: "removed";
      productName: string;
    }
  | {
      status: "quantity_updated";
      productName: string;
      quantity: number;
    }
  | {
      status: "awaiting_selection";
      itemHint: string;
      quantity: number;
      products: PendingProduct[];
    }
  | {
      status: "catalog";
      itemHint: string;
      products: PendingProduct[];
    }
  | {
      status: "cart";
      cart: VerifiedCartSnapshot;
    }
  | {
      status: "cart_cleared";
    }
  | {
      status: "not_found";
      itemHint: string;
    }
  | {
      status: "clarification";
      message: string;
    }
  | {
      status: "failed";
      message: string;
    }
  | {
      status: "unknown";
      message: string;
    };

const currency = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});

function safeText(value: string): string {
  return value
    .replace(/[\r\n]+/g, " ")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/[\\`*_{}\[\]()#+!|~]/g, "\\$&");
}

function formatProduct(product: PendingProduct): string {
  const name = safeText(product.name);

  const pack = product.pack_size ? ` (${safeText(product.pack_size)})` : "";

  return `**${name}**${pack} — ` + currency.format(product.price_cents / 100);
}

export function formatVerifiedGroceryResponse(
  outcomes: VerifiedGroceryOutcome[],
): string {
  if (!outcomes.length) {
    return "I couldn't complete a grocery operation. Could you clarify your request?";
  }

  return outcomes
    .map((outcome) => {
      switch (outcome.status) {
        case "added":
          return (
            `Added **${outcome.quantity} × ` +
            `${safeText(outcome.product.name)}** ` +
            `to the cart.`
          );

        case "removed":
          return (
            `Removed **${safeText(outcome.productName)}** ` + `from the cart.`
          );

        case "quantity_updated":
          return (
            `Updated **${safeText(outcome.productName)}** ` +
            `to quantity **${outcome.quantity}**.`
          );

        case "awaiting_selection":
          return [
            `Which ${safeText(outcome.itemHint)} would you like?`,
            "",
            ...outcome.products.map(
              (product, index) => `${index + 1}. ${formatProduct(product)}`,
            ),
            "",
            `Requested quantity: ${outcome.quantity}`,
          ].join("\n");

        case "catalog":
          if (!outcome.products.length) {
            return (
              `I couldn't find matching products for ` +
              `**${safeText(outcome.itemHint)}**.`
            );
          }

          return [
            `Here are the options for **${safeText(outcome.itemHint)}**:`,
            "",
            ...outcome.products.map(
              (product, index) => `${index + 1}. ${formatProduct(product)}`,
            ),
          ].join("\n");

        case "cart":
          if (!outcome.cart.items.length) {
            return "Your group cart is empty.";
          }

          return [
            "**Current group cart**",
            "",
            ...outcome.cart.items.map(
              (item) =>
                `- ${safeText(item.name)} × ${item.quantity} — ` +
                currency.format((item.price_cents * item.quantity) / 100),
            ),
            "",
            `**Subtotal: ${currency.format(
              outcome.cart.subtotalCents / 100,
            )}**`,
          ].join("\n");

        case "cart_cleared":
          return "The group cart has been cleared.";

        case "not_found":
          return (
            `I couldn't find matching products for ` +
            `**${safeText(outcome.itemHint)}**. ` +
            `Nothing was added for this item.`
          );

        case "clarification":
        case "failed":
        case "unknown":
          return safeText(outcome.message);
      }
    })
    .join("\n\n");
}
