import { streamOutcome, turnOutcome } from "@/src/lib/langchain/nomiReply";
import {
  cookingQuestion,
  recipeQuestion,
  wantsRecipeIngredients,
} from "@/src/services/shopping-intent";
import { llm } from "@/src/lib/langchain/chat";
import { z } from "zod";
import { shoppingCommandNode } from "@/src/lib/graph/nodes/ShoppingCommandNode";

import { createGroceryAgentTool } from "@/src/tools/supervisor/GroceryAgentTool";

import { createOrderAgentTool } from "@/src/tools/supervisor/OrderAgentTool";

import { createExpenseAgentTool } from "@/src/tools/supervisor/ExpenseAgentTool";

import {
  supervisorAgentFinalResponsePrompt,
  supervisorAgentPrompt,
} from "./prompts";

import type { PendingProductGroup } from "@/src/lib/graph/state";

import type { AgentContext } from "@/src/types/agentContext";

import type { ConversationContext } from "@/src/lib/memory/types";

import {
  conversationContextInstructions,
  formatConversationContext,
  formatContextualUserRequest,
  formatMemoryOperationContext,
} from "@/src/lib/memory/formatConversationContext";

import { formatMemoryResult } from "@/src/lib/memory/user/formatMemoryResult";

import {
  extractAIText,
  formatAIResponse,
} from "@/src/lib/langchain/formatResponse";

import {
  streamFinalResponse,
  type OnResponseChunk,
} from "@/src/lib/langchain/streamFinalResponse";

type SupervisorResult = {
  response: string;

  pendingOptions: PendingProductGroup[];
};

