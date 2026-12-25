import {
  checkoutCommand,
  splitTarget,
  resolveSplitMembers,
} from "@/src/services/shopping-intent";
import {
  shopping,
  ShoppingError,
  orderRevision,
  type ShoppingState,
} from "@/src/services/order.service";
import type { Receipt } from "@/src/services/expense.service";
import { blocked,split, usd } from "@/src/services/expense.service";
import {
  cartShares,
  orderShares,
  type ShareCard,
} from "@/src/services/share-card";
import { createAgentContext } from "@/src/types/agentContext";
import { cartMatches, clarifyProduct } from "@/src/services/matching";
import { requireConversationContext } from "@/src/lib/memory/conversationContext";
import type { State } from "../state";
import { commandText } from "@/src/services/shopping-intent";
import { productWords } from "@/src/services/matching";

export function splitSelection(state: State) {
  const choice = state.splitChoice;
  if (!choice || choice.expires < Date.now()) return null;
  const text = commandText(state.message)
    .replace(/^the /, "")
    .replace(/ one$/, "");
  const ordinal = ["first", "second", "third", "fourth", "fifth"].indexOf(text);
  if (ordinal >= 0) return choice.options[ordinal] ?? null;
  if (/^(?:option )?[1-9]\d?$/.test(text))
    return choice.options[Number(text.replace("option ", "")) - 1] ?? null;
  const terms = productWords(text);
  if (!terms.length || /[?@]/.test(text)) return null;
  const matches = choice.options.filter((o) =>
    terms.every((w) => productWords(o.name).includes(w)),
  );
  return matches.length === 1 ? matches[0] : null;
}

