import {
  decisionOwners,
  planningActions,
  deliveryAction,
  prepare,
  plan,
  profiles,
  writable,
} from "./planning";
import { blocked, discrepancy, recordCharge } from "./expense.service";
import { pushDecision } from "./chat-push";
import {
  PaymentAgent,
  ShoppingError,
  activeReview,
  postShares,
  publishNotice,
  saveNotice,
} from "../agents/payment/PaymentAgent";
export { ShoppingError };
import { createHash } from "node:crypto";
import { z } from "zod";
import { pool } from "../lib/db/pool";
import type { PoolClient } from "pg";
import type { AgentContext } from "../types/agentContext";
import {
  split,
  usd,
  outstanding,
  type Basket,
  type Receipt,
  type Line,
  type Member,
} from "./expense.service";

import type { PendingProductGroup } from "../lib/graph/state";
import { orderShares } from "./share-card";
import { termKey } from "./shopping-intent";
import { pushExpense } from "./chat-push";
const id = z.int().positive().max(2147483647);
const participants = z.array(id).min(1).max(500);
const version = z.string().length(64);
export const actionSchema = z.discriminatedUnion("kind", [
  ...planningActions,
  deliveryAction,
  z.object({ kind: z.literal("view") }),
  z.object({ kind: z.literal("clear"), version }),
  z.object({
    kind: z.literal("order_split"),
    order: id,
    version,
    revision: version,
    onlyLines: z.array(id).min(1).optional(),
    exceptions: z.array(z.object({ line: id, memberIds: participants })),
  }),
  z.object({
    kind: z.literal("cart_split"),
    version,
    onlyLines: z.array(id).min(1).optional(),
    exceptions: z.array(z.object({ line: id, memberIds: participants })),
  }),
  z.object({
    kind: z.literal("share_line"),
    version,
    line: id.optional(),
    sourceMessage: id.optional(),
    memberIds: participants.optional(),
  }),
  z.object({
    kind: z.literal("add"),
    product: id,
    limits: z
      .object({
        cap: z.int().min(0).max(100000000).optional(),
        rule: z.enum(["ask", "any", "skip", "lactose-free"]),
      })
      .optional(),
    quantity: id.max(999),
    unit: z.int().nonnegative(),
    shared: z.boolean().optional(),
    memberIds: participants.optional(),
    choice: z.object({ message: id, index: z.int().nonnegative() }).optional(),
    search: z.string().trim().min(1).max(160).optional(),
  }),
  z.object({
    kind: z.literal("edit"),
    line: id,
    quantity: z.int().min(0).max(999),
    shared: z.boolean().optional(),
    memberIds: participants.optional(),
    version,
  }),
  z.object({ kind: z.literal("common"), version, shared: z.boolean() }),
  z.object({ kind: z.literal("review"), version }),
  z.object({
    kind: z.enum(["continue", "claim", "release", "dismiss"]),
    version,
    token: z.uuid(),
  }),
  z.object({
    kind: z.literal("checkout"),
    version,
    token: z.uuid(),
    method: z.enum(["card", "cash", "other", "stripe_test"]),
    address: z.string().trim().min(5).max(250).optional(),
    approved: z.literal(true),
  }),
  z.object({ kind: z.literal("split"), order: id.optional() }),
  z.object({ kind: z.literal("confirm_split"), order: id }),
  z.object({ kind: z.literal("cancel"), order: id }),
  z.object({
    kind: z.literal("paid"),
    reportExcess: z.literal(true).optional(),
    order: id,
    totals: z.array(z.int().min(0).max(100000000)).optional(),
    fee: z.int().min(0).max(1000000),
  }),
  z.object({
    kind: z.literal("report"),
    order: id.optional(),
    payee: z.string().trim().min(1).max(70),
    cents: z.int().positive(),
  }),
  z.object({ kind: z.literal("decline"), order: id, member: id }),
  z.object({ kind: z.literal("receive"), order: id, member: id }),
]);
export type Action = z.infer<typeof actionSchema>;

const stale = "The cart changed. Refresh and review it again.";
export function fingerprint(b: Basket) {
  return createHash("sha256").update(JSON.stringify(b)).digest("hex");
}
export function orderRevision(order: Receipt) {
  return createHash("sha256")
    .update(JSON.stringify({ ...order, revision: undefined }))
    .digest("hex");
}

