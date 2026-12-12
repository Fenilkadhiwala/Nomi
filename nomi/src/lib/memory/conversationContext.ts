import { AsyncLocalStorage } from "node:async_hooks";

import type { ConversationContext } from "./types";

import type { UserMemoryContext, MemoryAgentResult } from "./user/types";

export const conversationContextStorage =
  new AsyncLocalStorage<ConversationContext>();

export function getConversationContext(): ConversationContext | undefined {
  return conversationContextStorage.getStore();
}

export function requireConversationContext(): ConversationContext {
  const context = conversationContextStorage.getStore();

  if (!context) {
    throw new Error("Conversation context is not available.");
  }

  return context;
}

export function updateConversationMemoryContext(
  userMemories: UserMemoryContext[],
  memoryResult: MemoryAgentResult,
): void {
  const context = requireConversationContext();

  context.userMemories = userMemories;

  context.memoryResult = memoryResult;

  context.memoryProcessingFailed = false;
}

export function markMemoryProcessingFailed(): void {
  const context = requireConversationContext();

  context.memoryProcessingFailed = true;
}
