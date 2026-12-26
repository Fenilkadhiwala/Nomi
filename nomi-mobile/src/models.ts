import type { BuddyConfig } from "./shared/buddy-config";
import type {
  Basket,
  Receipt,
  Member,
  Usage,
  Consent,
  Delivery,
} from "./shared/expense.service";
export type User = { id: number; name: string; email: string };
export type Profile = {
  user: User;
  realtime?: { key?: string; cluster?: string };
};
export type Buddy = {
  config: BuddyConfig;
  level: number;
  xp: number;
  setupCompletedAt: string | null;
};
type Role = "owner" | "admin" | "member";
export type Group = {
  id: number;
  household_id: number | null;
  name: string;
  is_default: boolean;
  role: Role;
  member_count: number;
};
export type Person = {
  user_id: number;
  name: string;
  email: string;
  role: Role;
  buddy_config?: BuddyConfig | null;
};
export type Invitation = {
  groupId: number;
  groupName: string;
  inviterName: string;
  invitedEmail: string;
  groups: Member[];
};
export type Method = "card" | "cash" | "other" | "stripe_test";
export type Review = {
  phase: "review" | "payer" | "approval";
  initiator: number;
  payer: number | null;
  token: string;
};
export type Shop = {
  preferences?: Usage;
  basket: Basket;
  orders: Receipt[];
  version: string;
  review?: Review;
  claims: { order: number; member: number; name: string; cents: number }[];
  stripeEnabled: boolean;
};
export type Action =
  | {
      kind: "cart_split";
      version: string;
      onlyLines: number[];
      exceptions: { line: number; memberIds: number[] }[];
    }
  | { kind: "unavailable"; version: string; line: number }
  | {
      kind: "terms";
      version: string;
      line: number;
      rule: Consent["rule"];
      cap: number;
    }
  | {
      kind: "quote";
      version: string;
      line: number;
      name?: string;
      unit: number;
    }
  | { kind: "decision"; version: string; line: number; accept: boolean }
  | { kind: "deadline"; version: string; minutes: number }
  | { kind: "usage"; version: string; preferences: Usage }
  | {
      kind: "delivery";
      order: number;
      revision: string;
      items: (Delivery & { line: number })[];
    }
  | { kind: "view" }
  | {
      kind: "add";
      product: number;
      quantity: number;
      unit: number;
      choice?: { message: number; index: number };
      search?: string;
    }
  | { kind: "clear" | "review"; version: string }
  | { kind: "edit"; version: string; line: number; quantity: number }
  | {
      kind: "continue" | "claim" | "release" | "dismiss";
      version: string;
      token: string;
    }
  | {
      kind: "checkout";
      version: string;
      token: string;
      approved: true;
      method: Method;
      address?: string;
    }
  | {
      kind: "paid";
      reportExcess?: true;
      order: number;
      totals: number[];
      fee: number;
    }
  | { kind: "cancel" | "confirm_split" | "stripe"; order: number }
  | { kind: "receive" | "decline"; order: number; member: number }
  | { kind: "report"; order: number; payee: string; cents: number };
export type Overview = {
  people: (Member & {
    cents: number;
    groups: (Member & { cents: number })[];
  })[];
  groups: (Member & { members: number; total: number; count: number })[];
};
export type Tab = "Chat" | "Cart" | "Ideas" | "Orders" | "Expenses";
