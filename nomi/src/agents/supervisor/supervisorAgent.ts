import { llm } from "@/src/lib/langchain/chat";

import { createGroceryAgentTool } from "@/src/tools/supervisor/GroceryAgentTool";

import { orderAgentTool } from "@/src/tools/supervisor/OrderAgentTool";

import { expenseAgentTool } from "@/src/tools/supervisor/ExpenseAgentTool";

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
    // ========================================
    // 1. INITIALIZE SUPERVISOR TOOLS
    // ========================================

    const groceryAgentTool = createGroceryAgentTool(
      context,
      pendingOptions,
      conversationContext,

      // Trusted original user request.
      userMessage,
    );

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
`.trim();

    // ========================================
    // 3. SUPERVISOR ROUTING
    // ========================================

    const response: any = await modelWithAgents.invoke([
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
    ]);

    console.log(
      "SUPERVISOR TOOL CALLS:",
      response.tool_calls?.map((call: any) => call.name),
    );

    let updatedPendingOptions = pendingOptions;

    const agentResults: {
      agent: string;

      result: unknown;
      responseMode?: "deterministic" | "agentic";
    }[] = [];

    const hasSpecializedAgent = Boolean(response.tool_calls?.length);

    // ========================================
    // 4. EXECUTE SPECIALIZED AGENTS
    // ========================================

    if (response.tool_calls?.length) {
      for (const toolCall of response.tool_calls) {
        let toolResult: any;

        // ====================================
        // GROCERY AGENT
        // ====================================

        if (toolCall.name === "grocery_agent") {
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

            result:
              toolResult.responseMode === "deterministic"
                ? toolResult.lastResponse
                : formatAIResponse(toolResult.lastResponse),
            responseMode:
              toolResult.responseMode === "deterministic"
                ? "deterministic"
                : "agentic",
          });

          continue;
        }

        // ====================================
        // ORDER AGENT
        // ====================================

        if (toolCall.name === "order_agent") {
          toolResult = await orderAgentTool.invoke(toolCall.args);

          // ==================================
          // EXPENSE AGENT
          // ==================================
        } else if (toolCall.name === "expense_agent") {
          toolResult = await expenseAgentTool.invoke(toolCall.args);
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
    // 5. BUILD FINAL RESPONSE CONTEXT
    // ========================================

    const finalContext = hasSpecializedAgent
      ? {
          currentUser: {
            name: conversationContext.currentUser.name,

            firstName: conversationContext.currentUser.firstName,
          },

          currentGroup: {
            name: conversationContext.group.name,

            type: conversationContext.group.type,
          },
        }
      : JSON.parse(formatConversationContext(conversationContext));

    const finalPayload = {
      userRequest: userMessage,

      responseMode: hasSpecializedAgent ? "operation_result" : "conversation",

      conversationContext: finalContext,

      memoryProcessing: formatMemoryOperationContext(conversationContext),

      workflowResults: agentResults,
    };

    console.log("FINAL RESPONSE MODE:", {
      mode: finalPayload.responseMode,

      includesHistory: !hasSpecializedAgent,

      agents: agentResults.map((result) => result.agent),
    });

    // ========================================
    // 6. PREPARE VERIFIED MEMORY CONFIRMATION
    // ========================================

    const memoryConfirmation =
      conversationContext.memoryResult?.requestType === "mixed"
        ? formatMemoryResult(conversationContext)
        : conversationContext.memoryProcessingFailed
          ? "I couldn't process saved preferences for this request."
          : "";

    // Stream verified memory confirmation first.

    if (memoryConfirmation) {
      await onChunk?.(`${memoryConfirmation}\n\n`);
    }

    const standaloneResult =
      agentResults.length === 1 ? agentResults[0] : undefined;

    if (
      standaloneResult?.agent === "grocery_agent" &&
      standaloneResult.responseMode === "deterministic" &&
      typeof standaloneResult.result === "string"
    ) {
      console.log(
        "FINAL RESPONSE MODE: deterministic_catalog_or_clarification",
      );
      await onChunk?.(standaloneResult.result);
      return {
        response: [memoryConfirmation, standaloneResult.result]
          .filter(Boolean)
          .join("\n\n"),
        pendingOptions: updatedPendingOptions,
      };
    }

    // ========================================
    // 7. STREAM FINAL RESPONSE
    // ========================================

    const finalResponse = await streamFinalResponse(
      [
        {
          role: "system",

          content: `
${supervisorAgentFinalResponsePrompt}

${conversationContextInstructions}

FINAL RESPONSE CONTRACT:

- Answer only the current user request.

- In operation_result mode, use only the supplied
  current workflow results for operational facts.

- In conversation mode, use conversation history
  for relevant conversational questions.

- Never append a full cart unless the current user
  explicitly requested to view the cart.

- If an agent includes an unsolicited cart listing,
  omit that listing.

- Internal cart retrieval does not constitute
  a user-facing cart display request.

- Never append previous cart tables.

- Never append unrelated information.

- For successful modifications, confirm only
  the affected items and relevant quantities.

- For clear-cart requests, confirm the outcome
  without displaying a table.

- Never claim an operation succeeded if the
  workflow result does not confirm success.

- Preserve actual product names, quantities,
  prices and option ordering.

- If results are contradictory, acknowledge that
  the outcome could not be verified.

- Use the user's name when greeting them.

- Do not greet the user during every grocery operation.

- Do not end with generic follow-up questions.

MEMORY RESPONSE CONTRACT:

- Memory confirmations are generated separately
  by the application.

- Do not repeat memory confirmations.

- Do not claim that a preference was saved,
  updated or deleted.

- For mixed requests, respond only to the remaining
  grocery, order, expense or conversational request.

- Do not reveal private stored memories.

- Return only the relevant user-facing answer.

- If memoryProcessing.processingFailed is true,
  memory processing encountered an error.

- Never say "I've noted your preference",
  "I'll remember that", "I've saved your preference",
  or similar phrases when memory processing failed.

- Do not imply that persistent memory was updated
  without a verified successful operation.

- The application handles memory failure
  notifications separately.
            `.trim(),
        },
        {
          role: "user",

          content: JSON.stringify(finalPayload),
        },
      ],

      onChunk,
    );

    // ========================================
    // 8. COMBINE PERSISTED RESPONSE
    // ========================================

    const combinedResponse = [memoryConfirmation, finalResponse]
      .filter(Boolean)
      .join("\n\n");

    return {
      response: combinedResponse,

      pendingOptions: updatedPendingOptions,
    };
  }
}
