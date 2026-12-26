import { resolveCartMutationRequest } from "@/src/agents/grocery/guards/cartMutationRequestResolver";
import { commandText } from "@/src/services/shopping-intent";
import { shopping, ShoppingError } from "@/src/services/order.service";
import { createAgentContext } from "@/src/types/agentContext";
import { cartMatches, productWords } from "@/src/services/matching";
import type { Line } from "@/src/services/expense.service";
import {
  getConversationContext,
  requireConversationContext,
} from "@/src/lib/memory/conversationContext";
import type { State } from "../state";

export function cartEdit(message: string) {
  const text = commandText(message)
    .replace(/^(?:can|could|would) you (.+?)\??$/, "$1")
    .replace(/^please /, "")
    .replace(
      /^(?:actually|no|sorry)[, ]+(\d+)(?:x)?(?: instead)?$/,
      "make it $1",
    )
    .replace(/^(?:actually|no|sorry)[, ]+/, "")
    .replace(
      /^(make|change|update|set) (.+?) (\d+)(?:x)? instead$/,
      "make $2 $3",
    )
    .replace(/^(make|set|change|update) (.+?) (\d+)\s*[x×]$/, "make $2 $3")
    .replace(
      /^(make|set|change|update|remove|delete|increase|reduce|decrease) (?:it|them|that|this|those|these)(?: one)?(?= (?:to |by )?\d+$|$)/,
      "$1 cart reference",
    )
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

export const cartTools = { shopping };

function scopedMemory(state: State) {
  const m = state.cartMemory;
  return m &&
    m.user === Number(state.senderId) &&
    m.group === state.groupId &&
    m.expires > Date.now()
    ? m
    : null;
}

export function isEditConfirmation(message: string) {
  return /^(yes|yep|yeah|sure|go ahead|do it|okay|ok)$/.test(
    commandText(message),
  );
}

export function resumeEdit(state: State) {
  const m = scopedMemory(state);
  const context = getConversationContext();
  if (
    !m?.pending ||
    !context ||
    context.group.id !== m.group ||
    context.currentUser.id !== m.user
  )
    return null;
  const history = context.conversationHistory ?? [];
  const reply = context.currentQuote
    ? history.find((r) => String(r.id) === context.currentQuote?.id)
    : history.at(-1);
  const source =
    context.currentQuote?.replyToId ??
    (reply?.role === "assistant" ? reply.replyToId : undefined);
  if (!source || source !== Number(m.turn)) return null;
  const text = commandText(state.message);
  if (/^(no|nope|cancel|never mind|no thanks)$/.test(text))
    return { cancel: true };
  if (isEditConfirmation(text))
    return { index: m.targets.length === 1 ? 0 : -1 };
  const order = /^(?:the )?(first|second|third|last)(?: one)?$/.exec(text);
  if (order)
    return {
      index:
        order[1] === "last"
          ? m.targets.length - 1
          : ["first", "second", "third"].indexOf(order[1]),
    };
  if (m.targets.length > 1) {
    const terms = productWords(text.replace(/^the | one$/g, ""));
    const choices = m.targets.filter(
      (t) =>
        terms.length && terms.every((w) => productWords(t.name).includes(w)),
    );
    if (choices.length === 1) return { index: m.targets.indexOf(choices[0]) };
  }
  return null;
}

// A quote takes precedence over implicit focus. Never infer a target from
// another member's unquoted history or silently break ties.
function referencedLines(lines: Line[], state: State) {
  const c = requireConversationContext();
  const m = scopedMemory(state);
  const match = (text: string) => {
    const parsed = cartEdit(text);
    if (parsed) return cartMatches(lines, parsed.itemHint);
    const hint = commandText(text)
      .replace(
        /^(?:can you |please )?(?:add|buy|get|grab|pick up) (?:\d+ )?/,
        "",
      )
      .replace(/ (?:to (?:the |our )?cart|for (?:me|everyone)|in common)$/, "");
    return cartMatches(lines, hint);
  };
  if (c.currentQuote) {
    if (m && c.currentQuote.replyToId === Number(m.turn))
      return lines.filter((l) => m.targets.some((t) => t.id === l.id));
    return match(c.currentQuote.content);
  }
  for (const row of [...(c.conversationHistory ?? [])].reverse()) {
    if (m && Number(row.id) <= Number(m.turn)) break;
    if (
      row.role !== "user" ||
      Number(row.senderId) !== c.currentUser.id ||
      !/\b(add|buy|get|cart|quantity|make|set|change|update)\b/i.test(
        row.content,
      )
    )
      continue;
    if (cartEdit(row.content)?.itemHint === "cart reference") continue;
    const found = match(row.content);
    if (found.length) return found;
    if (
      /^(add|buy|get) /i.test(commandText(row.content)) ||
      cartEdit(row.content)
    )
      return [];
  }
  return lines.filter((l) => m?.targets.some((t) => t.id === l.id));
}

export async function cartEditNode(state: State): Promise<Partial<State>> {
  const ctx = createAgentContext(state.groupId, Number(state.senderId));
  const { currentUser, group } = requireConversationContext();
  if (currentUser.id !== ctx.userId || group.id !== ctx.groupId)
    throw Error("Wrong cart context");
  const answer = (lastResponse: string) => ({
    lastResponse,
    pendingOptions: [],
    cartMemory: null,
    splitChoice: null,
  });
  const edit = cartEdit(state.message);
  const resume = resumeEdit(state);
  const prior = scopedMemory(state);
  if (resume?.cancel) return answer("Cart edit cancelled. No changes.");
  if (!edit && !resume) return answer("Which cart item should I change?");
  try {
    const { basket, version } = await cartTools.shopping(ctx);
    const reference = edit?.itemHint === "cart reference";
    if (
      (resume ||
        (reference &&
          prior?.pending &&
          !requireConversationContext().currentQuote)) &&
      prior?.version !== version
    )
      return answer(
        "The cart changed since that proposal. Please specify the item and quantity again.",
      );
    const target = prior?.targets[resume?.index ?? -1];
    if (resume && !target)
      return {
        ...answer(
          "Choose one item: " +
            prior!.targets.map((t) => t.name + " → " + t.quantity).join(", "),
        ),
        cartMemory: {
          ...prior!,
          turn: Number(requireConversationContext().currentMessageId),
        },
      };
    const matches = target
      ? basket.lines.filter((l) => l.id === target.id)
      : reference
        ? referencedLines(basket.lines, state)
        : cartMatches(basket.lines, edit!.itemHint);
    if (!matches.length)
      return answer("No matching cart item. Which item did you mean?");
    const targets = matches.map((line) => ({
      id: line.id,
      name: line.name,
      quantity: target
        ? target.quantity
        : !edit || edit.type === "remove"
          ? 0
          : edit.type === "set_quantity"
            ? edit.quantity
            : line.quantity + edit.quantityChange,
    }));
    if (targets.some((t) => t.quantity < 0 || t.quantity > 999))
      return answer("Invalid quantity. Choose 1 to 999 or remove the item.");
    const [line] = matches;
    const [{ quantity }] = targets;
    const memory = {
      user: ctx.userId,
      group: ctx.groupId,
      version,
      turn: Number(requireConversationContext().currentMessageId),
      expires: Date.now() + 900000,
      targets,
      pending: false,
    };
    const fuzzy =
      edit &&
      !reference &&
      !productWords(edit.itemHint).every((w) =>
        productWords(line.name).includes(w),
      );
    if (matches.length > 1 || fuzzy) {
      const options = matches
        .map((l, i) => l.name + " → " + targets[i].quantity)
        .join(", ");
      return {
        ...answer(
          "No change yet. " +
            (matches.length > 1
              ? "Several items match. Which item? "
              : "Confirm this change? ") +
            options,
        ),
        cartMemory: { ...memory, pending: true },
      };
    }
    if (quantity === line.quantity)
      return {
        ...answer("The cart already has " + quantity + " × " + line.name + "."),
        cartMemory: memory,
      };
    const result = await cartTools.shopping(ctx, {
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
      cartMemory: quantity ? { ...memory, version: result.version } : null,
      cartSnapshot: result.basket,
    };
  } catch (error) {
    if (error instanceof ShoppingError) return answer(error.message);
    throw error;
  }
}
