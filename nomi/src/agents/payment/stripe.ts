import { createHmac, timingSafeEqual } from "node:crypto";
import { pool } from "../../lib/db/pool";
import { split, type Receipt } from "../../services/expense.service";
import { stripeEnabled } from "../../services/order.service";
import { saveNotice, publishNotice, ShoppingError } from "./PaymentAgent";
import type { AgentContext } from "../../types/agentContext";
import { z } from "zod";

export function signedPayload(
  body: string,
  header: string,
  key: string,
  now = Date.now(),
) {
  const parts = header.split(",").map((s) => s.trim());
  const stamp = parts.find((v) => v.startsWith("t="))?.slice(2);
  if (
    !stamp ||
    !/^\d+$/.test(stamp) ||
    Math.abs(now / 1000 - Number(stamp)) > 300
  )
    return false;
  const expected = createHmac("sha256", key)
    .update(stamp + "." + body)
    .digest();
  return parts.some(
    (v) =>
      /^v1=[a-f0-9]{64}$/.test(v) &&
      timingSafeEqual(expected, Buffer.from(v.slice(3), "hex")),
  );
}

const sessionSchema = z.object({
  id: z.string().startsWith("cs_test_"),
  livemode: z.literal(false),
  currency: z.literal("usd"),
  amount_total: z.number().int(),
  mode: z.literal("payment"),
  payment_status: z.string(),
  status: z.string(),
  metadata: z.object({ attempt: z.string() }),
  url: z.string().nullable().optional(),
});
type Session = z.infer<typeof sessionSchema>;
type PaymentOrder = Receipt & {
  group_id: number;
  payment_attempt: string;
  stripe_session: string | null;
};
const columns =
  "id,group_id,payer_id AS payer,status,basket,fee_cents AS fee,payment_attempt,stripe_session,payment_mode AS mode";
export function matchesSession(order: PaymentOrder, s: Session) {
  return (
    order.mode === "stripe_test" &&
    order.payment_attempt === s.metadata.attempt &&
    order.stripe_session === s.id &&
    split(order.basket, order.fee).total === s.amount_total
  );
}
export async function hostedPayment(ctx: AgentContext, order: number) {
  if (!stripeEnabled())
    throw new ShoppingError("Stripe test checkout is unavailable.");
  const {
    rows: [o],
  } = await pool.query<PaymentOrder>(
    "SELECT " +
      columns +
      " FROM public.nomi_orders WHERE group_id=$1 AND payer_id=$2 AND id=$3 AND payment_mode='stripe_test' AND status='placed' AND EXISTS(SELECT 1 FROM public.household_group_members WHERE group_id=$1 AND user_id=$2)",
    [ctx.groupId, ctx.userId, order],
  );
  if (!o) throw new ShoppingError("No pending test payment for this account.");
  const redirect = new URL(
    "/dashboard?groupId=" + ctx.groupId,
    process.env.APP_ORIGIN,
  ).href;
  const headers = { Authorization: "Bearer " + process.env.STRIPE_SECRET_KEY };
  const base = "https://api.stripe.com/v1/checkout/sessions";
  const res = o.stripe_session
    ? await fetch(base + "/" + encodeURIComponent(o.stripe_session), {
        headers,
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
      })
    : await fetch(base, {
        method: "POST",
        headers: { ...headers, "Idempotency-Key": "nomi-" + o.payment_attempt },
        signal: AbortSignal.timeout(10000),
        body: new URLSearchParams({
          mode: "payment",
          "payment_method_types[0]": "card",
          "metadata[attempt]": o.payment_attempt,
          "line_items[0][quantity]": "1",
          "line_items[0][price_data][currency]": "usd",
          "line_items[0][price_data][unit_amount]": String(
            split(o.basket).total,
          ),
          "line_items[0][price_data][product_data][name]":
            "Nomi test order #" + o.id,
          success_url: redirect,
          cancel_url: redirect,
        }),
      });
  if (!res.ok)
    throw new ShoppingError(
      "Stripe could not open checkout. Retry from the same order.",
    );
  const s = sessionSchema.parse(await res.json());
  if (!matchesSession({ ...o, stripe_session: o.stripe_session ?? s.id }, s))
    throw new ShoppingError("Checkout details changed.");
  if (!o.stripe_session) {
    const saved = await pool.query(
      "UPDATE public.nomi_orders SET stripe_session=$1 WHERE id=$2 AND status='placed' AND (stripe_session IS NULL OR stripe_session=$1)",
      [s.id, o.id],
    );
    if (!saved.rowCount)
      throw new ShoppingError("This order has already changed.");
  }
  if (s.status === "complete" || s.status === "expired") {
    await reconcile(s);
    return null;
  }
  if (!s.url || new URL(s.url).origin !== "https://checkout.stripe.com")
    throw new ShoppingError("Invalid payment link.");
  return s.url;
}

export async function reconcile(raw: unknown) {
  const parsed = sessionSchema.safeParse(raw);
  if (!parsed.success) return;
  const s = parsed.data;
  if (
    s.status !== "expired" &&
    !(s.status === "complete" && s.payment_status === "paid")
  )
    return;
  const db = await pool.connect();
  let message;
  try {
    await db.query("BEGIN");
    const {
      rows: [o],
    } = await db.query<PaymentOrder>(
      "SELECT " +
        columns +
        " FROM public.nomi_orders WHERE stripe_session=$1 AND status='placed' FOR UPDATE",
      [s.id],
    );
    if (o && matchesSession(o, s)) {
      if (s.status === "expired") {
        await db.query(
          "UPDATE public.nomi_orders SET status='cancelled' WHERE id=$1",
          [o.id],
        );
        message = await saveNotice(
          db,
          o.group_id,
          "Test checkout expired for order #" + o.id + ". No expenses added.",
        );
      } else {
        await db.query(
          "UPDATE public.nomi_orders SET status='paid',paid_at=now(),receipt=basket WHERE id=$1",
          [o.id],
        );
        message = await saveNotice(
          db,
          o.group_id,
          `Test payment completed for order #${o.id}. No expense recorded.`,
        );
      }
    }
    await db.query("COMMIT");
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally {
    db.release();
  }
  if (message) await publishNotice(message);
}
