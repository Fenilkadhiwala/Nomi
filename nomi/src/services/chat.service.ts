import { after } from "next/server";
import {chatReference} from "./chat-reference";
import { pushChat } from "./chat-push";
import { getCompiledGraph } from "../lib/graph/graph";

import { pool } from "../lib/db/pool";

import { pusherServer } from "../lib/pusher/server";

import { responseStreamContext } from "../lib/langchain/responseStreamContext";

import {
  createAssistantStream,
  type AssistantStreamEvent,
} from "../lib/pusher/assistantStream";

import { formatAIResponse } from "../lib/langchain/formatResponse";

import { createAgentContext } from "../types/agentContext";

import { buildConversationContext } from "../lib/memory/contextBuilder";

import { conversationContextStorage } from "../lib/memory/conversationContext";

interface MessageRow {
  id: number;
  thread_id: string;
  sender_id: string;
  role: string;
  content: string;
  metadata: Record<string, unknown> | null;
  created_at: Date;
}

export type ChatServiceEvent =
  | AssistantStreamEvent
  | {
      type: "message";
      message: MessageRow;
    }
  | {
      type: "silent";
    };

type ChatServiceListener = (event: ChatServiceEvent) => void;

function getGroupId(threadId: string): number {
  const match = /^group_([1-9]\d*)$/.exec(threadId);

  if (!match) {
    throw new Error("Invalid group conversation ID.");
  }

  const groupId = Number(match[1]);

  if (!Number.isSafeInteger(groupId)) {
    throw new Error("Invalid group ID.");
  }

  return groupId;
}

async function publishMessage(
  threadId: string,
  message: MessageRow,
): Promise<void> {
  after(() => pushChat(getGroupId(threadId), message));
  try {
    await pusherServer.trigger(
      `private-household-${threadId}`,
      "new-message",
      message,
    );
  } catch (error) {
    console.error("Failed to publish chat message:", error);
  }
}

async function verifyGroupMembership(
  groupId: number,
  senderId: string,
): Promise<void> {
  const membership = await pool.query(
    `
      SELECT 1

      FROM public.household_groups g

      INNER JOIN public.household_group_members gm
        ON gm.group_id = g.id

      WHERE g.id = $1

      AND gm.user_id = $2

      LIMIT 1
    `,
    [groupId, senderId],
  );

  if (membership.rowCount === 0) {
    throw new Error("You are not authorized to access this group.");
  }
}