export class SupervisorAgent {
  async run(
    userMessage: string,
    pendingOptions: PendingProductGroup[],
    context: AgentContext,
    conversationContext: ConversationContext,
    onChunk?: OnResponseChunk,
  ): Promise<SupervisorResult> {
    if (
      recipeQuestion(userMessage) &&
      wantsRecipeIngredients(userMessage) &&
      !conversationContext.memoryResult?.operations.length
    ) {
      const schema = z.object({
        title: z.string().min(1).max(100),
        servings: z.string().min(1).max(40),
        ingredients: z
          .array(
            z.object({
              grocery: z.string().min(1).max(80),
              amount: z.string().min(1).max(60),
            }),
          )
          .min(1)
          .max(8),
        steps: z.array(z.string().min(1).max(300)).min(1).max(12),
      });
      try {
        const plan = await llm.withStructuredOutput(schema).invoke(
          [
            {
              role: "system",
              content:
                "Create a practical home recipe in the user's language. Grocery must be a concise searchable store item without measurements, while amount contains the recipe measurement. Include ordinary essentials such as oil or salt only when genuinely needed. Never include utensils as groceries.",
            },
            { role: "user", content: userMessage },
          ],
          { signal: AbortSignal.timeout(10000) },
        );
        const recipe = [
          `**${plan.title}** · ${plan.servings}`,
          "**Ingredients**\n" +
            plan.ingredients.map((i) => `- ${i.amount} ${i.grocery}`).join("\n"),
          "**Method**\n" +
            plan.steps.map((step, index) => `${index + 1}. ${step}`).join("\n"),
        ].join("\n\n");
        const addRequest =
          "Add " + plan.ingredients.map((i) => i.grocery).join(", ");
        // Recipe ingredients are already structured and trusted here. Send
        // them through the deterministic cart command rather than asking a
        // second model to rediscover the intent or sharing rule.
        const result = await shoppingCommandNode({
          message: addRequest,
          senderId: String(context.userId),
          groupId: context.groupId,
          pendingOptions: [],
        } as never);
        const response = [recipe, formatAIResponse(result.lastResponse ?? "")]
          .filter(Boolean)
          .join("\n\n");
        await onChunk?.(response);
        return { response, pendingOptions: result.pendingOptions ?? [] };
      } catch (error) {
        console.warn(
          "Recipe planning unavailable",
          error instanceof Error ? error.name : "unknown",
        );
      }
    }
    // ========================================
    // Cooking questions need neither catalog operations nor a second writer.
    if (
      cookingQuestion(userMessage) &&
      !conversationContext.memoryResult?.operations.length
    ) {
      const response = await streamFinalResponse(
        [
          {
            role: "system",
            content: [
              supervisorAgentFinalResponsePrompt,
              conversationContextInstructions,
              "Answer the current cooking question directly in the user's language. Treat history as context only. No tools ran. Do not claim to have changed the cart or checked inventory.",
              "Give a useful recipe with ingredients and numbered steps, then ask whether the user wants you to find and add the ingredients to the group cart.",
            ].join("\n"),
          },
          {
            role: "user",
            content: formatContextualUserRequest(
              conversationContext,
              userMessage,
            ),
          },
        ],
        onChunk,
      ).catch((error: unknown) => {
        console.warn(
          "Cooking response unavailable",
          error instanceof Error ? error.name : "unknown",
        );
        return "I couldn’t prepare the recipe just now. Please try that recipe request once more.";
      });
      return { response, pendingOptions: [] };
    }
    // 1. INITIALIZE SUPERVISOR TOOLS
    // ========================================

    const groceryAgentTool = createGroceryAgentTool(
      context,
      pendingOptions,
      conversationContext,

      // Trusted original user request.
      userMessage,
    );

    const orderAgentTool = createOrderAgentTool(context);
    const expenseAgentTool = createExpenseAgentTool(context);
    const modelWithAgents = llm.bindTools([
      groceryAgentTool,
      orderAgentTool,
      expenseAgentTool,
    ]);

    // ========================================
    // 2. BUILD ROUTING INSTRUCTIONS
    // ========================================

    const routingInstructions = `
${supervisorAgentPrompt}

${conversationContextInstructions}

ADDITIONAL ROUTING RULES:

- Focus only on the current user's request.

- Use conversation history to understand references.

- If the user is selecting a previously suggested
  grocery product, delegate to grocery_agent.

- Follow-up requests such as "add the second one"
  may refer to previously retrieved product options.

- Preserve the user's selection and quantity.

- Do not invent product IDs.

- Do not assume an unrelated request refers to
  pending grocery options.

- If a selection is genuinely ambiguous,
  request clarification.

- Never invent or request group IDs or user IDs.

- Greetings, identity questions and general
  conversation do not require a specialized agent.

- Questions about previous conversations can be
  answered directly using conversation history.

- Current cart queries must be delegated
  to grocery_agent.

- Do not execute historical requests again.

- Do not automatically request a cart display
  after a grocery modification.

- Preserve whether the current user explicitly
  requested to see the cart.

- Do not add a cart display request when delegating
  an add, remove or quantity modification request.

MEMORY ROUTING RULES:

- Personal memory extraction has already been handled
  by the memory component.

- Do not delegate memory management requests to
  grocery_agent, order_agent or expense_agent.

- If the request contains both a memory preference
  and a grocery operation, delegate the grocery
  operation while preserving relevant product details.

- Expressing a preference alone does not authorize
  adding a product to the cart.

- Do not claim that a memory was saved or deleted.

- Memory confirmations are handled separately.

- Do not expose private saved preferences.

- Recipe requests that also ask to get or add ingredients must be delegated to grocery_agent with every required grocery preserved.
`.trim();

    // ========================================
    // 3. SUPERVISOR ROUTING
    // ========================================

    const response = await modelWithAgents
      .invoke(
        [
          {
            role: "system",

            content: routingInstructions,
          },
          {
            role: "user",

            content: JSON.stringify({
              ...JSON.parse(
                formatContextualUserRequest(conversationContext, userMessage),
              ),

              pendingProductOptions: pendingOptions,
            }),
          },
        ],
        { signal: AbortSignal.timeout(8000) },
      )
      .catch((error: unknown) => {
        console.warn(
          "Agent routing unavailable",
          error instanceof Error ? error.name : "unknown",
        );
        return null;
      });
    if (!response)
      return {
        response: "I couldn’t process that request. Could you try again?",
        pendingOptions,
      };

    console.log(
      "SUPERVISOR TOOL CALLS:",
      response.tool_calls?.map((call) => call.name),
    );

    let updatedPendingOptions = pendingOptions;

    const agentResults: {
      agent: string;

      result: unknown;
    }[] = [];

    const hasSpecializedAgent = Boolean(response.tool_calls?.length);

    // ========================================
    // 4. EXECUTE SPECIALIZED AGENTS
    // ========================================

    if (response.tool_calls?.length) {
      let groceryHandled = false;
      for (const toolCall of response.tool_calls) {
        let toolResult: unknown;

        // ====================================
        // GROCERY AGENT
        // ====================================

        if (toolCall.name === "grocery_agent") {
          if (groceryHandled) continue;
          groceryHandled = true;
          console.log("Supervisor → Grocery Agent");

          const currentGroceryTool = createGroceryAgentTool(
            context,

            updatedPendingOptions,

            conversationContext,

            // Always preserve the trusted
            // original user request.
            userMessage,
          );

          const rawGroceryResult = await currentGroceryTool.invoke({
            message: toolCall.args.message,
          });

          // ==================================
          // PARSE GROCERY AGENT RESULT
          // ==================================

          // Support both JSON string responses
          // and existing object responses.

          try {
            toolResult =
              typeof rawGroceryResult === "string"
                ? JSON.parse(rawGroceryResult)
                : rawGroceryResult;
          } catch {
            throw new Error("Invalid JSON returned by Grocery Agent.");
          }

          if (
            !toolResult ||
            typeof toolResult !== "object" ||
            !("lastResponse" in toolResult) ||
            !("pendingOptions" in toolResult) ||
            typeof toolResult.lastResponse !== "string" ||
            !Array.isArray(toolResult.pendingOptions)
          ) {
            throw new Error("Invalid Grocery Agent response.");
          }

          // ==================================
          // UPDATE PENDING PRODUCT OPTIONS
          // ==================================

          updatedPendingOptions = toolResult.pendingOptions;

          // ==================================
          // STORE GROCERY AGENT RESPONSE
          // ==================================

          agentResults.push({
            agent: toolCall.name,

            result: formatAIResponse(toolResult.lastResponse),
          });

          continue;
        }

        // ====================================
        // ORDER AGENT
        // ====================================

        if (toolCall.name === "order_agent") {
          toolResult = await orderAgentTool.invoke({});

          // ==================================
          // EXPENSE AGENT
          // ==================================
        } else if (toolCall.name === "expense_agent") {
          toolResult = await expenseAgentTool.invoke({});
        } else {
          throw new Error(`Unknown supervisor tool: ${toolCall.name}`);
        }

        // ====================================
        // STORE SPECIALIZED AGENT RESPONSE
        // ====================================

        agentResults.push({
          agent: toolCall.name,

          result:
            typeof toolResult === "string"
              ? formatAIResponse(toolResult)
              : toolResult,
        });
      }
    } else {
      // ======================================
      // DIRECT SUPERVISOR RESPONSE
      // ======================================

      agentResults.push({
        agent: "supervisor",

        result: formatAIResponse(extractAIText(response.content)),
      });
    }

    // ========================================
    // Specialized agents return facts. Only the writer speaks to the group.
    const memoryConfirmation =
      conversationContext.memoryResult?.requestType === "mixed"
        ? formatMemoryResult(conversationContext)
        : conversationContext.memoryProcessingFailed
          ? "I couldn't process saved preferences for this request."
          : "";

    if (hasSpecializedAgent || memoryConfirmation) {
      const account = agentResults.some(
        (r) => r.agent === "expense_agent" || r.agent === "order_agent",
      );
      const facts = [
        memoryConfirmation,
        ...agentResults.map((r) =>
          typeof r.result === "string" ? r.result : JSON.stringify(r.result),
        ),
      ]
        .filter(Boolean)
        .join("\n\n");
      const outcome = turnOutcome(
        account ? "account" : memoryConfirmation ? "memory" : "shopping",
        userMessage,
        facts,
        updatedPendingOptions,
        conversationContext,
      );
      return {
        response: await streamOutcome(outcome, onChunk),
        pendingOptions: updatedPendingOptions,
      };
    }

    const finalPayload = {
      userRequest: userMessage,
      responseMode: "conversation",
      conversationContext: JSON.parse(
        formatConversationContext(conversationContext),
      ),
      memoryProcessing: formatMemoryOperationContext(conversationContext),
      workflowResults: agentResults,
    };
    const finalResponse = await streamFinalResponse(
      [
        {
          role: "system",
          content: [
            supervisorAgentFinalResponsePrompt,
            conversationContextInstructions,
            "Answer in the user’s language, like a helpful roommate. No tools ran this turn. Never promise a split. For unresolved cart sharing requests ask for the product and full member names. Never imply a cart change, payment, order, or memory change. Use recent context only when relevant, and avoid repeating previous replies.",
          ].join("\n\n"),
        },
        { role: "user", content: JSON.stringify(finalPayload) },
      ],
      onChunk,
    ).catch((error: unknown) => {
      console.warn(
        "Conversation response unavailable",
        error instanceof Error ? error.name : "unknown",
      );
      return "I couldn’t respond just now. Please try that message once more.";
    });
    return { response: finalResponse, pendingOptions: updatedPendingOptions };
  }
}
