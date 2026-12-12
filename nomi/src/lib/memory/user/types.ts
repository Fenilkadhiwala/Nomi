export const USER_MEMORY_CATEGORIES = [
  "dietary_preference",
  "food_allergy",
  "brand_preference",
  "product_preference",
  "food_dislike",
  "shopping_preference",
  "personal_fact",
] as const;

export type UserMemoryCategory = (typeof USER_MEMORY_CATEGORIES)[number];

export type UserMemorySource = "explicit" | "inferred";

export type UserMemoryValue = {
  value: string;
};

export type UserMemory = {
  id: string;
  user_id: number;
  category: UserMemoryCategory;
  memory_key: string;
  memory_value: UserMemoryValue;
  source: UserMemorySource;
  confidence: number;
  source_message_id: number | null;
  is_active: boolean;
  created_at: Date;
  updated_at: Date;
  last_used_at: Date | null;
  expires_at: Date | null;
};

export type SaveUserMemoryInput = {
  category: UserMemoryCategory;
  memoryKey: string;
  memoryValue: UserMemoryValue;
  sourceMessageId: number;
};

export type UserMemoryContext = {
  category: UserMemoryCategory;
  key: string;
  value: string;
  source: UserMemorySource;
  confidence: number;
};

export type MemoryOperation =
  | {
      action: "upsert";
      category: UserMemoryCategory;
      memoryKey: string;
      value: string;
    }
  | {
      action: "delete";
      memoryKey: string;
    };

export type MemoryOperationResult = {
  action: "upsert" | "delete";
  memoryKey: string;
  success: boolean;
  error?: string;
};

export type MemoryRequestType =
  | "none"
  | "memory_only"
  | "mixed"
  | "memory_recall";

export type MemoryAgentResult = {
  operations: MemoryOperationResult[];

  requestType: MemoryRequestType;

  requiresClarification: boolean;

  clarificationQuestion: string | null;
};
