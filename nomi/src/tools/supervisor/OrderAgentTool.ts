import { OrderAgent } from "@/src/agents/order/OrderAgent";
import type { AgentContext } from "@/src/types/agentContext";
import { tool } from "@langchain/core/tools";
import { z } from "zod";

export function createOrderAgentTool(ctx: AgentContext) {
  return tool(async () => new OrderAgent().run(ctx), {
    name: "order_agent",
    description:
      "Review cart checkout, order status, payment recording and cancellation. The user can say 'place order' to start cart review. Only the volunteering payer can approve privately.",
    schema: z.object({}),
  });
}
