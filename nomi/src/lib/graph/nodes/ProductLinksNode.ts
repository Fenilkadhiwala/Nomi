import { productLinks } from "@/src/services/product-links";
import { searchProducts } from "@/src/services/product.service";
import { requireConversationContext } from "@/src/lib/memory/conversationContext";
import {
  formatCatalogResponse,
  type CatalogSearchResult,
} from "@/src/agents/grocery/utils/formatCatalogResponse";
import type { State } from "../state";
export async function productLinksNode(state: State): Promise<Partial<State>> {
  const { currentMessageId } = requireConversationContext();
  const results: CatalogSearchResult[] = [];
  for (const label of productLinks(state.message)) {
    const matches = label ? await searchProducts(label) : [];
    results.push({
      itemHint: label || "this link",
      status: matches.length ? "success" : "empty",
      products: matches.map(
        ({ id, brand, name, price_cents, pack_size, image_url }) => ({
          id,
          brand,
          name,
          price_cents,
          pack_size,
          image_url,
        }),
      ),
    });
  }
  return {
    lastResponse:
      "These are possible Nomi catalog matches. Check the size and price before adding. If a link has no match, send the item name.\n\n" +
      formatCatalogResponse(results),
    pendingOptions: results.flatMap(({ itemHint, products }, itemIndex) =>
      products.length
        ? [
            {
              itemHint,
              itemIndex,
              shared: /\bcommon\b/i.test(state.message),
              products,
              quantity: 1,
              requestedByUserId: Number(state.senderId),
              groupId: state.groupId,
              sourceMessageId: currentMessageId,
              purpose: "purchase" as const,
              createdAt: new Date().toISOString(),
              expiresAt: new Date(Date.now() + 900000).toISOString(),
            },
          ]
        : [],
    ),
  };
}
