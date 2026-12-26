import { BaseMessage } from "@langchain/core/messages";
import { Annotation } from "@langchain/langgraph";

export type CartItem = {
  id: string;
  productId: string;
  name: string;
  priceCents: number;
  itemHint?: string;
  url?: string | null;
  quantity: number | null;
  addedBy: string;
};

export type PendingProduct = {
  image_url?: string | null;
  id: number;
  brand?: string | null;
  name: string;
  pack_size?: string | null;
  price_cents: number;
};

export type PendingProductGroup = {
  limits?:{rule:"ask"|"skip"|"any"|"lactose-free";cap?:number};
  selectedProductId?: number;
  shared?: boolean;
  memberIds?: number[];
  itemIndex: number;

  itemHint: string;

  quantity: number;

  products: PendingProduct[];

  requestedByUserId?: number;

  groupId?: number;

  sourceMessageId?: number;

  purpose?: "purchase" | "browse";

  createdAt?: string;

  expiresAt?: string;
};

export type QueuedItem = {
  itemHint: string;
  quantity: number | null;
};

export const GraphState = Annotation.Root({
  cartMemory: Annotation<{
    user: number; group: number; version: string; turn: number; expires: number;
    targets: {id: number; quantity: number; name: string}[]; pending: boolean;
  } | null>(),
  recipeOffer: Annotation<import("../../types/types").ChatMessageMetadata["recipeOffer"] | null>(),
  clarification: Annotation<boolean>(),
  splitChoice: Annotation<{
    order?:number;
    revision?:string;
    version: string;
    expires: number;
    memberIds?: number[];
    options: { productId: number; name: string }[];
  } | null>(),
  quotedTerm: Annotation<string | null>(),
  repeat: Annotation<{
    items: { itemHint: string; quantity: number; shared?:boolean;memberIds?:number[] }[];
    shared?: boolean;
    memberIds?: number[];
    picks?: {item_index:number; id:number; name:string; price_cents:number}[];
    pick?: { id: number; name: string; price_cents: number };
  } | null>(),
  shareCard: Annotation<import("../../services/share-card").ShareCard | null>(),
  cartSnapshot: Annotation<
    import("../../services/expense.service").Basket | null
  >(),
  message: Annotation<string>(),
  senderId: Annotation<string>(),
  groupId: Annotation<number>(),

  intent: Annotation<string>(),
  url: Annotation<string | null>(),
  itemHint: Annotation<string | null>(),

  target: Annotation<"agent" | "household">({
    reducer: (_, update) => update ?? "agent",
    default: () => "agent",
  }),

  itemQueue: Annotation<QueuedItem[]>({
    reducer: (_, update) => update ?? [],
    default: () => [],
  }),

  pendingAction: Annotation<"none" | "select_product" | "confirm_order">({
    reducer: (_, update) => update ?? "none",
    default: () => "none",
  }),

  pendingOptions: Annotation<PendingProductGroup[]>({
    reducer: (_, update) => update ?? [],
    default: () => [],
  }),

  items: Annotation<CartItem[]>({
    reducer: (_, update) => update ?? [],
    default: () => [],
  }),

  status: Annotation<"collecting" | "confirming" | "placed" | "expensing">({
    reducer: (_, update) => update ?? "collecting",
    default: () => "collecting",
  }),

  lastResponse: Annotation<string>({
    reducer: (_, update) => update ?? "",
    default: () => "",
  }),

  pendingQuantity: Annotation<number | null>({
    reducer: (_, update) => update,
    default: () => null,
  }),

  conversationHistory: Annotation<BaseMessage[]>({
    reducer: (current, update) => [...(current ?? []), ...(update ?? [])],
    default: () => [],
  }),

  approvals: Annotation<Record<string, boolean>>({
    reducer: (current, update) => ({
      ...(current ?? {}),
      ...(update ?? {}),
    }),
    default: () => ({}),
  }),
});

export type State = typeof GraphState.State;
