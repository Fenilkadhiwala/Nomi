import { GroceryAgent } from "@/src/agents/grocery/GroceryAgent";

import { buildConversationContext } from "@/src/lib/memory/contextBuilder";
import { createAgentContext } from "@/src/types/agentContext";
async function main() {
  const ctx = createAgentContext(
    Number(process.env.TEST_GROUP_ID),
    Number(process.env.TEST_USER_ID),
  );
  const conversation = await buildConversationContext({
    agentContext: ctx,
    threadId: "group_" + ctx.groupId,
    currentMessageId: Number.MAX_SAFE_INTEGER,
  });
  const agent = new GroceryAgent(ctx);

  try {
    console.log("Starting Grocery Agent...");

    await agent.connect();

    console.log("Grocery Agent connected.");

    const response = await agent.run(
      "I need milk. Can you show me some options?",
      [],
      conversation,
    );

    console.log("\nAgent response:");
    console.log(response);
  } catch (error) {
    console.error("Grocery Agent failed:", error);
  } finally {
    await agent.disconnect();
  }
}

main();
