import type { GroceryOperation } from "../intent/types";

export type PersonalizationGuardInput = {
  operation: GroceryOperation;

  requestedPersonalization: boolean;

  memoryProcessingFailed: boolean;

  userMemoryCount: number;
};

export type PersonalizationGuardReason =
  | "allowed"
  | "unsupported_intent"
  | "operation_disallows_personalization"
  | "memory_processing_failed"
  | "no_saved_memories"
  | "personalization_not_requested";

export type PersonalizationGuardResult = {
  allowPersonalization: boolean;

  overridden: boolean;

  reason: PersonalizationGuardReason;
};

export function enforcePersonalizationGuard({
  operation,
  requestedPersonalization,
  memoryProcessingFailed,
  userMemoryCount,
}: PersonalizationGuardInput): PersonalizationGuardResult {
  function deny(
    reason: PersonalizationGuardReason,
  ): PersonalizationGuardResult {
    return {
      allowPersonalization: false,

      overridden: requestedPersonalization,

      reason,
    };
  }

  // ========================================
  // 1. VALIDATE OPERATION INTENT
  // ========================================

  if (operation.intent !== "add_item") {
    return deny("unsupported_intent");
  }

  // ========================================
  // 2. VALIDATE OPERATION ELIGIBILITY
  // ========================================

  if (!operation.allowPersonalization) {
    return deny("operation_disallows_personalization");
  }

  // ========================================
  // 3. CHECK MEMORY PROCESSING STATUS
  // ========================================

  if (memoryProcessingFailed) {
    return deny("memory_processing_failed");
  }

  // ========================================
  // 4. CHECK AVAILABLE MEMORIES
  // ========================================

  if (userMemoryCount <= 0) {
    return deny("no_saved_memories");
  }

  // ========================================
  // 5. RESPECT NON-PERSONALIZED SEARCHES
  // ========================================

  if (!requestedPersonalization) {
    return deny("personalization_not_requested");
  }

  // ========================================
  // 6. ALLOW PERSONALIZATION
  // ========================================

  return {
    allowPersonalization: true,

    overridden: false,

    reason: "allowed",
  };
}
