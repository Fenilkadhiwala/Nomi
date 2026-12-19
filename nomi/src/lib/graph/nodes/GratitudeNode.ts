import { getResponseStreamCallback } from "../../langchain/responseStreamContext";
import { streamFinalResponse } from "../../langchain/streamFinalResponse";
import { getConversationContext } from "../../memory/conversationContext";
import type { State } from "../state";

// Only acknowledgments. A request like "thanks, add milk" still needs routing.
export function gratitudeTarget(message: string): State["target"] | undefined {
  const words = message
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
  const match = words.match(
    /^(?:ok(?:ay)? |great |perfect |cool |awesome )?(?:(nomi) )?(?:thanks+|thank you+|thank u|thx|ty|tysm|appreciate it)(?: a lot| so much| very much| again| for (?:your |the )?help| for that)?(?: (.+))?$/,
  );
  if (!match) return;
  const ctx = getConversationContext();
  const recipient = match[2];
  if (recipient === "nomi") return "agent";
  if (recipient) {
    if (
      /^(?:guys|everyone|everybody|team|all|folks)$/.test(recipient) ||
      ctx?.group.members?.some(({ name }) => {
        const full = name.toLowerCase();
        return full === recipient || full.split(" ")[0] === recipient;
      })
    )
      return "household";
    return;
  }
  return match[1] || ctx?.conversationHistory?.at(-1)?.role === "assistant"
    ? "agent"
    : "household";
}

// Do not expose history, tools or pending approvals to the writer. Buffer
// drafts so even a stray claim about a transaction cannot reach the stream.
const vocabulary = new Set(
  "you you're re are very most so welcome anytime any time happy glad always of course my pleasure no worries problem trouble at all to help could i absolutely sure thing it's nothing don't mention it".split(
    " ",
  ),
);

export async function gratitudeNode(state: State): Promise<Partial<State>> {
  const target = gratitudeTarget(state.message);
  const empty = {
    target,
    lastResponse: "",
    shareCard: null,
    cartSnapshot: null,
  };
  if (target !== "agent") return empty;
  const signal = AbortSignal.timeout(3000);
  for (let attempt = 0; attempt < 2; attempt++) {
    let reply: string;
    try {
      reply = (
        await streamFinalResponse(
          [
            {
              role: "system",
              content:
                "Acknowledge the user's thanks warmly in a few English words. Omit names, questions, emojis, actions, promises and shopping details.",
            },
            { role: "user", content: state.message },
          ],
          undefined,
          signal,
        )
      ).trim();
    } catch (error) {
      console.warn("Acknowledgment unavailable", error instanceof Error ? error.name : "unknown");
      break;
    }
    const words =
      reply
        .toLowerCase()
        .replaceAll("’", "'")
        .match(/[a-z']+/g) ?? [];
    if (
      !/^[a-zA-Z'’ ,]+[.!]?$/.test(reply) ||
      !words.length ||
      words.length > 7 ||
      !words.every((word) => vocabulary.has(word)) ||
      !/\b(welcome|anytime|any time|pleasure|help|worries|problem|course|mention it|sure thing)\b/i.test(
        reply,
      )
    )
      continue;
    await getResponseStreamCallback()?.(reply);
    return { ...empty, lastResponse: reply };
  }
  // A failed writer is different from a message addressed to a housemate.
  // Never send an acknowledgment back through the action-taking agent.
  const firstName = getConversationContext()?.currentUser.firstName;
  const fallback = firstName && /^[\p{L}'’-]{1,30}$/u.test(firstName)
    ? `You're welcome, ${firstName}!` : "You're welcome!";
  await getResponseStreamCallback()?.(fallback);
  return { ...empty, lastResponse: fallback };
}
