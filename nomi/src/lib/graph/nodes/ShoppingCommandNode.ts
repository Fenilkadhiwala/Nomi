import { planAdd } from "@/src/services/plan-add";
import { pool } from "@/src/lib/db/pool";
import { lookupCatalogTerm } from "@/src/repositories/product.repository";
import { requireConversationContext } from "@/src/lib/memory/conversationContext";
import { resolvePreference } from "@/src/lib/memory/preferences/preferenceResolver";
import { shopping, ShoppingError } from "@/src/services/order.service";
import { normalizeCartItemHint } from "@/src/agents/grocery/guards/cartMutationRequestResolver";
import {
  commonRemoval,
  clearCartRequest,
  learnedPick,
  consentRequest,
} from "@/src/services/shopping-intent";

import { createAgentContext } from "@/src/types/agentContext";
import type { State, PendingProductGroup } from "../state";

export async function shoppingCommandNode(
  state: State,
): Promise<Partial<State>> {
  const ctx = createAgentContext(state.groupId, Number(state.senderId));
  const { currentUser, group, currentMessageId, userMemories } =
    requireConversationContext();
  if (currentUser.id !== ctx.userId || group.id !== ctx.groupId)
    throw Error("Wrong shopping context");
  const pendingOptions: PendingProductGroup[] = [];
  const notices: string[] = [];
  try {
    if (clearCartRequest(state.message)) {
      const { version, basket } = await shopping(ctx);
      if (!basket.lines.length)
        return {
          pendingOptions,
          lastResponse: "The group cart is already empty.",
        };
      const result = await shopping(ctx, { kind: "clear", version });
      return {
        pendingOptions,
        lastResponse: result.basket.lines.length
          ? "The cart could not be cleared."
          : "Cleared the entire group cart. It is empty.",
      };
    }
    const removal = commonRemoval(state.message);
    if (removal) {
      const { version, basket } = await shopping(ctx);
      const tokens = (value: string) =>
        normalizeCartItemHint(
          value.toLowerCase().replace(/[^\p{L}\p{N}%]+/gu, " "),
        )
          .split(" ")
          .filter(Boolean);
      const words = tokens(removal);
      const matches = basket.lines.filter(
        (line) =>
          line.shared &&
          !line.memberIds &&
          words.length &&
          words.every((word) => tokens(line.name).includes(word)),
      );
      if (matches.length !== 1)
        return {
          pendingOptions,
          lastResponse: matches.length
            ? "Several common items match. Ask for the brand or pack size."
            : "No matching item shared with everyone was found.",
        };
      const [line] = matches;
      await shopping(ctx, {
        kind: "edit",
        version,
        line: line.id,
        quantity: 0,
        shared: false,
      });
      return {
        pendingOptions,
        lastResponse: "Removed common item " + line.name + " from the cart.",
      };
    }
    if (state.repeat && !state.repeat.items.length)
      return {
        pendingOptions,
        clarification: true,
        lastResponse: "Which product from that message should I add?",
      };
    const request = state.repeat ? undefined : consentRequest(state.message);
    const limits = request?.terms;
    if (limits && (limits.cap ?? 0) < 0)
      return {
        pendingOptions,
        clarification: true,
        lastResponse: "Choose a positive maximum price.",
      };
    const command = state.repeat
      ? {
          items: state.repeat.items,
          shared: state.repeat.shared,
          memberIds: state.repeat.memberIds,
        }
      : await planAdd(
          request?.text ?? state.message,
          group.members,
          ctx.userId,
        );
    if (!command && request)
      return {
        pendingOptions,
        clarification: true,
        lastResponse:
          "Please send the item and maximum separately, like add milk under $4.",
      };
    if (!command) return { lastResponse: "", pendingOptions };
    if ("error" in command)
      return { lastResponse: command.error, pendingOptions };
    const items: {
      itemHint: string;
      quantity: number;
      shared?: boolean;
      memberIds?: number[];
    }[] = command.items;
    const lookups = new Map<string, ReturnType<typeof lookupCatalogTerm>>();
    const resolved = [];
    for (let start = 0; start < items.length; start += 4) {
      const batch = await Promise.all(
        items.slice(start, start + 4).map(async (item, index) => {
          const itemIndex = start + index;
          const { itemHint, shared = command.shared } = item;
          const lookup = (term: string) => {
            const existing = lookups.get(term);
            if (existing) return existing;
            const search = lookupCatalogTerm(term, true);
            lookups.set(term, search);
            return search;
          };
          const preference = resolvePreference({
            itemHint,
            userMemories,
            allowPersonalization:
              !state.repeat && !shared && !itemHint.includes(" "),
          });
          const term =
            limits?.rule === "lactose-free" && !/lactose/i.test(itemHint)
              ? "lactose free " + itemHint
              : preference.resolvedItemHint.toLowerCase();
          const selected =
            state.repeat?.pick ??
            state.repeat?.picks?.find((p) => p.item_index === itemIndex);
          let products: PendingProductGroup["products"] = selected
            ? [{ ...selected, brand: null }]
            : await lookup(term);
          if (limits?.rule === "lactose-free")
            products = products.filter((p) =>
              /\blactose[ -]free\b/i.test(p.name),
            );

          return { term, products, preference };
        }),
      );
      resolved.push(...batch);
    }
    // Only independent reads run in parallel. Commit in original item order.
    for (const [itemIndex, item] of items.entries()) {
      const {
        itemHint,
        quantity,
        shared = command.shared,
        memberIds = command.memberIds,
      } = item;
      const suffix = memberIds
        ? " · " +
          group.members
            .filter((m) => memberIds.includes(m.id))
            .map((m) => m.name)
            .join(", ")
        : shared
          ? " · Everyone"
          : "";

      const { products, term, preference } = resolved[itemIndex];
      if (!products.length) {
        notices.push(
          "No exact matches for " + term + ". Try a shorter product name.",
        );
        continue;
      }
      let preferred: number | undefined;
      if (!preference.preferenceApplied && !memberIds && products.length > 1) {
        const { rows } = await pool.query(
          `SELECT user_id,product_id FROM public.nomi_product_picks WHERE group_id=$1 AND term=$2 AND picked_at>now()-interval '90 days' AND user_id=ANY($3::int[]) ORDER BY id DESC LIMIT 100`,
          [ctx.groupId, itemHint, group.members.map((m) => m.id)],
        );
        preferred = learnedPick(rows, ctx.userId, shared);
      }
      const product =
        "approximate" in products[0]
          ? undefined
          : products.length === 1
            ? products[0]
            : products.find((p) => p.id === preferred);
      if (product) {
        if (
          state.repeat &&
          (await shopping(ctx)).basket.lines.some(
            (line) =>
              line.owner === ctx.userId && line.productId === product.id,
          )
        ) {
          notices.push(
            "Already in your cart: **" +
              [product.brand, product.name].filter(Boolean).join(" ") +
              ".",
          );
          continue;
        }
        await shopping(ctx, {
          kind: "add",
          product: product.id,
          limits,
          unit: product.price_cents,
          quantity,
          shared,
          memberIds,
        });
        notices.push(
          "Added " +
            quantity +
            " × **" +
            [product.brand, product.name].filter(Boolean).join(" ") +
            "**" +
            (preferred ? " (usual pick)" : "") +
            suffix +
            ".",
        );
      } else {
        pendingOptions.push({
          itemIndex,
          limits,
          itemHint,
          quantity,
          products,
          shared,
          memberIds,
          requestedByUserId: ctx.userId,
          groupId: ctx.groupId,
          sourceMessageId: currentMessageId,
          purpose: "purchase",
          createdAt: new Date().toISOString(),
          expiresAt: new Date(Date.now() + 900000).toISOString(),
        });
      }
    }
    if (pendingOptions.length)
      notices.push(
        "Choose " +
          (pendingOptions.length === 1 ? "a product" : "one per item") +
          ".",
      );
  } catch (error) {
    if (!(error instanceof ShoppingError)) throw error;
    notices.push(error.message);
  }
  return { pendingOptions, lastResponse: notices.join("\n\n") };
}
