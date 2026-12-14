import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import type { ShareCard } from "../../services/share-card";
import type { Basket } from "../../services/expense.service";
import { split, usd } from "../../services/expense.service";

export class ShoppingError extends Error {}
export type Review = {
  token: string;
  initiator: number;
  phase: "review" | "payer" | "approval";
  payer: number | null;
  version: string;
};
export type Step =
  | "review"
  | "continue"
  | "claim"
  | "release"
  | "dismiss"
  | "checkout";

export function transition(
  current: Review | undefined,
  step: Step,
  user: number,
  version: string,
  token?: string,
): Review | undefined {
  if (step === "review")
    return (
      current ?? {
        initiator: user,
        phase: "review",
        payer: null,
        version,
        token: randomUUID(),
      }
    );
  if (!current || current.version !== version || current.token !== token)
    throw new ShoppingError(
      "This review expired or the cart changed. Say “place order” to review it again.",
    );
  const own = current.initiator === user;
  if (step === "dismiss" && own) return undefined;
  if (step === "continue" && own && current.phase === "review")
    return { ...current, phase: "payer" };
  if (step === "claim" && current.phase === "payer")
    return { ...current, phase: "approval", payer: user, token: randomUUID() };
  if (
    step === "release" &&
    current.phase === "approval" &&
    current.payer === user
  )
    return { ...current, phase: "payer", payer: null, token: randomUUID() };
  if (
    step === "checkout" &&
    current.phase === "approval" &&
    current.payer === user
  )
    return undefined;
  throw new ShoppingError(
    "Only the requester can continue the review. Only the selected payer can approve or release payment.",
  );
}

export async function activeReview(
  db: PoolClient,
  group: number,
  version: string,
) {
  const { rows } = await db.query<Review>(
    "SELECT token,initiator,phase,payer,version FROM public.nomi_checkout WHERE group_id=$1 AND expires_at>now() AND version=$2",
    [group, version],
  );
  return rows[0] as Review | undefined;
}

export class PaymentAgent {
  async advance(
    db: PoolClient,
    group: number,
    user: number,
    version: string,
    step: Step,
    token?: string,
  ) {
    const current = await activeReview(db, group, version);
    const next = transition(current, step, user, version, token);
    if (next)
      await db.query(
        `INSERT INTO public.nomi_checkout(group_id,token,initiator,phase,payer,version,expires_at)
 VALUES ($1,$2,$3,$4,$5,$6,now()+interval '30 minutes')
 ON CONFLICT(group_id) DO UPDATE SET token=excluded.token,initiator=excluded.initiator,phase=excluded.phase,payer=excluded.payer,version=excluded.version,expires_at=excluded.expires_at`,
        [
          group,
          next.token,
          next.initiator,
          next.phase,
          next.payer,
          next.version,
        ],
      );
    else
      await db.query("DELETE FROM public.nomi_checkout WHERE group_id=$1", [
        group,
      ]);
    return current;
  }
}
// Only the authenticated payer's explicit confirmation may reach this write.
export async function postShares(
  db: PoolClient,
  order: number,
  basket: Basket,
  fee: number,
) {
  const { shares } = split(basket, fee);
  const result = await db.query(
    `INSERT INTO public.nomi_expense_shares(order_id,member_id,cents)
 SELECT $1,s.id,s.cents FROM jsonb_to_recordset($2::jsonb) s(id int,cents int) ON CONFLICT DO NOTHING`,
    [order, JSON.stringify(shares)],
  );
  return !!result.rowCount;
}
export async function saveNotice(
  db: PoolClient,
  group: number,
  content: string | ShareCard,
) {
  const { rows } = await db.query(
    `INSERT INTO public.messages(thread_id,sender_id,role,content,metadata)
 VALUES ($1,'assistant','assistant',$2,$3::jsonb) RETURNING id,thread_id,sender_id,role,content,metadata,created_at`,
    [
      "group_" + group,
      typeof content === "string" ? content : usd(content.total),
      JSON.stringify({
        reply_pending: true,
        shareCard: typeof content === "string" ? undefined : content,
      }),
    ],
  );
  return rows[0];
}
export async function publishNotice(message: Record<string, unknown>) {
  if (process.env.NODE_TEST_CONTEXT) return;
  // The transaction stored a durable fallback. Publish only after commit,
  // without holding a database client while waiting for Bedrock.
  try {
    const [
      { pusherServer },
      { createAssistantStream },
      { pool },
      { streamOutcome },
    ] = await Promise.all([
      import("../../lib/pusher/server"),
      import("../../lib/pusher/assistantStream"),
      import("../../lib/db/pool"),
      import("../../lib/langchain/nomiReply"),
    ]);
    const stream = createAssistantStream(
      String(message.thread_id),
      Number(message.id),
    );
    try {
      const card = (message.metadata as { shareCard?: ShareCard })?.shareCard;
      const content = card
        ? await (
            await import("../../lib/langchain/cardCaption")
          ).streamCardCaption(card, stream.onChunk)
        : await streamOutcome(
            { kind: "notice", result: String(message.content) },
            stream.onChunk,
          );
      const {
        rows: [saved],
      } = await pool.query(
        "UPDATE public.messages SET content=$2,metadata=(metadata-'reply_pending') || jsonb_build_object('stream_id',$3::text) WHERE id=$1 AND role='assistant' AND metadata->>'reply_pending'='true' RETURNING id,thread_id,sender_id,role,content,metadata,created_at",
        [message.id, content, stream.streamId],
      );
      if (!saved) {
        await stream.error();
        return;
      }
      await stream.end(Number(message.id));
      await pusherServer.trigger(
        "private-household-" + message.thread_id,
        "new-message",
        saved,
      );
    } catch (error) {
      await stream.error();
      throw error;
    }
  } catch {
    console.warn("Order notice saved, live delivery unavailable.");
  }
}