async function basket(
  db: PoolClient,
  { groupId, userId }: AgentContext,
): Promise<Basket> {
  const members = (
    await db.query<Member>(
      `SELECT u.id::int,u.name FROM public.household_group_members gm JOIN public.users u ON u.id=gm.user_id WHERE gm.group_id=$1 ORDER BY u.id FOR SHARE OF gm`,
      [groupId],
    )
  ).rows;
  if (!members.some((m) => m.id === userId))
    throw new ShoppingError("Group access denied.");
  const cartId =
    Number(
      (
        await db.query(
          "SELECT id FROM public.carts WHERE group_id=$1 AND status='active' FOR UPDATE",
          [groupId],
        )
      ).rows[0]?.id,
    ) || null;
  const lines = cartId
    ? (
        await db.query<Line>(
          `SELECT i.id::int,i.product_id::int AS "productId",concat_ws(' ',p.brand,p.name,p.pack_size) AS name,p.price_cents::int AS unit, CASE WHEN to_jsonb(p)->>'category' IN ('dairy','produce','meat','seafood','bakery') THEN true END AS perishable,i.quantity::int,i.added_by::int AS owner,p.image_url AS "imageUrl",
 (SELECT member_ids FROM public.nomi_shared_lines WHERE cart_id=i.cart_id AND item_id=i.id) AS "memberIds",
 EXISTS (SELECT 1 FROM public.nomi_shared_lines s WHERE s.cart_id=i.cart_id AND s.item_id=i.id) AS shared
 FROM public.cart_items i JOIN public.products p ON p.id=i.product_id WHERE i.cart_id=$1 ORDER BY i.id FOR SHARE OF p`,
          [cartId],
        )
      ).rows
    : [];
  for (const l of lines) if (!l.perishable) delete l.perishable;
  return prepare(db, groupId, { cartId, members, lines });
}

async function receipts(db: PoolClient, group: number) {
  return (
    await db.query<Receipt>(
      `SELECT id,payer_id AS payer,ordered_by AS "orderedBy",payment_mode AS mode,coalesce(receipt,basket) AS basket,status,fee_cents AS fee,created_at AS created,
 EXISTS(SELECT 1 FROM public.nomi_expense_shares WHERE order_id=o.id) AS "expensePosted",
 ARRAY(SELECT member_id FROM public.nomi_repayments WHERE order_id=o.id) AS received
 FROM public.nomi_orders o WHERE group_id=$1 ORDER BY id DESC`,
      [group],
    )
  ).rows;
}

export function validRecipients(b: Basket, ids?: number[] | null) {
  return (
    !ids ||
    (ids.length > 0 &&
      new Set(ids).size === ids.length &&
      ids.every((id) => b.members.some((m) => m.id === id)))
  );
}
async function setSplit(
  db: PoolClient,
  b: Basket,
  cart: number,
  line: number,
  shared: boolean,
  ids?: number[],
) {
  if (!validRecipients(b, ids) || (!shared && ids))
    throw new ShoppingError("Choose current group members.");
  if (shared)
    await db.query(
      `INSERT INTO public.nomi_shared_lines(cart_id,item_id,member_ids) VALUES ($1,$2,$3)
 ON CONFLICT(cart_id,item_id) DO UPDATE SET member_ids=excluded.member_ids`,
      [cart, line, ids ?? null],
    );
  else
    await db.query(
      "DELETE FROM public.nomi_shared_lines WHERE cart_id=$1 AND item_id=$2",
      [cart, line],
    );
}