// Resume the group checkout from an authenticated human turn. Never convert
// model-generated text or another member's promise into payment authority.
export async function checkoutNode(state: State): Promise<Partial<State>> {
  const chosen = splitSelection(state);
  const cmd = checkoutCommand(state.message);
  const ctx = createAgentContext(state.groupId, Number(state.senderId));
  const { currentUser, group, currentMessageId } = requireConversationContext();
  if (currentUser.id !== ctx.userId || group.id !== ctx.groupId)
    throw Error("Invalid checkout context");
  const answer = (lastResponse: string) => ({
    lastResponse,
    pendingOptions: [],
  });
  const summary = (shareCard: ShareCard) => ({
    ...answer(usd(shareCard.total)),
    shareCard,
  });
  let order: Receipt | undefined;
  const clarify = (question: string) => ({
    ...answer((order ? "No order change. " : "No cart change. ") + question),
    clarification: true,
  });
  function orderSummary(o: Receipt, changed = false) {
    const placed = o.status === "placed";
    const shareCard = placed
      ? cartShares(o.basket, undefined, true)
      : orderShares(o);
    return {
      ...answer(
        (changed ? "Updated split" : "Split") +
          " for order #" +
          o.id +
          "." +
          (placed
            ? " Payment is still pending."
            : o.expensePosted
              ? " Balances reflect this split."
              : " The payer can post it with “confirm split for order #" +
                o.id +
                "”."),
      ),
      shareCard,
      clarification: true,
    };
  }
  async function applySplit(
    view: ShoppingState,
    exceptions: { line: number; memberIds: number[] }[],
    onlyLines?: number[],
  ) {
    const changes = { version: view.version, exceptions, onlyLines };
    if (order) {
      const result = await shopping(ctx, {
        kind: "order_split",
        order: order.id,
        revision: orderRevision(order),
        ...changes,
      });
      return orderSummary(
        result.orders.find((o) => o.id === order!.id)!,
        true,
      );
    }
    const updated = await shopping(ctx, { kind: "cart_split", ...changes });
    return summary(
      cartShares(
        updated.basket,
        onlyLines?.length === 1 ? onlyLines[0] : undefined,
      ),
    );
  }
  try {
    if (chosen && state.splitChoice) {
      const view = await shopping(ctx);
      const { version } = view;
      if (state.splitChoice.order) {
        order = view.orders.find((o) => o.id === state.splitChoice!.order);
        if (!order || orderRevision(order) !== state.splitChoice.revision)
          return clarify("The order changed. Please repeat the split.");
      }
      const basket = order?.basket ?? view.basket;
      if (version !== state.splitChoice.version)
        return clarify(
          "The cart changed. Please repeat the split with the product you want.",
        );
      const onlyLines = basket.lines
        .filter((l) => l.productId === chosen.productId)
        .map((l) => l.id);
      const ids = state.splitChoice.memberIds;
      return await applySplit(
        view,
        ids ? onlyLines.map((line) => ({ line, memberIds: ids })) : [],
        onlyLines,
      );
    }
    if (!cmd) return { lastResponse: "" };
    if (cmd.kind === "report") {
      if (!cmd.cents || cmd.order === 0)
        return answer("Check the amount and order number.");
      const { report } = await shopping(ctx, cmd);
      return answer(
        report!.name +
          ", please confirm receipt of " +
          usd(cmd.cents) +
          " for order #" +
          report!.order +
          " in your private card. Balances stay unchanged until you confirm.",
      );
    }
    if (cmd.kind === "split" || cmd.kind === "confirm_split") {
      if (cmd.order !== undefined && (cmd.order < 1 || cmd.order > 2147483647))
        return answer("Please check the order number.");
      const result = await shopping(ctx, cmd);
      const order = cmd.order
        ? result.orders.find((o) => o.id === cmd.order)!
        : result.orders[0];
      return summary(orderShares(order, result.posted));
    }
    const view = await shopping(ctx);
    if (
      ["item_split", "cart_split", "sharing", "split_view"].includes(cmd.kind)
    ) {
      const target = splitTarget(state.message);
      if (
        target.order !== undefined ||
        (!view.basket.lines.length && !/\bcart\b/i.test(state.message))
      ) {
        order =
          typeof target.order === "number"
            ? view.orders.find((o) => o.id === target.order)
            : view.orders[0];
        if (!order && target.order !== undefined)
          return clarify("I couldn't find that order in this group.");
        if (
          order &&
          (order.status === "cancelled" ||
            order.mode === "stripe_test" ||
            !order.basket.members.some((m) => m.id === ctx.userId))
        )
          return clarify(
            "That order isn't available. Specify another order number.",
          );
      }
      if (
        !order &&
        target.correction &&
        cmd.kind === "item_split" &&
        view.basket.lines.length &&
        view.orders[0] &&
        !cartMatches(view.basket.lines, cmd.term).length &&
        cartMatches(view.orders[0].basket.lines, cmd.term).length
      )
        return clarify(
          "Did you mean order #" +
            view.orders[0].id +
            "? Include that order number to change its split.",
        );
      if (order && cmd.kind === "split_view") return orderSummary(order);
    }
    const source = order?.basket ?? view.basket;
    if(cmd.kind==="split_view" && blocked(view.basket))return clarify("No eligible members for an item. Check usage in Cart.");
    if (cmd.kind === "split_view")
      return view.basket.lines.length
        ? summary(cartShares(view.basket, undefined, true))
        : answer("The group cart is empty.");
    if (cmd.kind === "cart_view") {
      if (!view.basket.lines.length) return answer("The group cart is empty.");
      return {
        ...answer(
          usd(view.basket.lines.reduce((n, l) => n + l.quantity * l.unit, 0)),
        ),
        cartSnapshot: view.basket,
      };
    }
    if (cmd.kind === "cart_split") {
      if ("error" in cmd) return answer(cmd.error);
      const { lines, members } = source;
      const exceptions: { line: number; memberIds: number[] }[] = [];
      const targeted = new Set<number>();
      for (const { terms, names } of cmd.exceptions) {
        const everyone = /^(?:everyone|all|the group)$/.test(names);
        const ids = everyone
          ? undefined
          : resolveSplitMembers(names, members, ctx.userId);
        if (!everyone && !ids)
          return clarify(
            "Who should share " +
              terms.join(" and ") +
              "? Tag the members with @ or use their full names.",
          );
        for (const term of terms) {
          const matches = cartMatches(lines, term);
          if (
            !matches.length ||
            new Set(matches.map((l) => l.productId)).size > 1
          )
            return clarify(clarifyProduct(term, matches));
          if (matches.some((l) => targeted.has(l.id)))
            return clarify(
              "Which people should share " + term + "? It was listed twice.",
            );
          for (const l of matches) {
            targeted.add(l.id);
            if (ids) exceptions.push({ line: l.id, memberIds: ids });
          }
        }
      }
      return await applySplit(
        view,
        exceptions,
        "onlyListed" in cmd ? [...targeted] : undefined,
      );
    }
    if (cmd.kind === "item_split") {
      const { members, lines } = source;
      const everyone = /^(?:everyone|all|the group)$/.test(cmd.names);
      const memberIds = everyone
        ? undefined
        : resolveSplitMembers(
            (cmd.includeSender ? "me and " : "") + cmd.names,
            members,
            ctx.userId,
          );
      // A bare "X for Y" may also be ordinary conversation ("ready for
      // dinner"). If neither side matches, let the normal classifier decide.
      if (
        cmd.assignment &&
        !everyone &&
        !memberIds &&
        !/\b(?:nomi|split|share|is|are|between|among)\b/i.test(state.message) &&
        !lines.some((line) => line.name.toLowerCase().includes(cmd.term))
      )
        return { lastResponse: "" };
      if (
        (!everyone &&
          (!memberIds || (cmd.includeSender && memberIds.length < 2))) ||
        (cmd.excludeSender && (everyone || memberIds?.includes(ctx.userId)))
      )
        return clarify(
          "Who should share " +
            cmd.term +
            "? Tag the members with @ or use their full names.",
        );
      const recent =
        /^(?:this|that|it|this one|that one|this item|that item|last item|last one)$/.test(
          cmd.term,
        );
      if (recent && !currentMessageId)
        return answer(
          "Which item should I split? Please use the product name.",
        );
      if (state.quotedTerm === "")
        return clarify("Which product in that message should I split?");
      if (order && recent && !state.quotedTerm)
        return clarify("Which order item should I split?");
      if (!recent || state.quotedTerm) {
        const term = state.quotedTerm ?? cmd.term;
        const matches = cartMatches(lines, term);
        const options = Array.from(
          new Map(
            matches.map(({ productId, name }) => [
              productId,
              { productId, name },
            ]),
          ).values(),
        );
        if (!options.length) return clarify(clarifyProduct(term, matches));
        if (options.length > 1)
          return {
            ...clarify(
              "Which " +
                term +
                " do you mean?\n" +
                options.map((o, i) => i + 1 + ". " + o.name).join("\n"),
            ),
            splitChoice: {
              order: order?.id,
              revision: order ? orderRevision(order) : undefined,
              options,
              version: view.version,
              memberIds,
              expires: Date.now() + 300000,
            },
          };
        return await applySplit(
          view,
          memberIds ? matches.map((l) => ({ line: l.id, memberIds })) : [],
          matches.map((l) => l.id),
        );
      }
      const result = await shopping(ctx, {
        kind: "share_line",
        version: view.version,
        memberIds,
        sourceMessage: Number(currentMessageId),
      });
      return summary(cartShares(result.basket, result.sharedLineId));
    }
    if (cmd.kind === "sharing") {
      if (order) {
        const matches = cartMatches(source.lines, cmd.term);
        if (new Set(matches.map((l) => l.productId)).size !== 1)
          return clarify(clarifyProduct(cmd.term, matches));
        return await applySplit(
          view,
          cmd.shared
            ? []
            : matches.map((l) => ({ line: l.id, memberIds: [ctx.userId] })),
          matches.map((l) => l.id),
        );
      }
      const lines = view.basket.lines.filter(
        (l) =>
          l.owner === ctx.userId && l.name.toLowerCase().includes(cmd.term),
      );
      if (lines.length !== 1)
        return answer(
          "I need one matching item you added. Try the full product name.",
        );
      const line = lines[0];
      const updated = await shopping(ctx, {
        kind: "edit",
        line: line.id,
        quantity: line.quantity,
        shared: cmd.shared,
        version: view.version,
      });
      return summary(cartShares(updated.basket, line.id));
    }
    if (cmd.kind === "payment")
      return answer(
        view.orders.some((o) => o.payer === ctx.userId && o.status === "placed")
          ? "Use the private payment card in this chat to finish payment or confirm your receipt."
          : "You have no pending payments in this group.",
      );
    if (cmd.kind === "details")
      return answer(
        "Only the payer can edit details in the private approval card before submitting. Keep card numbers and addresses out of group chat.",
      );
    if (cmd.kind !== "review" && !view.review) {
      if (cmd.kind === "continue" && !/checkout|cart/i.test(state.message))
        return { lastResponse: "" };
      return answer(
        "There’s no active review. Say “place order” to review the current cart.",
      );
    }
    const result = await shopping(
      ctx,
      cmd.kind === "review"
        ? { kind: "review", version: view.version }
        : { kind: cmd.kind, token: view.review!.token, version: view.version },
    );
    const { review, basket } = result;
    if (!review)
      return answer("Checkout cancelled. Your items are still in Cart.");
    const name = (id: number) => basket.members.find((m) => m.id === id)?.name;
    const amount = usd(split(basket).total);
    if (review.phase === "review")
      return answer(
        "Review the " +
          amount +
          " cart and everyone’s estimated share below. " +
          name(review.initiator) +
          ", say “looks good” to continue or tell me what to change.",
      );
    if (review.phase === "payer")
      return answer(
        "Who will pay the full " +
          amount +
          "? The person paying should say “I’ll pay”.",
      );
    return answer(
      name(review.payer!) +
        ", please approve the " +
        amount +
        " order in your private checkout card. No payment has been made.",
    );
  } catch (e) {
    if (e instanceof ShoppingError)
      return order ? clarify(e.message) : answer(e.message);
    throw e;
  }
}
