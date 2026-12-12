import { tool } from "@langchain/core/tools";
import { z } from "zod";

import { GroceryAgent } from "@/src/agents/grocery/GroceryAgent";

import type { AgentContext } from "@/src/types/agentContext";

import type { PendingProductGroup } from "@/src/lib/graph/state";

import type { ConversationContext } from "@/src/lib/memory/types";

export function createGroceryAgentTool(
  context: AgentContext,

  pendingOptions: PendingProductGroup[],

  conversationContext: ConversationContext,

  originalUserMessage: string,
) {
  return tool(
    async ({ message }) => {
      const groceryAgent = new GroceryAgent(context);

      try {
        await groceryAgent.connect();

        // ========================================
        // PRESERVE ORIGINAL USER REQUEST
        // ========================================

        const isMixedMemoryRequest =
          conversationContext.memoryResult?.requestType === "mixed";

        const groceryRequest = isMixedMemoryRequest
          ? message
          : originalUserMessage;

        if (process.env.NODE_ENV === "development") {
          console.log("GROCERY DELEGATION:", {
            requestSource: isMixedMemoryRequest
              ? "delegated_mixed_request"
              : "original_user_request",

            delegationChanged: message.trim() !== originalUserMessage.trim(),
          });
        }

        // ========================================
        // EXECUTE GROCERY AGENT
        // ========================================

        const result = await groceryAgent.run(
          groceryRequest,

          pendingOptions,

          conversationContext,
        );

        // ========================================
        // PROPAGATE EXECUTION MODE
        // ========================================

        if (process.env.NODE_ENV === "development") {
          console.log("GROCERY RESPONSE MODE:", {
            responseMode: result.responseMode,
          });
        }

        return JSON.stringify({
          lastResponse: result.response,

          pendingOptions: result.pendingOptions,

          responseMode: result.responseMode,
        });
      } finally {
        try {
          await groceryAgent.disconnect();
        } catch (error) {
          console.error(
            "Failed to disconnect Grocery Agent:",
            error instanceof Error ? error.name : "Unknown error",
          );
        }
      }
    },

    {
      name: "grocery_agent",

      description: `
Delegate grocery-related requests to Nomi's
Grocery Agent.

Supported operations:

- Search and browse grocery products.
- Add grocery products to the cart.
- Remove products from the cart.
- Change existing cart quantities.
- Display the current grocery cart.
- Answer questions about the current cart.
- Resolve previous product selections.

DELEGATION RULES:

- Preserve the user's original grocery request.
- Preserve all requested products.
- Preserve all requested quantities.
- Preserve explicit brands and requirements.
- Do not rewrite generic products using
  conversation history or saved preferences.
- Do not convert catalog inquiries into
  cart inquiries.
- Do not convert product inquiries into
  cart additions.
- Do not invent product selections.
- Do not omit requested grocery operations.

For mixed memory and grocery requests,
delegate only the grocery-related portion.

The Grocery Agent handles product searches,
personalization and grocery execution.

      `.trim(),

      schema: z.object({
        message: z
          .string()
          .trim()
          .min(1)
          .describe(
            "The grocery-related request, preserving all original products, quantities and explicit requirements.",
          ),
      }),
    },
  );
}
