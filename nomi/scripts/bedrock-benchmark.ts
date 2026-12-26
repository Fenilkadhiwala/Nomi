import { getEncoding } from "js-tiktoken";
const enc = getEncoding("o200k_base");
let tokens = 0;
// Synthetic fixture. Never send a request or use real conversations.
import { BedrockRuntimeClient } from "@aws-sdk/client-bedrock-runtime";
import { conversationContextStorage } from "../src/lib/memory/conversationContext";
import { builder } from "../src/lib/graph/builder";
const sizes: number[] = [];
const answer = "Try a cool, dry cupboard.";
BedrockRuntimeClient.prototype.send = (async ({ input, constructor }: any) => {
  const tools = input.toolConfig?.tools ?? [];
  tokens += enc.encode(
    JSON.stringify([input.system, input.messages, tools]),
  ).length;
  sizes.push(JSON.stringify([input.system, input.messages, tools]).length);
  const name = tools[0]?.toolSpec?.name;
  const content =
    name === "classify_target" || name === "plan_turn"
      ? [
          {
            toolUse: {
              toolUseId: "test",
              name,
              input:
                name === "classify_target"
                  ? { target: "agent" }
                  : { target: "agent", answer, actions: [] },
            },
          },
        ]
      : [{ text: answer }];
  if (constructor.name.includes("Stream"))
    return {
      stream: (async function* () {
        yield { messageStart: { role: "assistant" } };
        yield {
          contentBlockDelta: { contentBlockIndex: 0, delta: { text: answer } },
        };
        yield { messageStop: { stopReason: "end_turn" } };
      })(),
    };
  return {
    output: { message: { role: "assistant", content } },
    stopReason:
      name === "classify_target" || name === "plan_turn"
        ? "tool_use"
        : "end_turn",
  };
}) as any;
async function main() {
  const ctx: any = {
    currentUser: { id: 7, name: "Alex" },
    group: { id: 4, members: [{ id: 7, name: "Alex" }] },
    currentMessageId: 31,
    userMemories: [],
    conversationHistory: Array.from({ length: 30 }, (_, i) => ({
      id: i + 1,
      role: i % 2 ? "assistant" : "user",
      senderName: i % 2 ? "Nomi" : "Alex",
      senderId: i % 2 ? "0" : "7",
      content:
        i === 29
          ? "We discussed storing potatoes."
          : "We discussed our planned household grocery delivery schedule for next week.",
    })),
  };
  const result = await conversationContextStorage.run(ctx, () =>
    builder
      .compile()
      .invoke({
        message: "Where should I keep them so they last longer?",
        senderId: "7",
        groupId: 4,
        lastResponse: "",
      }),
  );
  console.log({
    tokens,
    calls: sizes.length,
    sizes,
    characters: sizes.reduce((a, b) => a + b, 0),
    answered: result.lastResponse === answer,
  });
}
main();
