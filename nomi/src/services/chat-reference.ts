import { pool } from "../lib/db/pool";
import {
  commandText,
  parseAdd,
  groceryList,
  checkoutCommand,
  browseTerm,
} from "./shopping-intent";
import type { ChatMessageMetadata } from "../types/types";

export async function chatReference(
  thread: string,
  group: number,
  text: string,
  id?: string,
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
    author: string;
    content: string;
    role: string;
    metadata: ChatMessageMetadata | null;
    original: string | null;
  }>(
    "SELECT m.content,m.role,m.metadata,coalesce(u.name,'Nomi') author,o.content original FROM public.messages m LEFT JOIN public.users u ON u.id::text=m.sender_id LEFT JOIN public.messages o ON o.thread_id=m.thread_id AND o.id::text=m.metadata->>'reply_to_message_id' AND o.role='user' WHERE m.thread_id=$1 AND m.id=$2 AND m.role IN ('user','assistant')",
    [thread, id],
  );
  if (!row) throw Error("Reply message unavailable in this group");
  metadata.quote = {
    id,
    author: row.author,
    content: row.content.slice(0, 220),
  };
  // A recipe is a structured ingredient list, never a one-product repeat.
  if (row.role === "assistant" && row.metadata?.recipeOffer) return { metadata };
  const cmd = checkoutCommand(text);
  const splitting =
    cmd?.kind === "item_split" &&
    /^(this|that|it)( one| item)?$/.test(cmd.term);
  if (
    !splitting &&
    !/^(?:(?:can|could) you )?(?:please )?(?:add (?:this|that|it|the same)(?: one)?(?: again| once more| one more time)?|repeat this|add one more)(?: for me)?\??$/.test(
      commandText(text),
    )
  )
    return { metadata };
  const original = row.role === "user" ? row.content : row.original;
  const source = row.role === "user" ? id : row.metadata?.reply_to_message_id;
  const { rows: picks } = await pool.query<{
    id: number;
    name: string;
    price_cents: number;
  }>(
    "SELECT p.id::int,concat_ws(' ',p.brand,p.name,p.pack_size) name,p.price_cents FROM public.nomi_product_picks k JOIN public.products p ON p.id=k.product_id WHERE k.group_id=$1 AND k.message_id=$2",
    [group, source ?? null],
  );
  const items = original
    ? (parseAdd(original.replace(/\s+for\s+[^,]+$/i, ""), [], 0)?.items ??
      groceryList(original)?.items)
    : undefined;
  const cards = row.metadata?.suggestions;
  const ambiguous = splitting
    ? { metadata, quotedTerm: "" }
    : { metadata, repeat: { items: [] } };
  if (picks.length > 1 || (cards?.length ?? 0) > 1 || (items?.length ?? 0) > 1)
    return ambiguous;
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
    repeat: { items: [{ itemHint: hint, quantity }], pick: picks[0] },
  };
}