async function addCartItem(
  db: PoolClient,
  { groupId, userId }: AgentContext,
  b: Basket,
  a: Extract<Action, { kind: "add" }>,
) {
  writable(b);
  if (
    b.lines.some(
      (l) =>
        l.owner === userId &&
        l.productId === a.product &&
        (l.pending || l.consent?.quote),
    )
  )
    throw new ShoppingError("Resolve the existing quote before adding more.");
  let limits = a.limits;
  let term = a.search;
  let shared = a.shared;
  let members = a.memberIds;
  if (a.choice) {
    const { rows } = await db.query<{ suggestions: PendingProductGroup[] }>(
      `SELECT metadata->'suggestions' AS suggestions FROM public.messages
    WHERE thread_id=$1 AND role='assistant' AND metadata->>'reply_to_message_id'=$2
    AND NOT EXISTS (SELECT 1 FROM public.nomi_orders WHERE group_id=$3 AND created_at>=messages.created_at)
    ORDER BY id DESC LIMIT 1`,
      ["group_" + groupId, String(a.choice.message), groupId],
    );
    const option = rows[0]?.suggestions?.find(
      (c) =>
        c.itemIndex === a.choice?.index &&
        c.groupId === groupId &&
        c.requestedByUserId === userId &&
        c.sourceMessageId === a.choice?.message,
    );
    if (
      !option ||
      !option.expiresAt ||
      !(Date.parse(option.expiresAt) > Date.now()) ||
      !option.products.some(
        (p) => p.id === a.product && p.price_cents === a.unit,
      )
    )
      throw new ShoppingError("These options expired. Search again.");
    limits = option.limits;
    term = option.itemHint;
    shared = option.shared || a.shared || undefined;
    members = a.shared ? a.memberIds : option.memberIds;
  }
  if (
    limits &&
    b.lines.some((l) => l.owner === userId && l.productId === a.product)
  )
    throw new ShoppingError(
      "This product is already in Cart. Update its quantity and limit there.",
    );
  const product = await db.query(
    "SELECT id,name,keywords FROM public.products WHERE id=$1 AND price_cents=$2",
    [a.product, a.unit],
  );
  if (!product.rowCount)
    throw new ShoppingError("Product or price changed. Search again.");
  if (
    (b.lines.find((l) => l.owner === userId && l.productId === a.product)
      ?.quantity ?? 0) +
      a.quantity >
    999
  )
    throw new ShoppingError("Maximum quantity is 999.");
  if (term) {
    const key = termKey(term);
    const row = product.rows[0];
    const relevant =
      row.keywords?.includes(key) || row.name.toLowerCase().includes(key);
    if (a.choice || relevant) {
      const saved = await db.query(
        `INSERT INTO public.nomi_product_picks(group_id,user_id,term,product_id,message_id,item_index)
      VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,
        [
          groupId,
          userId,
          key,
          a.product,
          a.choice?.message ?? null,
          a.choice?.index ?? null,
        ],
      );
      if (!saved.rowCount)
        throw new ShoppingError(
          "Already selected. Adjust the quantity in Cart.",
        );
    }
  }
  const cart =
    b.cartId ??
    (
      await db.query(
        `INSERT INTO public.carts(group_id,status) VALUES ($1,'active') ON CONFLICT(group_id) WHERE status='active' DO UPDATE SET updated_at=now() RETURNING id`,
        [groupId],
      )
    ).rows[0].id;
  const added = await db.query(
    `INSERT INTO public.cart_items(cart_id,product_id,added_by,quantity) VALUES($1,$2,$3,$4)
 ON CONFLICT(cart_id,product_id,added_by) DO UPDATE SET quantity=cart_items.quantity+excluded.quantity,updated_at=now() RETURNING id`,
    [cart, a.product, userId, a.quantity],
  );
  await db.query(
    "INSERT INTO public.nomi_consent(cart_id,line_id,terms) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",
    [
      cart,
      added.rows[0].id,
      {
        original: product.rows[0].name,
        cap: limits?.cap ?? a.unit,
        rule: limits?.rule ?? "ask",
      },
    ],
  );
  if (shared !== undefined || members)
    await setSplit(db, b, cart, added.rows[0].id, shared ?? true, members);
  return cart;
}

// Consume the offer and add its exact matches in one transaction. Simultaneous
// taps share the checkout lock. An invalid product rolls the entire batch back.
export async function addRecipeProducts(
  ctx: AgentContext,
  products: { id: number; price_cents: number }[],
  offerMessageId?: number,
  shared?: boolean,
) {
  if (
    products.length > 30 ||
    new Set(products.map((p) => p.id)).size !== products.length
  )
    throw new ShoppingError("Check the number of distinct ingredients.");
  return transaction(async (db) => {
    await db.query("SELECT pg_advisory_xact_lock(7641,$1::int)", [ctx.groupId]);
    const b = await basket(db, ctx);
    if (offerMessageId !== undefined) {
      const taken = await db.query(
        `UPDATE public.messages SET metadata=metadata-'recipeOffer'
         WHERE (id=$1 OR metadata->'recipeOffer'->>'root'=$1::bigint::text) AND thread_id=$2 AND role='assistant'
           AND metadata->'recipeOffer'->>'userId'=$3
           AND (metadata->'recipeOffer'->>'expiresAt')::bigint > $4
           AND NOT EXISTS (SELECT 1 FROM public.nomi_orders
             WHERE group_id=$5 AND created_at>=messages.created_at)`,
        [
          offerMessageId,
          "group_" + ctx.groupId,
          String(ctx.userId),
          Date.now(),
          ctx.groupId,
        ],
      );
      if (!taken.rowCount)
        throw new ShoppingError(
          "That recipe offer expired or was already used. Check your cart before adding more.",
        );
    }
    for (const product of products) {
      b.cartId = await addCartItem(db, ctx, b, {
        kind: "add",
        product: id.parse(product.id),
        unit: product.price_cents,
        quantity: 1,
        shared,
      });
    }
    if (products.length)
      await db.query("DELETE FROM public.nomi_checkout WHERE group_id=$1", [
        ctx.groupId,
      ]);
  });
}

async function execute(db: PoolClient, ctx: AgentContext, a: Action) {
  const { groupId, userId } = ctx;
  // Serialize all dashboard decisions for a group, including creation of the first cart.
  await db.query("SELECT pg_advisory_xact_lock(7641,$1::int)", [groupId]);
  const b = await basket(db, ctx);
  if ("version" in a && a.version !== fingerprint(b))
    throw new ShoppingError(stale);
  let notice: Record<string, unknown> | undefined;
  let sharedLineId: number | undefined;
  let posted = false;
  const agent = new PaymentAgent();
  let report: { name: string; order: number } | undefined;
  if (
    [
      "add",
      "clear",
      "share_line",
      "cart_split",
      "common",
      "edit",
      "terms",
      "deadline",
      "usage",
    ].includes(a.kind)
  )
    writable(b);
  if (["checkout", "review", "continue", "claim"].includes(a.kind)) {
    if (b.deadline && b.deadline.cutoff > Date.now())
      throw new ShoppingError(
        "Wait until the deadline or ask the organizer to freeze now.",
      );
    if (b.lines.some((l) => l.pending))
      throw new ShoppingError(
        "Waiting for item owners to approve or skip changes in Cart.",
      );
    if (blocked(b))
      throw new ShoppingError(
        "An item has no eligible members. Adjust its split before checkout.",
      );
  }
  if (
    a.kind === "unavailable" ||
    a.kind === "quote" ||
    a.kind === "decision" ||
    a.kind === "terms" ||
    a.kind === "usage" ||
    a.kind === "deadline"
  ) {
    await plan(db, groupId, userId, b, a);
  } else if (a.kind === "report") {
    const matched = b.members.filter((m) =>
      [m.name.toLowerCase(), m.name.toLowerCase().split(" ")[0]].includes(
        a.payee.toLowerCase(),
      ),
    );
    if (matched.length !== 1)
      throw new ShoppingError("Use the full name of one group member.");
    const candidates = (await receipts(db, groupId)).filter(
      (o) =>
        o.mode !== "stripe_test" &&
        o.payer === matched[0].id &&
        (!a.order || o.id === a.order) &&
        outstanding(o).some((s) => s.id === userId && s.cents === a.cents),
    );
    if (candidates.length !== 1)
      throw new ShoppingError(
        "I need one matching unpaid share. Include the exact amount and order number, for example “I paid Jainam $10 for order #42”.",
      );
    const order = candidates[0].id;
    await db.query(
      "INSERT INTO public.nomi_repayment_claims(order_id,member_id,cents) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",
      [order, userId, a.cents],
    );
    report = { name: matched[0].name, order };
  } else if (a.kind === "order_split" || a.kind === "delivery") {
    // The group lock also serializes payment, expense posting and repayment.
    const order = (await receipts(db, groupId)).find((o) => o.id === a.order);
    if (!order || order.status === "cancelled" || order.mode === "stripe_test")
      throw new ShoppingError("That order isn't available for split changes.");
    if (!order.basket.members.some((m) => m.id === userId))
      throw new ShoppingError(
        "Only original order members can change this split.",
      );
    if (orderRevision(order) !== a.revision)
      throw new ShoppingError(
        "The order changed. Review its split and try again.",
      );
    if (order.expensePosted && order.payer !== userId)
      throw new ShoppingError(
        "Expenses are already posted. Ask the payer to make this correction for order #" +
          order.id +
          ".",
      );
    let revised: Basket;
    if (a.kind === "delivery") {
      if (order.status !== "paid" || order.payer !== userId)
        throw new ShoppingError("Only the payer can reconcile a paid order.");
      const items = new Map(a.items.map((d) => [d.line, d]));
      if (
        items.size !== a.items.length ||
        items.size !== order.basket.lines.length
      )
        throw new ShoppingError("Check every delivery line.");
      revised = {
        ...order.basket,
        lines: order.basket.lines.map((l) => {
          const d = items.get(l.id);
          if (!d || d.quantity > l.quantity || d.refunded > d.charged)
            throw new ShoppingError("Check quantities and refunds.");
          const { net } = discrepancy(l, d);
          return { ...l, delivery: d, actualCents: net };
        }),
      };
      if (!split(revised).total && order.fee) revised.feeOwner = order.payer;
      else delete revised.feeOwner;
    } else {
      const scope = new Set(a.onlyLines ?? order.basket.lines.map((l) => l.id));
      const exceptions = new Map(
        a.exceptions.map((e) => [e.line, e.memberIds]),
      );
      if (
        !scope.size ||
        exceptions.size !== a.exceptions.length ||
        [...scope].some((id) => !order.basket.lines.some((l) => l.id === id)) ||
        a.exceptions.some(
          (e) =>
            !scope.has(e.line) || !validRecipients(order.basket, e.memberIds),
        )
      )
        throw new ShoppingError("Check the order items and participants.");
      revised = {
        ...order.basket,
        lines: order.basket.lines.map((l) =>
          scope.has(l.id)
            ? { ...l, shared: true, memberIds: exceptions.get(l.id) ?? null }
            : l,
        ),
      };
    }
    if (blocked(revised))
      throw new ShoppingError("No eligible members for this split.");
    const { shares } = split(revised, order.fee);
    const locked = await db.query<{ member_id: number; cents: number }>(
      "SELECT member_id,cents FROM public.nomi_repayments WHERE order_id=$1 UNION ALL SELECT member_id,cents FROM public.nomi_repayment_claims WHERE order_id=$1",
      [order.id],
    );
    if (
      locked.rows.some(
        (r) => shares.find((s) => s.id === r.member_id)?.cents !== r.cents,
      )
    )
      throw new ShoppingError(
        "This would change a pending or settled repayment. The split was left unchanged.",
      );
    // Keep the original checkout basket intact. Payment copies the latest
    // allocation into the receipt, including any actual line totals.
    await db.query(
      "UPDATE public.nomi_orders SET receipt=$3 WHERE group_id=$1 AND id=$2",
      [groupId, order.id, revised],
    );
    if (order.expensePosted) {
      const updated = await db.query(
        "UPDATE public.nomi_expense_shares e SET cents=s.cents FROM jsonb_to_recordset($2::jsonb) s(id int,cents int) WHERE e.order_id=$1 AND e.member_id=s.id",
        [order.id, JSON.stringify(shares)],
      );
      if (updated.rowCount !== shares.length)
        throw new ShoppingError(
          "Couldn't verify the saved balances. The split was left unchanged.",
        );
    }
  } else if (a.kind === "split" || a.kind === "confirm_split") {
    const orders = await receipts(db, groupId);
    const order = a.order ? orders.find((o) => o.id === a.order) : orders[0];
    if (!order)
      throw new ShoppingError("I couldn't find that order in this group.");
    if (order.status !== "paid")
      throw new ShoppingError(
        order.status === "cancelled"
          ? "That order was cancelled. No expenses were added."
          : "Payment is still pending for order #" +
              order.id +
              ". The payer can review the split after payment.",
      );
    if (order.mode === "stripe_test")
      throw new ShoppingError("Test payments cannot create expenses.");
    if (a.kind === "confirm_split") {
      if (order.payer !== userId)
        throw new ShoppingError("Only the payer can confirm this expense.");
      if (!order.expensePosted)
        posted = await postShares(db, order.id, order.basket, order.fee);
    }
  } else if (
    a.kind === "review" ||
    a.kind === "continue" ||
    a.kind === "claim" ||
    a.kind === "release" ||
    a.kind === "dismiss"
  ) {
    if (!b.lines.length) throw new ShoppingError("Your cart is empty.");
    if (
      b.lines.some(
        (l) =>
          !b.members.some((m) => m.id === l.owner) ||
          !validRecipients(b, l.memberIds),
      )
    )
      throw new ShoppingError(
        "Update items and splits for members who left before reviewing the order.",
      );
    split(b);
    await agent.advance(
      db,
      groupId,
      userId,
      a.version,
      a.kind,
      "token" in a ? a.token : undefined,
    );
  } else if (a.kind === "add") {
    await addCartItem(db, ctx, b, a);
  } else if (a.kind === "clear" && b.cartId) {
    await db.query("DELETE FROM public.nomi_shared_lines WHERE cart_id=$1", [
      b.cartId,
    ]);
    await db.query("DELETE FROM public.cart_items WHERE cart_id=$1", [
      b.cartId,
    ]);
  } else if (a.kind === "share_line") {
    let lineId = a.line;
    if (!lineId && a.sourceMessage) {
      // A card click is recorded separately from chat. Only accept the latest
      // pick from this member's previous turn if that exact cart line is intact.
      const { rows } = await db.query<{ id: number }>(
        `
        WITH pick AS (
          SELECT product_id, message_id, picked_at FROM public.nomi_product_picks
          WHERE group_id=$1 AND user_id=$2 ORDER BY id DESC LIMIT 1
        )
        SELECT i.id::int FROM pick JOIN public.cart_items i
          ON i.product_id=pick.product_id AND i.updated_at=pick.picked_at
        WHERE i.cart_id=$3 AND i.added_by=$2 AND pick.picked_at>now()-interval '15 minutes'
          AND pick.message_id=(SELECT id FROM public.messages WHERE thread_id=$4
            AND sender_id=$5 AND role='user' AND id<$6 ORDER BY id DESC LIMIT 1)
          AND NOT EXISTS (SELECT 1 FROM public.cart_items newer WHERE newer.cart_id=$3
            AND newer.added_by=$2 AND newer.updated_at>pick.picked_at)`,
        [
          groupId,
          userId,
          b.cartId,
          "group_" + groupId,
          String(userId),
          a.sourceMessage,
        ],
      );
      lineId = rows[0]?.id;
    }
    const item = b.lines.find((l) => l.owner === userId && l.id === lineId);
    if (!item || !b.cartId)
      throw new ShoppingError(
        "Which item you added should I split? Please use the product name.",
      );
    await setSplit(db, b, b.cartId, item.id, true, a.memberIds);
    sharedLineId = item.id;
  } else if (a.kind === "cart_split") {
    if (!b.cartId || !b.lines.length)
      throw new ShoppingError("Your cart is empty.");
    const exceptions = new Map(a.exceptions.map((e) => [e.line, e.memberIds]));
    const scope = new Set(a.onlyLines ?? b.lines.map((l) => l.id));
    if (
      !scope.size ||
      [...scope].some((id) => !b.lines.some((l) => l.id === id)) ||
      exceptions.size !== a.exceptions.length ||
      a.exceptions.some(
        (e) => !scope.has(e.line) || !validRecipients(b, e.memberIds),
      )
    )
      throw new ShoppingError("Check the items and group members.");
    for (const line of scope)
      await setSplit(db, b, b.cartId, line, true, exceptions.get(line));
  } else if (a.kind === "common") {
    for (const line of b.lines.filter((l) => l.owner === userId))
      await setSplit(db, b, b.cartId!, line.id, a.shared);
  } else if (a.kind === "edit") {
    const item = b.lines.find((l) => l.id === a.line);
    if (
      !item ||
      (item.owner !== userId &&
        (a.quantity > 0
          ? a.shared !== undefined || a.memberIds !== undefined
          : !(item.shared && !item.memberIds) &&
            b.members.some((m) => m.id === item.owner)))
    )
      throw new ShoppingError("You can only edit your own items.");
    if (a.quantity && item.owner !== userId && a.quantity !== item.quantity)
      throw new ShoppingError("Only the owner can change quantity.");
    if (a.quantity && item.consent?.quote && item.quantity !== a.quantity)
      throw new ShoppingError(
        "Remove the quoted line and add it again to change quantity.",
      );
    if (!a.quantity)
      await db.query(
        "DELETE FROM public.cart_items WHERE id=$1 AND cart_id=$2",
        [a.line, b.cartId],
      );
    else
      await db.query(
        "UPDATE public.cart_items SET quantity=$3,updated_at=now() WHERE id=$1 AND cart_id=$2",
        [a.line, b.cartId, a.quantity],
      );
    // A quantity-only cart edit leaves Nomi's saved participants untouched.
    if (!a.quantity || a.shared !== undefined)
      await setSplit(
        db,
        b,
        b.cartId!,
        a.line,
        !!a.quantity && !!a.shared,
        a.quantity ? a.memberIds : undefined,
      );
  } else if (a.kind === "checkout") {
    if (!b.lines.length || !b.cartId)
      throw new ShoppingError("Your cart is empty.");
    if (b.lines.some((l) => !b.members.some((m) => m.id === l.owner)))
      throw new ShoppingError(
        "Remove items from former members before checkout.",
      );
    if (b.lines.some((l) => !validRecipients(b, l.memberIds)))
      throw new ShoppingError(
        "Update splits for members who left before checkout.",
      );
    split(b);
    const review = await agent.advance(
      db,
      groupId,
      userId,
      a.version,
      "checkout",
      a.token,
    );
    const stripe = a.method === "stripe_test";
    if (stripe && !stripeEnabled())
      throw new ShoppingError("Stripe test checkout isn't configured.");
    if (a.address && /(?:\d[ -]?){13,19}/.test(a.address))
      throw new ShoppingError("Don't enter card numbers in your address.");
    const {
      rows: [placed],
    } = await db.query(
      "INSERT INTO public.nomi_orders(group_id,cart_id,payer_id,basket,ordered_by,payment_mode) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id",
      [
        groupId,
        b.cartId,
        userId,
        b,
        review!.initiator,
        stripe ? "stripe_test" : "external",
      ],
    );
    await db.query(
      "INSERT INTO public.nomi_order_details(order_id,method,delivery_address) VALUES ($1,$2,$3)",
      [placed.id, a.method, a.address ?? null],
    );
    notice = await saveNotice(
      db,
      groupId,
      "Nomi order #" +
        placed.id +
        " approved · " +
        usd(split(b).total) +
        ". Waiting for " +
        b.members.find((m) => m.id === userId)!.name +
        (stripe
          ? " to complete a Stripe test payment."
          : " to confirm the external receipt."),
    );
    await db.query("DELETE FROM public.nomi_shared_lines WHERE cart_id=$1", [
      b.cartId,
    ]);
    await db.query(
      "UPDATE public.carts SET status='completed',updated_at=now() WHERE id=$1",
      [b.cartId],
    );
  } else if (
    a.kind === "paid" ||
    a.kind === "cancel" ||
    a.kind === "receive" ||
    a.kind === "decline"
  ) {
    const order = (await receipts(db, groupId)).find(
      (o) => o.id === a.order && o.payer === userId,
    );
    if (!order)
      throw new ShoppingError("Only the payer can update this order.");
    if (order.mode === "stripe_test" && a.kind === "receive")
      throw new ShoppingError("Test payments have no real debts.");
    if (a.kind === "decline") {
      await db.query(
        "DELETE FROM public.nomi_repayment_claims WHERE order_id=$1 AND member_id=$2",
        [order.id, a.member],
      );
    } else if (a.kind === "receive") {
      const debt = outstanding(order).find((s) => s.id === a.member);
      if (!debt)
        throw new ShoppingError("No outstanding payment for this member.");
      await db.query(
        "INSERT INTO public.nomi_repayments(order_id,member_id,cents) VALUES($1,$2,$3)",
        [order.id, a.member, debt.cents],
      );
      await db.query(
        "DELETE FROM public.nomi_repayment_claims WHERE order_id=$1 AND member_id=$2",
        [order.id, a.member],
      );
      notice = await saveNotice(
        db,
        groupId,
        "Repayment confirmed for order #" +
          order.id +
          ". " +
          debt.name +
          " settled " +
          usd(debt.cents) +
          " with " +
          b.members.find((m) => m.id === userId)!.name +
          ".",
      );
    } else {
      if (order.mode === "stripe_test")
        throw new ShoppingError(
          "Use Stripe test checkout to complete this order. Unpaid sessions expire automatically.",
        );
      if (order.status !== "placed")
        throw new ShoppingError("This order is already closed.");
      if (a.kind === "cancel")
        await db.query(
          "UPDATE public.nomi_orders SET status='cancelled' WHERE id=$1",
          [order.id],
        );
      else {
        if (a.totals && a.totals.length !== order.basket.lines.length)
          throw new ShoppingError("Check each receipt line.");
        const receipt = {
          ...order.basket,
          lines: order.basket.lines.map((line, i) =>
            recordCharge(line, a.totals?.[i] ?? line.unit * line.quantity),
          ),
        };
        if (receipt.lines.some((l) => l.delivery) && !a.reportExcess)
          throw new ShoppingError(
            "A total exceeds the approved limit. Update the app to report an overcharge separately.",
          );
        if (!split(receipt).total)
          throw new ShoppingError("Cancel the order if nothing was purchased.");
        split(receipt, a.fee);
        await db.query(
          "UPDATE public.nomi_orders SET status='paid',paid_at=now(),fee_cents=$2,receipt=$3 WHERE id=$1",
          [order.id, a.fee, receipt],
        );
        notice = await saveNotice(
          db,
          groupId,
          orderShares({
            ...order,
            status: "paid",
            basket: receipt,
            fee: a.fee,
          }),
        );
      }
    }
  }
  const current = a.kind === "view" ? b : await basket(db, ctx);
  if (a.kind === "share_line") {
    if (blocked(current))
      throw new ShoppingError("No eligible members. Check usage in Cart.");
    const saved = current.lines.find((l) => l.id === sharedLineId);
    if (
      !saved?.shared ||
      JSON.stringify(saved.memberIds ?? null) !==
        JSON.stringify(a.memberIds ?? null)
    )
      throw new ShoppingError(
        "The split could not be verified. Check the cart.",
      );
  }
  if (a.kind === "cart_split") {
    const expected = new Map(a.exceptions.map((e) => [e.line, e.memberIds]));
    const previous = new Map(b.lines.map((l) => [l.id, l]));
    const scope = a.onlyLines && new Set(a.onlyLines);
    if (
      current.lines.length !== b.lines.length ||
      current.lines.some((l) => {
        const original = previous.get(l.id);
        const changed = !scope || scope.has(l.id);
        return (
          !original ||
          l.shared !== (changed ? true : original.shared) ||
          JSON.stringify(l.memberIds ?? null) !==
            JSON.stringify(
              (changed ? expected.get(l.id) : original.memberIds) ?? null,
            )
        );
      })
    )
      throw new ShoppingError("Unable to verify all shares. No cart change.");
    if (blocked(current))
      throw new ShoppingError("No eligible members. Check usage in Cart.");
    split(current);
  }
  // A fully skipped round must not leave the next shopping trip frozen.
  if (current.deadline && !current.lines.length) {
    await db.query("DELETE FROM public.nomi_deadlines WHERE cart_id=$1", [
      current.cartId,
    ]);
    delete current.deadline;
  }
  const currentVersion = fingerprint(current);
  const priorReview =
    (a.kind === "cart_split" || a.kind === "share_line") &&
    currentVersion !== a.version
      ? await activeReview(db, groupId, a.version)
      : undefined;
  if (currentVersion !== fingerprint(b))
    await db.query("DELETE FROM public.nomi_checkout WHERE group_id=$1", [
      groupId,
    ]);
  if (priorReview && !blocked(current))
    await agent.advance(
      db,
      groupId,
      priorReview.initiator,
      currentVersion,
      "review",
    );
  const claims = (
    await db.query<{
      order: number;
      member: number;
      cents: number;
      name: string;
    }>(
      `SELECT c.order_id AS "order",c.member_id AS member,c.cents,u.name FROM public.nomi_repayment_claims c JOIN public.nomi_orders o ON c.order_id=o.id JOIN public.users u ON c.member_id=u.id WHERE o.group_id=$1 AND o.payer_id=$2 AND o.status='paid'`,
      [groupId, userId],
    )
  ).rows;
  return {
    notifyOwner: await decisionOwners(db, current),
    preferences: (await profiles(db, groupId)).get(userId),
    claims,
    sharedLineId,
    report,
    notice,
    posted,
    review: await activeReview(db, groupId, currentVersion),
    stripeEnabled: stripeEnabled(),
    basket: current,
    version: currentVersion,
    orders: await receipts(db, groupId),
  };
}
export function stripeEnabled() {
  return (
    !!process.env.STRIPE_SECRET_KEY?.startsWith("sk_test_") &&
    !!process.env.STRIPE_WEBHOOK_SECRET &&
    !!process.env.APP_ORIGIN
  );
}
export type ShoppingState = Omit<
  Awaited<ReturnType<typeof execute>>,
  "notice" | "notifyOwner"
>;
async function transaction<T>(work: (db: PoolClient) => Promise<T>) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    const result = await work(db);
    await db.query("COMMIT");
    return result;
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally {
    db.release();
  }
}

export async function shopping(
  ctx: AgentContext,
  action: Action = { kind: "view" },
) {
  const { notice, notifyOwner, ...state } = await transaction((db) =>
    execute(db, ctx, actionSchema.parse(action)),
  );
  await Promise.all(notifyOwner.map((id) => pushDecision(ctx, id)));
  for (const o of state.orders) o.revision = orderRevision(o);
  if (state.posted && action.kind === "confirm_split")
    await pushExpense(ctx, action.order);
  if (notice) await publishNotice(notice);
  return state;
}
