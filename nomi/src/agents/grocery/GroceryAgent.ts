import { GroceryMCPClient } from "../../mcp/grocery/GroceryMCPClient";

import { createSearchProductsTool } from "../../tools/grocery/searchProductsTool";

import { createAddProductTool } from "@/src/tools/grocery/addProductTool";

import { createDisplayCartTool } from "@/src/tools/grocery/displayCartTool";

import { createUpdateCartQuantityTool } from "@/src/tools/grocery/updateCartQuantityTool";

import { createAdjustCartQuantityTool } from "@/src/tools/grocery/adjustCartQuantityTool";

import { createRemoveFromCartTool } from "@/src/tools/grocery/removeFromCartTool";

import type { AgentContext } from "@/src/types/agentContext";

import type { PendingProductGroup } from "@/src/lib/graph/state";

import type { ConversationContext } from "@/src/lib/memory/types";

import { classifyGroceryIntent } from "./intent/groceryIntentClassifier";

import {
  canExecuteCatalogSearch,
  executeCatalogSearch,
} from "./executors/catalogSearchExecutor";

import { executeGuardedGrocery } from "./executors/guardedGroceryExecutor";

import type { GuardedToolName } from "./executors/guardedGroceryExecutor";

export class GroceryAgent {
  private readonly groceryClient: GroceryMCPClient;

  private readonly context: AgentContext;

  constructor(context: AgentContext) {
    this.context = Object.freeze({
      ...context,
    });

    this.groceryClient = new GroceryMCPClient(this.context);
  }

  async connect() {
    await this.groceryClient.connect();
  }

  async disconnect() {
    await this.groceryClient.disconnect();
  }

  async run(
    userMessage: string,

    pendingOptions: PendingProductGroup[],

    conversationContext: ConversationContext,
  ) {
    // ====================================
    // 1. VERIFY CONTEXT
    // ====================================

    if (
      conversationContext.currentUser.id !== this.context.userId ||
      conversationContext.group.id !== this.context.groupId
    ) {
      throw new Error("Invalid grocery conversation context.");
    }

    // ====================================
    // 2. CLASSIFY ORIGINAL REQUEST
    // ====================================

    const classification = await classifyGroceryIntent(
      userMessage,
      pendingOptions,
      conversationContext,
    );

    if (
      classification.requiresClarification ||
      classification.source === "fallback"
    ) {
      return {
        response:
          classification.clarificationQuestion ??
          "Could you clarify your grocery request?",

        pendingOptions,

        responseMode: "deterministic" as const,
      };
    }

    // ====================================
    // 3. PRESERVE PHASE 4C CATALOG PATH
    // ====================================

    if (canExecuteCatalogSearch(classification)) {
      const result = await executeCatalogSearch(
        classification,
        this.groceryClient,
      );

      return {
        response: result.response,

        pendingOptions,

        responseMode: result.responseMode,
      };
    }

    // ====================================
    // 4. INITIALIZE TOOLS
    // ====================================

    const availableMemories = conversationContext.memoryProcessingFailed
      ? []
      : conversationContext.userMemories;

    const tools = {
      search_products: createSearchProductsTool(
        this.groceryClient,
        availableMemories,
      ),

      add_to_cart: createAddProductTool(this.groceryClient),

      display_cart: createDisplayCartTool(this.groceryClient),

      update_cart_quantity: createUpdateCartQuantityTool(this.groceryClient),

      adjust_cart_quantity: createAdjustCartQuantityTool(this.groceryClient),

      remove_from_cart: createRemoveFromCartTool(this.groceryClient),
    };

    // ====================================
    // 5. GUARDED TOOL ADAPTER
    // ====================================

    async function invokeTool(
      toolName: GuardedToolName,

      args: Record<string, unknown>,
    ): Promise<unknown> {
      // The executor validates arguments before
      // reaching this adapter. Each LangChain
      // tool also applies its own Zod schema.

      const tool: any = tools[toolName];

      return tool.invoke(args as never);
    }

    // ====================================
    // 6. EXECUTE GUARDED OPERATIONS
    // ====================================

    const result = await executeGuardedGrocery({
      context: this.context,

      conversationContext,

      originalRequest: userMessage,

      classification,

      pendingOptions,

      invokeTool,
    });

    return {
      response: result.response,

      pendingOptions: result.pendingOptions,

      responseMode: result.responseMode,
    };
  }
}
