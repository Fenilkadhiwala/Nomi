import {
  checkoutCommand,
  resolveSplitMembers,
} from "@/src/services/shopping-intent";
import { shopping, ShoppingError } from "@/src/services/order.service";
import { split, usd } from "@/src/services/expense.service";
import {
  cartShares,
  orderShares,
  type ShareCard,
} from "@/src/services/share-card";
import { createAgentContext } from "@/src/types/agentContext";
import { requireConversationContext } from "@/src/lib/memory/conversationContext";
import type { State } from "../state";

// Resume the group checkout from an authenticated human turn. Never convert
// model-generated text or another member's promise into payment authority.
export async function checkoutNode(state: State): Promise<Partial<State>> {
  const cmd = checkoutCommand(state.message);
  if (!cmd) return { lastResponse: "" };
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
  try {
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
      const { lines, members } = view.basket;
      const exceptions: { line: number; memberIds: number[] }[] = [];
      const targeted = new Set<number>();
      const normalize = (s: string) =>
        s
          .toLowerCase()
          .replace(/[^\p{L}\p{N}]+/gu, " ")
          .trim();
      for (const { terms, names } of cmd.exceptions) {
        const everyone = /^(?:everyone|all|the group)$/.test(names);
        const ids = everyone
          ? undefined
          : resolveSplitMembers(names, members, ctx.userId);
        if (!everyone && !ids)
          return answer(
            "No cart change. Which group members should share " +
              terms.join(" and ") +
              "? Please use their full names.",
          );
        for (const term of terms) {
          const key = normalize(term);
          const matches = lines.filter(
            (l) =>
              key && (" " + normalize(l.name) + " ").includes(" " + key + " "),
          );
          if (
            !matches.length ||
            new Set(matches.map((l) => l.productId)).size > 1 ||
            matches.some((l) => targeted.has(l.id))
          )
            return answer(
              "No cart change. Which product do you mean by " +
                term +
                "? Use its exact name and brand.",
            );
          for (const l of matches) {
            targeted.add(l.id);
            if (ids) exceptions.push({ line: l.id, memberIds: ids });
          }
        }
      }
      const { basket } = await shopping(ctx, {
        kind: "cart_split",
        version: view.version,
        exceptions,
        ...("onlyListed" in cmd ? { onlyLines: [...targeted] } : {}),
      });
      return summary(cartShares(basket));
    }
    if (cmd.kind === "item_split") {
      const { members, lines } = view.basket;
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
          (!memberIds || (!cmd.assignment && memberIds.length < 2))) ||
        (cmd.excludeSender && (everyone || memberIds?.includes(ctx.userId)))
      )
        return answer(
          "No cart change. Which members should share it? Please use their full names.",
        );
      const recent =
        /^(?:this|that|it|this one|that one|this item|that item|last item|last one)$/.test(
          cmd.term,
        );
      if (recent && !currentMessageId)
        return answer(
          "Which item should I split? Please use the product name.",
        );
      const normalize = (s: string) =>
        s
          .toLowerCase()
          .replace(/[^\p{L}\p{N}]+/gu, " ")
          .trim();
      const term = normalize(cmd.term);
      const matches = lines.filter(
        (l) =>
          l.owner === ctx.userId &&
          term &&
          (" " + normalize(l.name) + " ").includes(" " + term + " "),
      );
      if (!recent && matches.length !== 1)
        return answer(
          "No cart change. Please give the exact product name and brand from your cart.",
        );
      const result = await shopping(ctx, {
        kind: "share_line",
        version: view.version,
        memberIds,
        ...(recent
          ? { sourceMessage: Number(currentMessageId) }
          : { line: matches[0].id }),
      });
      return summary(cartShares(result.basket, result.sharedLineId));
    }
    if (cmd.kind === "sharing") {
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
    if (e instanceof ShoppingError) return answer(e.message);
    throw e;
  }
}
