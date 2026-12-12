import type { State } from "../state";

import { createAgentContext } from "@/src/types/agentContext";

import { MemoryAgent } from "@/src/agents/memory/MemoryAgent";

import {
  requireConversationContext,
  updateConversationMemoryContext,
  markMemoryProcessingFailed,
} from "@/src/lib/memory/conversationContext";

import { getUserMemoryContext } from "@/src/lib/memory/user/userMemory";

const memoryAgent = new MemoryAgent();

export async function memoryNode(state: State): Promise<Partial<State>> {
  console.log("MEMORY NODE STARTED:", {
    message: state.message,
    senderId: state.senderId,
    groupId: state.groupId,
  });
  // ========================================
  // 1. GET AUTHENTICATED CONTEXT
  // ========================================

  const context = createAgentContext(state.groupId, Number(state.senderId));

  const conversationContext = requireConversationContext();

  if (
    conversationContext.currentUser.id !== context.userId ||
    conversationContext.group.id !== context.groupId
  ) {
    throw new Error("Memory context does not match the current request.");
  }

  // ========================================
  // 2. PROCESS USER MEMORY
  // ========================================

  try {
    const result = await memoryAgent.run(
      state.message,
      context,
      conversationContext,
    );

    // Preserve verified results even if
    // refreshing the memory context fails.

    updateConversationMemoryContext(conversationContext.userMemories, result);

    // ========================================
    // 3. REFRESH MEMORIES AFTER MUTATIONS
    // ========================================

    const hasSuccessfulOperation = result.operations.some(
      (operation) => operation.success,
    );

    if (hasSuccessfulOperation) {
      const updatedMemories = await getUserMemoryContext(context);

      updateConversationMemoryContext(updatedMemories, result);
    }

    // ========================================
    // 4. DEVELOPMENT LOGGING
    // ========================================

    if (process.env.NODE_ENV === "development") {
      console.log("MEMORY NODE RESULT:", {
        userId: context.userId,

        operationCount: result.operations.length,

        successfulOperations: result.operations.filter(
          (operation) => operation.success,
        ).length,

        requiresClarification: result.requiresClarification,

        memoryCount: conversationContext.userMemories.length,
      });
    }
  } catch (error) {
    console.error("MEMORY NODE FAILED:", error);

    markMemoryProcessingFailed();
  }

  // Memory is intentionally not written
  // into the persisted LangGraph state.

  return {};
}
