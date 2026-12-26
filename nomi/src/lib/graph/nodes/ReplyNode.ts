import { streamCardCaption } from "@/src/lib/langchain/cardCaption";
import { streamOutcome, turnOutcome } from "@/src/lib/langchain/nomiReply";
import { getResponseStreamCallback } from "@/src/lib/langchain/responseStreamContext";
import { requireConversationContext } from "@/src/lib/memory/conversationContext";
import {
  checkoutCommand,
  clearCartRequest,
} from "@/src/services/shopping-intent";
import type { State } from "../state";

// Pure presentation step. Nothing here can invoke a cart or payment tool.
export async function replyNode(state: State): Promise<Partial<State>> {
  const ctx = requireConversationContext();
  const cmd = state.repeat || state.pendingOptions.some(p=>p.sourceMessageId===ctx.currentMessageId) ? null : checkoutCommand(state.message);
  if (state.shareCard || state.cartSnapshot) {
    return {
      lastResponse: await streamCardCaption(
        state.shareCard ?? { kind: "cart", lines: state.cartSnapshot!.lines },
        getResponseStreamCallback(),
      ),
    };
  }
  const outcome = turnOutcome(
    clearCartRequest(state.message)
      ? "clear"
      : cmd?.kind === "item_split" || cmd?.kind === "cart_split"
        ? "item_split"
        : cmd
          ? "checkout"
          : "shopping",
    state.message,
    state.lastResponse,
    state.pendingOptions,
    ctx,
  );
  return {
    lastResponse: await streamOutcome(outcome, getResponseStreamCallback()),
  };
}
