import type { AgentContext } from "@/src/types/agentContext";

import {
  USER_MEMORY_CATEGORIES,
  type SaveUserMemoryInput,
  type UserMemoryCategory,
} from "@/src/lib/memory/user/types";

import {
  upsertUserMemory,
  getUserMemories,
  getUserMemoryByKey,
  getUserMemoriesByCategory,
  deleteUserMemory,
  deleteAllUserMemories,
} from "@/src/repositories/memory.repository";

function validateContext(context: AgentContext): void {
  if (!Number.isSafeInteger(context.userId) || context.userId <= 0) {
    throw new Error("Invalid user context.");
  }
}

function normalizeMemoryKey(key: string): string {
  const normalized = key.trim().toLowerCase();

  if (
    normalized.length === 0 ||
    normalized.length > 150 ||
    !/^[a-z0-9]+(?:[._-][a-z0-9]+)*$/.test(normalized)
  ) {
    throw new Error("Invalid memory key.");
  }

  return normalized;
}

function validateCategory(category: UserMemoryCategory): void {
  if (!USER_MEMORY_CATEGORIES.includes(category)) {
    throw new Error("Invalid memory category.");
  }
}

// ========================================
// SAVE MEMORY
// ========================================

export async function saveMemory(
  context: AgentContext,
  input: SaveUserMemoryInput,
) {
  validateContext(context);

  validateCategory(input.category);

  const memoryKey = normalizeMemoryKey(input.memoryKey);

  const value = input.memoryValue.value.trim();

  if (!value || value.length > 500) {
    throw new Error("Invalid memory value.");
  }

  if (
    !Number.isSafeInteger(input.sourceMessageId) ||
    input.sourceMessageId <= 0
  ) {
    throw new Error("Invalid source message ID.");
  }

  const memory = await upsertUserMemory(context.userId, {
    category: input.category,
    memoryKey,
    memoryValue: {
      value,
    },
    sourceMessageId: input.sourceMessageId,
  });

  return {
    success: true,
    memory,
  };
}

// ========================================
// RETRIEVE ALL MEMORIES
// ========================================

export async function retrieveUserMemories(context: AgentContext) {
  validateContext(context);

  return getUserMemories(context.userId);
}

// ========================================
// RETRIEVE SPECIFIC MEMORY
// ========================================

export async function retrieveUserMemory(
  context: AgentContext,
  memoryKey: string,
) {
  validateContext(context);

  return getUserMemoryByKey(context.userId, normalizeMemoryKey(memoryKey));
}

// ========================================
// RETRIEVE MEMORIES BY CATEGORY
// ========================================

export async function retrieveMemoriesByCategory(
  context: AgentContext,
  category: UserMemoryCategory,
) {
  validateContext(context);

  validateCategory(category);

  return getUserMemoriesByCategory(context.userId, category);
}

// ========================================
// FORGET SPECIFIC MEMORY
// ========================================

export async function forgetMemory(context: AgentContext, memoryKey: string) {
  validateContext(context);

  const deleted = await deleteUserMemory(
    context.userId,
    normalizeMemoryKey(memoryKey),
  );

  return {
    success: deleted,
  };
}

// ========================================
// FORGET ALL MEMORIES
// ========================================

// Only expose through an explicitly authorized
// and confirmed user action.

export async function forgetAllMemories(context: AgentContext) {
  validateContext(context);

  const deletedCount = await deleteAllUserMemories(context.userId);

  return {
    success: true,
    deletedCount,
  };
}
