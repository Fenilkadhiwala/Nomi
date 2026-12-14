import { ExpenseAgent } from "@/src/agents/expense/ExpenseAgent";
import type { AgentContext } from "@/src/types/agentContext";
import { tool } from "@langchain/core/tools";
import { z } from "zod";

export function createExpenseAgentTool(ctx: AgentContext) {
  return tool(async () => new ExpenseAgent().run(ctx), {
    name: "expense_agent",
    description:
      "Check grocery splits, household expenses, balances or repayment details. Only the payer can confirm receipts in Expenses.",
    schema: z.object({}),
  });
}