export async function getChatResponse(
  message: string,
  senderId: string,
  threadId: string,
  onEvent?: ChatServiceListener,
  replyToId?:string,
) {
  const text = message.trim();

  if (!text) {
    throw new Error("Message cannot be empty.");
  }

  if (
    /(?:\d[ -]?){13,19}/.test(text.replace(/https?:\/\/\S+/gi, "")) ||
    /^(?:@?nomi[ ,]+)?(?:please )?(?:change|update|set) (?:my |the )?(?:delivery address|payment method|card|address) (?:to|as) /i.test(
      text,
    )
  )
    throw Error(
      "Keep payment and delivery details out of group chat. Use private checkout.",
    );
  const groupId = getGroupId(threadId);

  const agentContext = createAgentContext(groupId, Number(senderId));

  await verifyGroupMembership(groupId, senderId);
  const reference=await chatReference(threadId,groupId,text,replyToId);

  // =========================================
  // 1. SAVE HUMAN MESSAGE
  // =========================================

  const userInsert = await pool.query<MessageRow>(
    `
        INSERT INTO public.messages (
          thread_id,
          sender_id,
          role,
          content,metadata
        )

        VALUES ($1, $2, 'user', $3,$4::jsonb)

        RETURNING
          id,
          thread_id,
          sender_id,
          role,
          content,
          metadata,
          created_at
      `,
    [threadId, senderId, text, JSON.stringify(reference.metadata)],
  );

  const userMessage = userInsert.rows[0];

  if (!userMessage) {
    throw new Error("Failed to save user message.");
  }

  onEvent?.({
    type: "message",
    message: userMessage,
  });

  await publishMessage(threadId, userMessage);

  // =========================================
  // 2. CREATE ASSISTANT STREAM
  // =========================================

  const assistantStream = createAssistantStream(
    threadId,
    userMessage.id,
    onEvent,
  );

  try {
    // =========================================
    // 3. BUILD CONVERSATION CONTEXT
    // =========================================

    const conversationContext = await buildConversationContext({
      agentContext,

      threadId,

      currentMessageId: userMessage.id,
    });
    conversationContext.currentQuote = reference.metadata.quote;

    console.log("Nomi context initialized:", {
      userId: conversationContext.currentUser.id,

      groupId: conversationContext.group.id,

      memberCount: conversationContext.group.members.length,

      historyCount: conversationContext.conversationHistory.length,
    });

    // =========================================
    // 4. INITIALIZE GRAPH
    // =========================================

    const graph = await getCompiledGraph();

    const config = {
      configurable: {
        thread_id: `${threadId}:member:${senderId}`,
      },
    };

    // =========================================
    // 5. EXECUTE GRAPH WITH BOTH CONTEXTS
    // =========================================

    const result = await conversationContextStorage.run(
      conversationContext,

      async () => {
        return responseStreamContext.run(
          {
            onChunk: assistantStream.onChunk,
          },

          async () => {
            return graph.invoke(
              {
                message: text,
                recipeOffer: null,
                clarification: false,
                quotedTerm: "quotedTerm" in reference ? reference.quotedTerm ?? null : null,
                repeat: reference.repeat ?? null,

                senderId,

                groupId,

                lastResponse: "",
                cartSnapshot:null,
                shareCard:null,
              },

              config,
            );
          },
        );
      },
    );

    const response = formatAIResponse(result.lastResponse);

    // =========================================
    // 6. HOUSEHOLD-ONLY MESSAGE
    // =========================================

    if (!response) {
      await assistantStream.error();

      onEvent?.({
        type: "silent",
      });

      return {
        response: "",

        status: result.status,

        itemCount: Array.isArray(result.items) ? result.items.length : 0,
      };
    }

    // =========================================
    // 7. SAVE FINAL ASSISTANT RESPONSE
    // =========================================

    await verifyGroupMembership(groupId, senderId);

    const aiInsert = await pool.query<MessageRow>(
      `
          INSERT INTO public.messages (
            thread_id,
            sender_id,
            role,
            content,
            metadata
          )

          VALUES (
            $1,
            'assistant',
            'assistant',
            $2,
            $3::jsonb
          )

          RETURNING
            id,
            thread_id,
            sender_id,
            role,
            content,
            metadata,
            created_at
        `,
      [
        threadId,

        response,

        JSON.stringify({
          stream_id: assistantStream.streamId,

          reply_to_message_id: userMessage.id,
          recipeOffer: result.recipeOffer ?? undefined,
          shareCard:result.shareCard ?? undefined,
          cartSnapshot:result.cartSnapshot ?? undefined,
          suggestions: result.pendingOptions
            ?.filter(
              (g) =>
                g.sourceMessageId === userMessage.id &&
                g.requestedByUserId === agentContext.userId &&
                g.groupId === groupId,
            )
            .slice(0, 30),
        }),
      ],
    );

    const aiMessage = aiInsert.rows[0];

    if (!aiMessage) {
      throw new Error("Failed to save AI response.");
    }

    // =========================================
    // 8. COMPLETE STREAM
    // =========================================

    const published = assistantStream.end(aiMessage.id);

    onEvent?.({
      type: "message",

      message: aiMessage,
    });

    await published;
    await publishMessage(threadId, aiMessage);

    return {
      response,

      status: result.status,

      itemCount: Array.isArray(result.items) ? result.items.length : 0,
    };
  } catch (error) {
    await assistantStream.error();

    throw error;
  }
}
