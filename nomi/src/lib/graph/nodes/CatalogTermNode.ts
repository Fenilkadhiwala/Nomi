import {
  termKey,
  browseTerm,
  groceryList,
  resolveSplitMembers,
} from "@/src/services/shopping-intent";
import { lookupCatalogTerm } from "@/src/repositories/product.repository";
import { requireConversationContext } from "@/src/lib/memory/conversationContext";
import { formatCatalogResponse } from "@/src/agents/grocery/utils/formatCatalogResponse";
import { standaloneTerm } from "../productChoices";
import type { State } from "../state";

export async function catalogTermNode(state: State): Promise<Partial<State>> {
  const list = groceryList(state.message);
  if (list) {
    const { currentMessageId, group, currentUser } =
      requireConversationContext();
    const { items, plan } = list;
    const exceptions = new Map<string, number[]>();
    if (plan) {
      if ("error" in plan)
        return { pendingOptions: [], lastResponse: plan.error };
      for (const { terms, names } of plan.exceptions) {
        const ids = resolveSplitMembers(names, group.members, currentUser.id);
        for (const term of terms) {
          if (
            !ids ||
            exceptions.has(term) ||
            !items.some((i) => i.itemHint === term)
          )
            return {
              pendingOptions: [],
              lastResponse:
                "No cart change. Please specify the exact exception items and full member names.",
            };
          exceptions.set(term, ids);
        }
      }
    }
    const results = await Promise.all(
      items.map(async (item) => {
        const products = await lookupCatalogTerm(item.itemHint, true);
        return {
          ...item,
          products,
          status: products.length ? ("success" as const) : ("empty" as const),
        };
      }),
    );
    if (!plan && !results.some((r) => r.products.length))
      return { lastResponse: "", pendingOptions: [] };
    const now = Date.now();
    return {
      lastResponse: formatCatalogResponse(results),
      pendingOptions: results
        .map((r, itemIndex) => ({
          ...r,
          itemIndex,
          shared: plan ? true : undefined,
          memberIds: exceptions.get(r.itemHint),
          groupId: state.groupId,
          requestedByUserId: Number(state.senderId),
          sourceMessageId: currentMessageId,
          createdAt: new Date(now).toISOString(),
          expiresAt: new Date(now + 900000).toISOString(),
        }))
        .filter((r) => r.products.length),
    };
  }
  const search = browseTerm(state.message);
  const itemHint = search ?? termKey(standaloneTerm(state.message) ?? "");
  if (!itemHint) return { lastResponse: "" };
  const products = await lookupCatalogTerm(itemHint, true);
  if (!products.length) {
    // Unknown standalone words still need target classification. Explicit searches
    // must finish here so a miss cannot resume the previous cart operation.
    if (!search) return { lastResponse: "" };
    return {
      pendingOptions: [],
      lastResponse: formatCatalogResponse([
        { itemHint, products: [], status: "empty" },
      ]),
    };
  }
  const { currentMessageId } = requireConversationContext();
  const now = Date.now();
  return {
    lastResponse: formatCatalogResponse([
      { itemHint, products, status: "success" },
    ]),
    pendingOptions: [
      {
        itemIndex: 0,
        itemHint,
        products,
        quantity: 1,
        requestedByUserId: Number(state.senderId),
        groupId: state.groupId,
        sourceMessageId: currentMessageId,
        purpose: "purchase",
        createdAt: new Date(now).toISOString(),
        expiresAt: new Date(now + 900000).toISOString(),
      },
    ],
  };
}
