import type { AgentContext } from "@/src/types/agentContext";

import type { UserMemoryContext } from "./types";

import { retrieveUserMemories } from "@/src/services/memory.service";

export async function getUserMemoryContext(
  agentContext: AgentContext,
): Promise<UserMemoryContext[]> {
  const memories = await retrieveUserMemories(agentContext);

  return memories.map((memory) => ({
    category: memory.category,
    key: memory.memory_key,
    value: memory.memory_value.value,
    source: memory.source,
    confidence: memory.confidence,
  }));
}
