import {
  normalizeCartItemHint,
  resolveCartMutationRequest,
} from "@/src/agents/grocery/guards/cartMutationRequestResolver";
import { commandText } from "@/src/services/shopping-intent";
import { shopping, ShoppingError } from "@/src/services/order.service";
import { createAgentContext } from "@/src/types/agentContext";
import { requireConversationContext } from "@/src/lib/memory/conversationContext";
import type { State } from "../state";

export function cartEdit(message: string) {
  const text = commandText(message)
    .replace(/^(?:can|could|would) you (.+?)\??$/, "$1")
    .replace(/^please /, "")
    .replace(/\s+/g, " ");
  if (text.includes("?")) return null;
  const request = text
    .replace(/ (?:from|in|to) (?:the |our |my )?(?:group )?cart$/, "")
    .replace(
      /^(set|change|update|increase|decrease|reduce) (?:the )?(?:quantity|qty) of /,
      "$1 ",
    )
    .replace(
      /^(remove|delete|set|change|update|make|reduce|increase|decrease) the /,
      "$1 ",
    );
  for (const intent of ["change_quantity", "remove_item"] as const) {
    const edit = resolveCartMutationRequest({
      intent,
      request,
      allowPersonalization: false,
    });
    if (edit && edit.type !== "clear_cart") return edit;
  }
  return null;
}

function words(name: string) {
  return normalizeCartItemHint(name.replace(/[^\p{L}\p{N}%]+/gu, " "))
    .split(" ")
    .filter(Boolean);
}

export async function cartEditNode(state: State): Promise<Partial<State>> {
  const ctx = createAgentContext(state.groupId, Number(state.senderId));
  const { currentUser, group } = requireConversationContext();
  if (currentUser.id !== ctx.userId || group.id !== ctx.groupId)
    throw Error("Wrong cart context");
  const answer = (lastResponse: string) => ({
    lastResponse,
    pendingOptions: [],
  });
  const edit = cartEdit(state.message);
  if (!edit) return answer("Which cart item should I change?");
  try {
    const { basket, version } = await shopping(ctx);
    const terms = words(edit.itemHint);
    const matches = basket.lines.filter((line) => {
      const tokens = words(line.name);
      return terms.length > 0 && terms.every((term) => tokens.includes(term));
    });
    if (!matches.length)
      return answer(
        "I couldn't find that item in the cart. Try its brand or product name.",
      );
    if (matches.length !== 1)
      return answer(
        "Several cart items match. Please specify the brand or pack size, or edit the item in Cart.",
      );
    const [line] = matches;
    const quantity =
      edit.type === "remove"
        ? 0
        : edit.type === "set_quantity"
          ? edit.quantity
          : line.quantity + edit.quantityChange;
    if (quantity < 0 || quantity > 999)
      return answer(
        "The cart has " +
          line.quantity +
          " × " +
          line.name +
          ". Choose a quantity from 1 to 999 or remove the item.",
      );
    if (quantity === line.quantity)
      return answer(
        "The cart already has " + quantity + " × " + line.name + ".",
      );
    const result = await shopping(ctx, {
      kind: "edit",
      version,
      line: line.id,
      quantity,
    });
    return {
      ...answer(
        quantity
          ? "Updated " +
              line.name +
              " from " +
              line.quantity +
              " to " +
              quantity +
              "."
          : "Removed " + line.name + " from the cart.",
      ),
      cartSnapshot: result.basket,
    };
  } catch (error) {
    if (error instanceof ShoppingError) return answer(error.message);
    throw error;
  }
}
