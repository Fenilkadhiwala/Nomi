import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { createGroceryMCPServer } from "./GroceryMCPServer";

import type { AgentContext } from "@/src/types/agentContext";

export class GroceryMCPClient {
  private client: Client;
  private readonly server = createGroceryMCPServer();

  private readonly context: AgentContext;

  constructor(context: AgentContext) {
    this.context = Object.freeze({
      ...context,
    });

    this.client = new Client({
      name: "nomi-grocery-client",
      version: "1.0.0",
    });
  }

  // ==========================================
  // CONNECT
  // ==========================================

  async connect() {
    // Run the same tools inside the deployed function. Only the standalone
    // development entry point uses stdin/stdout.
    const [client, server] = InMemoryTransport.createLinkedPair();
    await this.server.connect(server);
    await this.client.connect(client);
  }

  // ==========================================
  // SHARED MCP TOOL EXECUTION
  // ==========================================

  private async executeTool(
    name: string,
    args: Record<string, unknown>,
    includeContext = true,
  ) {
    const toolArguments = includeContext
      ? {
          ...args,

          // Trusted context always takes precedence.
          groupId: this.context.groupId,
          userId: this.context.userId,
        }
      : args;

    const result = await this.client.callTool({
      name,
      arguments: toolArguments,
    });

    const content = Array.isArray(result.content) ? result.content : [];

    const textContent = content.find((item) => item.type === "text");

    if (
      !textContent ||
      !("text" in textContent) ||
      typeof textContent.text !== "string"
    ) {
      throw new Error(`Invalid ${name} response`);
    }

    if (result.isError) {
      let reason: string | undefined;
      try {
        reason = JSON.parse(textContent.text)?.error;
      } catch {
        // MCP schema validation errors are plain text.
      }
      throw new Error(reason ?? `${name} failed`);
    }
    return JSON.parse(textContent.text);
  }

  // ==========================================
  // SEARCH PRODUCTS
  // ==========================================

  async searchProducts(itemHint: string) {
    return this.executeTool(
      "search_products",
      {
        itemHint,
      },
      false,
    );
  }

  // ==========================================
  // ADD TO CART
  // ==========================================

  async addToCart(productId: number, quantity: number) {
    return this.executeTool("add_to_cart", {
      productId,
      quantity,
    });
  }

  // ==========================================
  // DISPLAY CART
  // ==========================================

  async displayCart() {
    return this.executeTool("display_cart", {});
  }

  // ==========================================
  // UPDATE CART QUANTITY
  // ==========================================

  async updateCartQuantity(cartItemId: number, quantity: number) {
    return this.executeTool("update_cart_quantity", {
      cartItemId,
      quantity,
    });
  }

  // ==========================================
  // ADJUST CART QUANTITY
  // ==========================================

  async adjustCartQuantity(cartItemId: number, quantityChange: number) {
    return this.executeTool("adjust_cart_quantity", {
      cartItemId,
      quantityChange,
    });
  }

  // ==========================================
  // REMOVE FROM CART
  // ==========================================

  async removeFromCart(cartItemId: number) {
    return this.executeTool("remove_from_cart", {
      cartItemId,
    });
  }

  // ==========================================
  // DISCONNECT
  // ==========================================

  async disconnect() {
    await Promise.all([this.client.close(), this.server.close()]);
  }
}
