import type { UserMemoryContext, MemoryAgentResult } from "./user/types";

export type UserContext = {
  id: number;
  name: string;
  firstName: string;
};

export type GroupMemberContext = {
  id: number;
  name: string;
  role: string;
};

export type GroupContext = {
  id: number;
  name: string;
  householdId: number | null;
  householdName: string | null;
  type: "household" | "private";
  isDefault: boolean;
  members: GroupMemberContext[];
};

export type ConversationMessage = {
  replyToId?: number;
  recipeOffer?: import("../../types/types").ChatMessageMetadata["recipeOffer"];
  id: number;
  senderId: string;
  senderName: string;
  role: "user" | "assistant" | "system";
  content: string;
  createdAt: string;
};

export type ConversationContext = {
  threadId: string;

  currentMessageId: number;
  // Request-local, never restored from a checkpoint.
  turnPlan?: {
    operations?: import("../../agents/grocery/intent/types").GroceryOperation[];
    answer: string;
    actions: ("grocery_agent" | "expense_agent" | "order_agent")[];
  };
  activeRecipe?: Pick<ConversationMessage,"id"|"recipeOffer"|"content">;

  currentUser: UserContext;

  currentQuote?: {
    replyToId?: number;
    id: string;
    author: string;
    content: string;
  };

  group: GroupContext;

  conversationHistory: ConversationMessage[];

  userMemories: UserMemoryContext[];

  memoryResult?: MemoryAgentResult;

  memoryProcessingFailed?: boolean;
};
