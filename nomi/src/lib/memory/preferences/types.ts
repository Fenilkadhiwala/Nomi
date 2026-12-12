import type { UserMemoryContext } from "../user/types";

export type PreferenceSource =
  | "explicit_request"
  | "personal_explicit"
  | "personal_learned"
  | "group_explicit"
  | "group_learned"
  | "default";

export type PreferenceResolutionInput = {
  itemHint: string;

  userMemories: UserMemoryContext[];

  allowPersonalization: boolean;
};

export type PreferenceMatch = {
  memory: UserMemoryContext;

  matchedItem: string;
};

export type PreferenceResolutionResult = {
  originalItemHint: string;

  resolvedItemHint: string;

  source: PreferenceSource;

  preferenceApplied: boolean;

  matchedMemoryKey?: string;

  reason: string;
};
