import type { AgentContext } from "@/src/types/agentContext";

import type { ConversationContext } from "./types";

import { getUserContext } from "./user/userContext";

import { getGroupContext } from "./group/groupContext";

import { getConversationHistory } from "./conversation/conversationMemory";

import { getUserMemoryContext } from "./user/userMemory";

type BuildConversationContextParams = {
  agentContext: AgentContext;
  threadId: string;
  currentMessageId: number;
};

export async function buildConversationContext({
  agentContext,
  threadId,
  currentMessageId,
}: BuildConversationContextParams): Promise<ConversationContext> {
  const { groupId, userId } = agentContext;

  if (threadId !== `group_${groupId}`) {
    throw new Error("Invalid conversation context.");
  }

  if (!Number.isSafeInteger(currentMessageId) || currentMessageId <= 0) {
    throw new Error("Invalid current message ID.");
  }

  // ========================================
  // 1. VALIDATE GROUP MEMBERSHIP
  // ========================================

  const group = await getGroupContext(groupId, userId);

  // ========================================
  // 2. RETRIEVE CONVERSATION CONTEXT
  // ========================================

  const [currentUser, conversationHistory, userMemories] = await Promise.all([
    getUserContext(userId),

    getConversationHistory({
      threadId,
      groupId,
      userId,
      beforeMessageId: currentMessageId,
    }),

    getUserMemoryContext(agentContext),
  ]);

  // ========================================
  // 3. TEMPORARY DEVELOPMENT LOG
  // ========================================

  if (process.env.NODE_ENV === "development") {
    console.log("NOMI MEMORY CONTEXT:", {
      userId,
      groupId,
      conversationMessageCount: conversationHistory.length,
      userMemoryCount: userMemories.length,
      memoryKeys: userMemories.map((memory) => memory.key),
    });
  }

  // ========================================
  // 4. RETURN CONVERSATION CONTEXT
  // ========================================

  return {
    threadId,

    currentMessageId,

    currentUser,

    group,

    conversationHistory,

    userMemories,
  };
}
