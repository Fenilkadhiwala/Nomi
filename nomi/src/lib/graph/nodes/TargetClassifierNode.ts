import { llm } from "../../langchain/chat";
import { targetClassifierPrompt } from "../prompts";
import { targetClassificationSchema } from "../schemas";
import { State } from "../state";
import { getConversationContext } from "../../memory/conversationContext";

const targetStructuredLlm = llm.withStructuredOutput(
  targetClassificationSchema,
  {
    name: "classify_target",
  },
);

const targetClassifierChain = targetClassifierPrompt.pipe(targetStructuredLlm);

// "Aarav, bread for me" is addressed to a person. In "bread for Aarav",
// Aarav is a recipient. Only the former should bypass shopping commands.
export function addressesHousemate(message: string) {
  const text = message
    .trim()
    .toLowerCase()
    .replace(/^(?:hi|hey)[, ]+/, "");
  if (/\bnomi\b/.test(text)) return false;
  if(text.startsWith("@"))return true;
  if (/^(?:guys|folks|team)\b/.test(text)) return true;
  const address = text.match(
    /^@?([^,\n:]+?)(?:[,:]|\s+(?:can|could|will|would) you\b)/,
  )?.[1];
  if (!address) return false;
  return (
    getConversationContext()?.group.members?.some((member) => {
      const name = member.name.trim().toLowerCase();
      return address === name || address === name.split(" ")[0];
    }) ?? false
  );
}

export async function targetClassifierNode(
  state: State,
): Promise<Partial<State>> {
  // Punctuation-only messages are ordinary group-chat acknowledgements. They
  // must not consume an AI request or replay the quoted message as an action.
  if (!/[\p{L}\p{N}]/u.test(state.message))
    return { target: "household", lastResponse: "" };
  if (addressesHousemate(state.message))
    return { target: "household", lastResponse: "" };
  if (
    /^(?:(?:hey[, ]+)?@?nomi(?:[,\s]+|$)|(?:please )?(?:add )?common\s*:)/i.test(
      state.message.trim(),
    )
  )
    return { target: "agent", lastResponse: "" };
  const previous = getConversationContext()?.conversationHistory?.at(-1);
  const result = await targetClassifierChain
    .invoke(
      {
        message: JSON.stringify({
          previousSpeaker: previous?.role,
          previousAssistantReply:
            previous?.role === "assistant"
              ? previous.content.slice(0, 350)
              : undefined,
          currentMessage: state.message,
        }),
      },
      { signal: AbortSignal.timeout(6000) },
    )
    .catch((error: unknown) => {
      console.warn(
        "Target classification unavailable",
        error instanceof Error ? error.name : "unknown",
      );
      return null;
    });
  if (!result) {
    const directed = /\b(?:nomi|cart|groceries|checkout)\b/i.test(
      state.message,
    );
    return directed
      ? {
          target: "agent",
          lastResponse: "I couldn’t process that message. Could you try again?",
        }
      : { target: "household", lastResponse: "" };
  }

  return {
    target: result.target,
    lastResponse: "",
  };
}
