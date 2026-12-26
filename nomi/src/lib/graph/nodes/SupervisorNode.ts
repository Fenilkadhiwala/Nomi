import { streamOutcome, turnOutcome } from "@/src/lib/langchain/nomiReply";
import { pool } from "@/src/lib/db/pool";
import { referencesChoices } from "../productChoices";
import { getResponseStreamCallback } from "@/src/lib/langchain/responseStreamContext";

import { requireConversationContext } from "@/src/lib/memory/conversationContext";

import { formatMemoryResult } from "@/src/lib/memory/user/formatMemoryResult";

import type { State } from "../state";

import { createAgentContext } from "@/src/types/agentContext";

import { SupervisorAgent } from "@/src/agents/supervisor/supervisorAgent";

const supervisorAgent = new SupervisorAgent();

export async function supervisorNode(state: State) {
  // ========================================
  // 1. VALIDATE CONTEXT
  // ========================================

  const context = createAgentContext(state.groupId, Number(state.senderId));

  const conversationContext = requireConversationContext();

  if (
    conversationContext.currentUser.id !== context.userId ||
    conversationContext.group.id !== context.groupId
  ) {
    throw new Error("Conversation context does not match the current request.");
  }

  const onChunk = getResponseStreamCallback();

  const memoryResult = conversationContext.memoryResult;

  // ========================================
  // 2. HANDLE MEMORY-ONLY REQUESTS
  // ========================================

  if (memoryResult?.requestType === "memory_only") {
    const response =
      formatMemoryResult(conversationContext) ||
      "I couldn't identify a preference to save or remove.";

    return {
      lastResponse: await streamOutcome(
        turnOutcome("memory", state.message, response, [], conversationContext),
        onChunk,
      ),

      pendingOptions: state.pendingOptions,
    };
  }

  // ========================================
  // 3. HANDLE PERSONAL MEMORY RECALL
  // ========================================

  if (memoryResult?.requestType === "memory_recall") {
    const response =
      "Your saved preferences are personal. " +
      "Viewing them directly in group chats " +
      "is not supported yet.";

    return {
      lastResponse: await streamOutcome(
        turnOutcome("memory", state.message, response, [], conversationContext),
        onChunk,
      ),

      pendingOptions: state.pendingOptions,
    };
  }

  // ========================================
  // 4. PROCESS NORMAL AND MIXED REQUESTS
  // ========================================

  const plan = conversationContext.turnPlan;
  if (
    plan &&
    !plan.actions.length &&
    plan.answer.trim() &&
    !memoryResult?.operations.length &&
    !conversationContext.memoryProcessingFailed
  ) {
    await onChunk?.(plan.answer);
    return { lastResponse: plan.answer, pendingOptions: state.pendingOptions };
  }
  let active = state.pendingOptions.filter(
    (g) =>
      g.expiresAt &&
      Date.parse(g.expiresAt) > Date.now() &&
      g.requestedByUserId === context.userId &&
      g.groupId === context.groupId,
  );
  if (!referencesChoices(state.message, active)) active = [];
  if (active.length) {
    const consumed = await pool.query(
      "SELECT message_id,item_index FROM public.nomi_product_picks WHERE group_id=$1 AND user_id=$2 AND message_id=ANY($3::bigint[])",
      [context.groupId, context.userId, active.map((g) => g.sourceMessageId)],
    );
    active = active.filter(
      (g) =>
        !consumed.rows.some(
          (r) =>
            Number(r.message_id) === Number(g.sourceMessageId) &&
            r.item_index === g.itemIndex,
        ),
    );
  }
  const result = await supervisorAgent.run(
    state.message,

    active,

    context,

    conversationContext,

    onChunk,
  );

  return {
    lastResponse: result.response,

    pendingOptions: result.pendingOptions,
  };
}
