import { getResponseStreamCallback } from "@/src/lib/langchain/responseStreamContext";

import { requireConversationContext } from "@/src/lib/memory/conversationContext";

import { formatMemoryResult } from "@/src/lib/memory/user/formatMemoryResult";

import type { State } from "../state";

import { createAgentContext } from "@/src/types/agentContext";

import { SupervisorAgent } from "@/src/agents/supervisor/SupervisorAgent";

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

    await onChunk?.(response);

    return {
      lastResponse: response,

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

    await onChunk?.(response);

    return {
      lastResponse: response,

      pendingOptions: state.pendingOptions,
    };
  }

  // ========================================
  // 4. PROCESS NORMAL AND MIXED REQUESTS
  // ========================================

  const result = await supervisorAgent.run(
    state.message,

    state.pendingOptions,

    context,

    conversationContext,

    onChunk,
  );

  return {
    lastResponse: result.response,

    pendingOptions: result.pendingOptions,
  };
}
