import {
  findMatchingPreferences,
  normalizeItemHint,
} from "./preferenceMatcher";

import type {
  PreferenceResolutionInput,
  PreferenceResolutionResult,
} from "./types";

export function resolvePreference({
  itemHint,
  userMemories,
  allowPersonalization,
}: PreferenceResolutionInput): PreferenceResolutionResult {
  const originalItemHint = itemHint.trim();

  const defaultResult: PreferenceResolutionResult = {
    originalItemHint,

    resolvedItemHint: originalItemHint,

    source: "default",

    preferenceApplied: false,

    reason: "No applicable saved preference.",
  };

  // ========================================
  // 1. CHECK PERSONALIZATION PERMISSION
  // ========================================

  if (!allowPersonalization) {
    return {
      ...defaultResult,

      source: "explicit_request",

      reason: "Personalization is disabled for this request.",
    };
  }

  // ========================================
  // 2. CHECK AVAILABLE MEMORIES
  // ========================================

  if (!userMemories.length) {
    return defaultResult;
  }

  // ========================================
  // 3. FIND MATCHING PREFERENCES
  // ========================================

  const matches = findMatchingPreferences(originalItemHint, userMemories);

  if (!matches.length) {
    return defaultResult;
  }

  // ========================================
  // 4. DETECT CONFLICTING PREFERENCES
  // ========================================

  const distinctValues = new Set(
    matches.map(({ memory }) => normalizeItemHint(memory.value)),
  );

  if (distinctValues.size > 1) {
    return {
      ...defaultResult,

      reason: "Multiple conflicting preferences were found.",
    };
  }

  // ========================================
  // 5. SELECT MATCHING PREFERENCE
  // ========================================

  const selected = [...matches].sort(
    (a, b) => Number(b.memory.confidence) - Number(a.memory.confidence),
  )[0];

  const preferenceValue = selected.memory.value.trim();

  const normalizedPreference = normalizeItemHint(preferenceValue);

  const normalizedItem = normalizeItemHint(originalItemHint);

  // ========================================
  // 6. BUILD PERSONALIZED SEARCH QUERY
  // ========================================

  // Example:
  // "Wonder Bread" already contains "bread".
  //
  // "Barilla" does not contain "pasta",
  // so the search becomes "Barilla pasta".

  const preferenceContainsItem = ` ${normalizedPreference} `.includes(
    ` ${normalizedItem} `,
  );

  const resolvedItemHint = preferenceContainsItem
    ? preferenceValue
    : `${preferenceValue} ${originalItemHint}`;

  if (normalizeItemHint(resolvedItemHint) === normalizedItem) {
    return defaultResult;
  }

  // ========================================
  // 7. RETURN RESOLVED PREFERENCE
  // ========================================

  return {
    originalItemHint,

    resolvedItemHint,

    source: "personal_explicit",

    preferenceApplied: true,

    matchedMemoryKey: selected.memory.key,

    reason: "Applied the user's saved product preference.",
  };
}
