import { pool } from "@/src/lib/db/pool";

import type { ConversationMessage } from "../types";

const DEFAULT_HISTORY_LIMIT = 30;

const MAX_HISTORY_CHARACTERS = 24000;

const MAX_MESSAGE_CHARACTERS = 4000;

interface ConversationRow {
  reply_to_id?: string;
  recipe_offer: ConversationMessage["recipeOffer"] | null;
  id: number;
  sender_id: string;
  sender_name: string;
  role: "user" | "assistant" | "system";
  content: string;
  created_at: Date;
}

type GetConversationHistoryParams = {
  threadId: string;
  groupId: number;
  userId: number;
  beforeMessageId: number;
  limit?: number;
};

export async function getConversationHistory({
  threadId,
  groupId,
  userId,
  beforeMessageId,
  limit = DEFAULT_HISTORY_LIMIT,
}: GetConversationHistoryParams): Promise<ConversationMessage[]> {
  if (threadId !== `group_${groupId}`) {
    throw new Error("Invalid conversation scope.");
  }

  const safeLimit = Math.min(Math.max(Math.floor(limit), 1), 100);

  const result = await pool.query<ConversationRow>(
    `
      SELECT
        m.id,
        m.metadata->>'reply_to_message_id' AS reply_to_id,
        m.sender_id,
        m.role,
        m.content,
        m.metadata->'recipeOffer' AS recipe_offer,
        m.created_at,

        CASE
          WHEN m.role = 'assistant' THEN 'Nomi'
          WHEN m.role = 'system' THEN 'System'
          ELSE COALESCE(u.name, 'Former member')
        END AS sender_name

      FROM public.messages m

      LEFT JOIN public.users u
        ON u.id::text = m.sender_id
        AND m.role = 'user'

      WHERE m.thread_id = $1

      AND m.id < $2

      AND m.role IN (
        'user',
        'assistant',
        'system'
      )

      AND EXISTS (
        SELECT 1
        FROM public.household_group_members gm
        WHERE gm.group_id = $3
        AND gm.user_id = $4
      )

      ORDER BY m.id DESC

      LIMIT $5
    `,
    [threadId, beforeMessageId, groupId, userId, safeLimit],
  );

  const messages: ConversationMessage[] = [];

  let totalCharacters = 0;

  // Rows arrive newest first, so prioritize recent messages.

  for (const row of result.rows) {
    const originalContent = row.content.trim();

    if (!originalContent) {
      continue;
    }

    const content =
      originalContent.length > MAX_MESSAGE_CHARACTERS
        ? originalContent.slice(0, MAX_MESSAGE_CHARACTERS) +
          "\n[Message truncated]"
        : originalContent;

    const message: ConversationMessage = {
      replyToId: Number(row.reply_to_id) || undefined,
      recipeOffer: row.role === "assistant" ? row.recipe_offer ?? undefined : undefined,
      id: row.id,

      senderId: row.sender_id,

      senderName: row.sender_name,

      role: row.role,

      content,

      createdAt: new Date(row.created_at).toISOString(),
    };

    const messageSize = JSON.stringify(message).length;

    if (totalCharacters + messageSize > MAX_HISTORY_CHARACTERS) {
      break;
    }

    totalCharacters += messageSize;

    messages.push(message);
  }

  // Return oldest to newest for the model.

  return messages.reverse();
}
