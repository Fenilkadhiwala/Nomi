export type AgentContext = Readonly<{
  groupId: number;
  userId: number;
}>;

export function createAgentContext(
  groupId: number,
  userId: number,
): AgentContext {
  if (!Number.isSafeInteger(groupId) || groupId <= 0) {
    throw new Error("Invalid group ID");
  }

  if (!Number.isSafeInteger(userId) || userId <= 0) {
    throw new Error("Invalid user ID");
  }

  return Object.freeze({
    groupId,
    userId,
  });
}
