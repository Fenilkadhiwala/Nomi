import { pool } from "../lib/db/pool";
import { ensurePushDeviceSchema } from "../lib/push/devices";
import { checkoutCommand } from "./shopping-intent";
import type { AgentContext } from "../types/agentContext";

export async function pushChat(
  groupId: number,
  message: {
    sender_id: string;
    role: string;
    content: string;
    metadata?: Record<string, unknown> | null;
  },
) {
  // The committed expense has its own notification. A retry, the typed
  // confirmation, and the corresponding posted card should not send extra alerts.
  if (
    message.role === "user" &&
    checkoutCommand(message.content)?.kind === "confirm_split"
  )
    return;
  const card = message.metadata?.shareCard;
  if (
    card &&
    typeof card === "object" &&
    "kind" in card &&
    card.kind === "posted"
  )
    return;
  const sender = message.role === "user" ? Number(message.sender_id) : null;
  return deliver(
    groupId,
    sender,
    message.content.replace(/\s+/g, " ").slice(0, 180),
  );
}

export function pushExpense(ctx: AgentContext, orderId: number) {
  return deliver(
    ctx.groupId,
    ctx.userId,
    `Expense added for order #${orderId}. Open Expenses to see your share.`,
    orderId,
  );
}

export function pushDecision(ctx: AgentContext, owner: number) {
  return deliver(
    ctx.groupId,
    null,
    "A price or substitution changed. Open Cart to approve or skip.",
    undefined,
    owner,
  );
}
async function deliver(
  groupId: number,
  sender: number | null,
  body: string,
  orderId?: number,
  owner?: number,
) {
  try {
    await ensurePushDeviceSchema();

    const participants = owner
      ? " AND s.user_id=$3"
      : orderId === undefined
        ? ""
        : `
 AND EXISTS (
   SELECT 1 FROM public.nomi_expense_shares e
   JOIN public.nomi_orders o ON o.id=e.order_id
   WHERE o.id=$3 AND o.group_id=gm.group_id AND o.payer_id=$2
     AND e.member_id=s.user_id AND e.cents>0
 )`;
    const { rows } = await pool.query<{
      token: string;
      name: string;
      sender: string;
      user_id: number;
    }>(
      `
 SELECT DISTINCT d.token,g.name,u.name AS sender,s.user_id
 FROM public.household_group_members gm
 JOIN public.household_groups g ON g.id=gm.group_id
 JOIN public.user_sessions s ON s.user_id=gm.user_id
 JOIN public.chat_push_devices d ON d.session_id=s.id
 LEFT JOIN public.users u ON u.id=$2
 WHERE gm.group_id=$1 AND s.revoked_at IS NULL AND s.expires_at>NOW()
 AND s.user_id IS DISTINCT FROM $2 ${participants}`,
      owner
        ? [groupId, sender, owner]
        : orderId === undefined
          ? [groupId, sender]
          : [groupId, sender, orderId],
    );
    for (let i = 0; i < rows.length; i += 100) {
      const batch = rows.slice(i, i + 100);
      const response = await fetch("https://exp.host/--/api/v2/push/send", {
        method: "POST",
        signal: AbortSignal.timeout(4000),
        headers: {
          "Content-Type": "application/json",
          ...(process.env.EXPO_ACCESS_TOKEN
            ? { Authorization: "Bearer " + process.env.EXPO_ACCESS_TOKEN }
            : {}),
        },
        body: JSON.stringify(
          batch.map((row) => ({
            to: row.token,
            title:
              (row.sender ?? "Nomi").slice(0, 60) +
              " · " +
              row.name.slice(0, 80),
            body,
            sound: "default",
            priority: "high",
            channelId: "messages",
            data: {
              groupId,
              userId: row.user_id,
              type: owner ? "decision" : orderId ? "expense" : "chat",
              orderId,
            },
          })),
        ),
      });
      if (!response.ok) throw Error("Push HTTP " + response.status);
      const { data } = await response.json();
      for (const [index, ticket] of data.entries()) {
        if (ticket.status === "error") {
          console.warn("Chat push rejected", ticket.details?.error);
          if (ticket.details?.error === "DeviceNotRegistered")
            await pool.query(
              "DELETE FROM public.chat_push_devices WHERE token=$1",
              [batch[index].token],
            );
        }
      }
    }
  } catch (error) {
    console.error("Chat push delivery failed", error);
  }
}
