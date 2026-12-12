import type { ConversationContext } from "../types";

export function formatMemoryResult(context: ConversationContext): string {
  const result = context.memoryResult;

  if (!result) {
    return context.memoryProcessingFailed
      ? "I couldn't verify your saved preferences right now."
      : "";
  }

  if (result.requiresClarification) {
    return "Could you clarify which preference you mean?";
  }

  const successfulUpserts = result.operations.filter(
    (operation) => operation.action === "upsert" && operation.success,
  ).length;

  const successfulDeletes = result.operations.filter(
    (operation) => operation.action === "delete" && operation.success,
  ).length;

  const failedOperations = result.operations.filter(
    (operation) => !operation.success,
  ).length;

  const parts: string[] = [];

  if (successfulUpserts === 1) {
    parts.push("I'll remember that preference.");
  } else if (successfulUpserts > 1) {
    parts.push(`I've saved ${successfulUpserts} preferences.`);
  }

  if (successfulDeletes === 1) {
    parts.push("I've removed that saved preference.");
  } else if (successfulDeletes > 1) {
    parts.push(`I've removed ${successfulDeletes} saved preferences.`);
  }

  if (failedOperations > 0) {
    parts.push("I couldn't complete every requested memory change.");
  }

  if (context.memoryProcessingFailed) {
    parts.push("I couldn't refresh your saved preferences.");
  }

  return parts.join(" ");
}
