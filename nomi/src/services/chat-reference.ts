import { planAdd } from "./plan-add";
import { pool } from "../lib/db/pool";
import {
  commandText,
  groceryList,
  checkoutCommand,
  browseTerm,
} from "./shopping-intent";
import type { ChatMessageMetadata } from "../types/types";
import type { Member } from "./expense.service";

export async function chatReference(
  thread: string,
  group: number,
  text: string,
  id?: string,
  userId = 0,
) {
  const metadata: ChatMessageMetadata = {};
  if (text.includes("@")) {
    const { rows } = await pool.query<{ id: number; name: string }>(
      "SELECT u.id::int,u.name FROM public.users u JOIN public.household_group_members gm ON gm.user_id=u.id WHERE gm.group_id=$1",
      [group],
    );
    const names = rows.sort((a, b) => b.name.length - a.name.length);
    const tags = new Set<number>();
    for (const part of text.toLowerCase().split("@").slice(1)) {
      const match = names.find(
        (m) =>
          part.startsWith(m.name.toLowerCase()) &&
          !/[\p{L}\p{N}_]/u.test(part[m.name.length] ?? ""),
      );
      if (match) tags.add(match.id);
    }
    metadata.mentions = [...tags];
  }
  if (!id) return { metadata };
  const {
    rows: [row],
  } = await pool.query<{
    requester: string;
    author: string;
    content: string;
    role: string;
    metadata: ChatMessageMetadata | null;
    original: string | null;
  }>(
    "SELECT m.content,m.role,m.metadata,coalesce(o.sender_id,m.sender_id) AS requester,coalesce(u.name,'Nomi') author,o.content original FROM public.messages m LEFT JOIN public.users u ON u.id::text=m.sender_id LEFT JOIN public.messages o ON o.thread_id=m.thread_id AND o.id::text=m.metadata->>'reply_to_message_id' AND o.role='user' WHERE m.thread_id=$1 AND m.id=$2 AND m.role IN ('user','assistant')",
    [thread, id],
  );
  if (!row) throw Error("Reply message unavailable in this group");
  metadata.quote = {
    id,
    author: row.author,
    ...(row.role === "assistant" && row.metadata?.reply_to_message_id
      ? { replyToId: Number(row.metadata.reply_to_message_id) } : {}),
    // Keep the complete quoted message for agent resolution. The UI may show
    // a preview, but follow-up requests such as “add these” need every item.
    content: row.content,
  };
  // A recipe is a structured ingredient list, never a one-product repeat.
  if (row.role === "assistant" && row.metadata?.recipeOffer)
    return { metadata };
  const cmd = checkoutCommand(text);
  const splitting =
    cmd?.kind === "item_split" &&
    /^(this|that|it)( one| item)?$/.test(cmd.term);
  if (
    !splitting &&
    !/^(?:(?:can|could) you )?(?:please )?(?:add (?:this|that|it|these|those|the same)(?: one)?(?: again| once more| one more time)?|repeat (?:this|these|those)|add one more)(?: for me)?\??$/.test(
      commandText(text),
    )
  )
    return { metadata };
  const original = row.role === "user" ? row.content : row.original;
  const source = row.role === "user" ? id : row.metadata?.reply_to_message_id;
  const { rows: picks } = await pool.query<{
    id: number;
    name: string;
    item_index: number;
    price_cents: number;
  }>(
    "SELECT k.item_index,p.id::int,concat_ws(' ',p.brand,p.name,p.pack_size) name,p.price_cents FROM public.nomi_product_picks k JOIN public.products p ON p.id=k.product_id WHERE k.group_id=$1 AND k.message_id=$2 AND k.user_id::text=$3",
    [group, source ?? null, row.requester],
  );
  const members = original
    ? (
        await pool.query<{ id: number; name: string }>(
          "SELECT u.id::int,u.name FROM public.users u JOIN public.household_group_members gm ON gm.user_id=u.id WHERE gm.group_id=$1",
          [group],
        )
      ).rows
    : [];
  const originalCommand = original
    ? await planAdd(
        original,
        members as Member[],
        Number(row.requester) || userId,
      )
    : undefined;
  const planned =
    originalCommand && "items" in originalCommand
      ? originalCommand.items
      : undefined;
  const items =
    planned ?? (original ? groceryList(original)?.items : undefined);
  const cards = row.metadata?.suggestions;
  const ambiguous = splitting
    ? { metadata, quotedTerm: "" }
    : {
        metadata,
        repeat: {
          items: [],
          shared: undefined as boolean | undefined,
          memberIds: undefined as number[] | undefined,
        },
      };
  if (splitting && ((cards?.length ?? 0) > 1 || (items?.length ?? 0) > 1))
    return ambiguous;
  if (originalCommand && "error" in originalCommand) return ambiguous;
  // “Add these” refers to the complete replied-to request. Preserve all
  // extracted groceries so the normal multi-item workflow can search each one.
  // The shopping node will skip products already present for this user, which
  // keeps a completed replied-to request idempotent.
  if ((cards?.length ?? 0) > 1 || (items?.length ?? 0) > 1)
    return {
      metadata,
      repeat: {
        items:
          items ??
          cards?.map((card) => ({
            itemHint: card.itemHint,
            quantity: card.quantity,
          })) ??
          [],
        picks,
        shared: originalCommand?.shared,
        memberIds: originalCommand?.memberIds,
      },
    };
  const hint =
    picks[0]?.name ??
    items?.[0]?.itemHint ??
    cards?.[0]?.itemHint ??
    (original &&
      (browseTerm(original) ||
        (/^[\p{L}0-9 -]{1,60}$/u.test(original) ? original : null)));
  if (!hint) return ambiguous;
  if (splitting) return { metadata, quotedTerm: hint };
  const quantity = /one more(?: for me)?$/.test(commandText(text))
    ? 1
    : (items?.[0]?.quantity ?? cards?.[0]?.quantity ?? 1);
  return {
    metadata,
    repeat: {
      items: [{ ...items?.[0], itemHint: hint, quantity }],
      pick: picks[0],
      shared: originalCommand?.shared,
      memberIds: originalCommand?.memberIds,
    },
  };
}
