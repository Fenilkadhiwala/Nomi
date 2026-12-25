import { z } from "zod";
import type { PoolClient } from "pg";
import { ShoppingError } from "../agents/payment/PaymentAgent";
import {
  usageWeight,
  type Basket,
  type Consent,
  type Usage,
} from "./expense.service";

const id = z.int().positive();
const money = z.int().min(0).max(100000000);
const version = z.string().length(64);
const term = z.string().trim().min(1).max(120);
const usage = z.object({
  awayUntil: z.int().nonnegative(),
  guests: z.int().min(0).max(12),
  guestUntil: z.int().nonnegative(),
  vegan: z.boolean(),
  halal: z.boolean(),
  exclude: z.array(term).max(64),
  rates: z.record(z.string().regex(/^[1-9]\d{0,9}$/), z.int().min(0).max(500)),
});
export const planningActions = [
  z.object({ kind: z.literal("usage"), version, preferences: usage }),
  z.object({
    kind: z.literal("deadline"),
    version,
    minutes: z.int().min(0).max(10080),
  }),
  z.object({
    kind: z.literal("terms"),
    version,
    line: id,
    cap: money,
    rule: z.enum(["ask", "skip", "any", "lactose-free"]),
  }),
  z.object({
    kind: z.literal("quote"),
    version,
    line: id,
    name: term.optional(),
    unit: money,
  }),
  z.object({ kind: z.literal("unavailable"), version, line: id }),
  z.object({
    kind: z.literal("decision"),
    version,
    line: id,
    accept: z.boolean(),
  }),
] as const;
export const deliveryAction = z.object({
  kind: z.literal("delivery"),
  order: id,
  revision: version,
  items: z
    .array(
      z.object({
        line: id,
        quantity: z.int().min(0).max(999),
        wrong: z.string().trim().max(120),
        charged: money,
        refunded: money,
        filed: z.boolean(),
      }),
    )
    .min(1),
});
type PlanAction = z.infer<(typeof planningActions)[number]>;
export async function profiles(db: PoolClient, group: number) {
  const { rows } = await db.query<{ member_id: number; preferences: Usage }>(
    "SELECT member_id,preferences FROM public.nomi_usage WHERE group_id=$1",
    [group],
  );
  return new Map(rows.map((r) => [r.member_id, r.preferences]));
}
export async function prepare(db: PoolClient, group: number, b: Basket) {
  if (!b.cartId) return b;
  const deadline = (
    await db.query(
      "SELECT setter,cutoff::float8 FROM public.nomi_deadlines WHERE cart_id=$1",
      [b.cartId],
    )
  ).rows[0];
  if (deadline) b.deadline = deadline;
  const now = deadline?.cutoff ?? Date.now();
  const prefs = await profiles(db, group);
  const records = await db.query<{ line_id: number; terms: Consent }>(
    "SELECT line_id,terms FROM public.nomi_consent WHERE cart_id=$1",
    [b.cartId],
  );
  const terms = new Map(records.rows.map((r) => [r.line_id, r.terms]));
  for (const l of b.lines) {
    const t = terms.get(l.id) ?? { original: l.name, cap: l.unit, rule: "ask" };
    l.consent = t;
    const q = t.quote;
    if (q && q.catalog === l.unit) {
      if (q.substitute) {
        l.name = q.name;
        l.imageUrl = null;
        delete l.perishable;
      }
      l.unit = q.unit;
      l.pending = !q.accepted;
    } else if (q || l.unit > t.cap) {
      l.pending = true;
      if (q) delete t.quote;
    }
    for (const m of b.members) {
      const p = prefs.get(m.id);
      const w = p ? usageWeight(l, p, now) : 100;
      if (w !== 100) (l.weights ??= {})[m.id] = w;
    }
  }
  return b;
}
export function writable(b: Basket) {
  if (b.deadline && Date.now() >= b.deadline.cutoff)
    throw new ShoppingError(
      "The cart is frozen. Only price and replacement decisions are open.",
    );
}
export async function saveTerms(
  db: PoolClient,
  cart: number,
  id: number,
  t: Consent,
) {
  await db.query(
    "INSERT INTO public.nomi_consent(cart_id,line_id,terms) VALUES($1,$2,$3) ON CONFLICT(cart_id,line_id) DO UPDATE SET terms=excluded.terms,notified=NULL",
    [cart, id, t],
  );
}
export async function plan(
  db: PoolClient,
  group: number,
  user: number,
  b: Basket,
  a: PlanAction,
) {
  if (a.kind === "usage") {
    await db.query(
      "INSERT INTO public.nomi_usage(group_id,member_id,preferences) VALUES($1,$2,$3) ON CONFLICT(group_id,member_id) DO UPDATE SET preferences=excluded.preferences",
      [group, user, a.preferences],
    );
    return;
  }
  const cart = b.cartId;
  if (!cart || !b.lines.length) throw new ShoppingError("Your cart is empty.");
  if (a.kind === "deadline") {
    if (
      b.deadline &&
      b.deadline.setter !== user &&
      b.members.some((m) => m.id === b.deadline!.setter)
    )
      throw new ShoppingError("Only the deadline organizer can reschedule.");
    await db.query(
      "INSERT INTO public.nomi_deadlines(cart_id,setter,cutoff) VALUES($1,$2,$3) ON CONFLICT(cart_id) DO UPDATE SET setter=$2,cutoff=$3",
      [cart, user, Date.now() + 60000 * a.minutes],
    );
    return;
  }
  const l = b.lines.find((x) => x.id === a.line);
  if (!l?.consent) throw new ShoppingError("Refresh this cart.");
  const t = l.consent;
  if (a.kind === "unavailable") {
    if (
      user !== l.owner &&
      t.rule !== "skip" &&
      b.members.some((m) => m.id === l.owner)
    )
      throw new ShoppingError("Ask the owner to skip this item.");
    await db.query("DELETE FROM public.cart_items WHERE cart_id=$1 AND id=$2", [
      cart,
      l.id,
    ]);
    return;
  }
  const catalog = (
    await db.query("SELECT price_cents FROM public.products WHERE id=$1", [
      l.productId,
    ])
  ).rows[0].price_cents;
  if (a.kind === "quote") {
    if (l.pending && t.quote && t.quote.catalog === catalog)
      throw new ShoppingError("Waiting for the owner’s response.");
    if (a.name && t.rule === "skip")
      throw new ShoppingError(
        "No substitutes allowed. Ask the owner to skip this item.",
      );
    if (
      a.name &&
      t.rule === "lactose-free" &&
      !/\blactose[ -]free\b/i.test(a.name)
    )
      throw new ShoppingError(
        "Only a labeled lactose-free alternative can be proposed.",
      );
    // Only the owner can accept a substitute, even within budget.
    t.quote = {
      name: a.name ?? t.original,
      unit: a.unit,
      catalog,
      substitute: !!a.name,
      accepted: !a.name && a.unit <= t.cap,
    };
    await saveTerms(db, cart, l.id, t);

    return;
  }
  if (l.owner !== user)
    throw new ShoppingError("Only the item owner can decide.");
  if (a.kind === "terms") {
    if (t.quote && !t.quote.accepted)
      throw new ShoppingError(
        "A price was already proposed. Resolve it first.",
      );
    await saveTerms(db, cart, l.id, { ...t, cap: a.cap, rule: a.rule });
  } else {
    if (!l.pending)
      throw new ShoppingError("This request was already resolved.");
    if (!a.accept) {
      await db.query(
        "DELETE FROM public.cart_items WHERE cart_id=$1 AND id=$2",
        [cart, l.id],
      );
      return;
    }
    const q =
      t.quote && t.quote.catalog === catalog
        ? t.quote
        : { name: t.original, unit: catalog, substitute: false, catalog };
    await saveTerms(db, cart, l.id, { ...t, quote: { ...q, accepted: true } });
  }
}
// Claim notifications in the group transaction. Polling from multiple devices
// must never re-send an approval request for the same pending quote.
export async function decisionOwners(db: PoolClient, b: Basket) {
  const owners = new Set<number>();
  for (const l of b.lines) {
    if (!l.pending) continue;
    const result = await db.query(
      "UPDATE public.nomi_consent SET notified=$3 WHERE cart_id=$1 AND line_id=$2 AND notified IS DISTINCT FROM $3",
      [b.cartId, l.id, JSON.stringify([l.name, l.unit, l.quantity])],
    );
    if (result.rowCount) owners.add(l.owner);
  }
  return [...owners];
}
