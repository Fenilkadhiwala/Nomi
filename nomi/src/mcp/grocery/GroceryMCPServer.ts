import { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";

import { searchProducts } from "../../services/product.service";

import {
  addToCart,
  adjustCartQuantity,
  displayCart,
  removeFromCart,
  updateCartQuantity,
} from "@/src/services/cart.service";

import { createAgentContext } from "@/src/types/agentContext";

// ============================================
// SHARED CONTEXT SCHEMA
// ============================================

const contextSchema = {
  groupId: z.number().int().positive(),
  userId: z.number().int().positive(),
};

// ============================================
// RESPONSE HELPERS
// ============================================

function successResponse(result: unknown) {
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(result),
      },
    ],
  };
}

function errorResponse(toolName: string, error: unknown) {
  // MCP stdio servers must log to stderr,
  // not stdout.
  console.error(`${toolName} failed:`, error);

  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify({
          success: false,
          error:
            error instanceof Error
              ? error.message
              : "An unexpected error occurred",
        }),
      },
    ],
    isError: true,
  };
}

// A server owns its transport. A fresh instance keeps simultaneous requests independent.
export function createGroceryMCPServer() {
  const groceryMCPServer = new McpServer({
    name: "nomi-grocery",
    version: "1.0.0",
  });

  groceryMCPServer.registerTool(
    "search_products",
    {
      title: "Search Products",

      description: "Search the Nomi grocery catalog for matching products.",

      inputSchema: z.object({
        itemHint: z.string().min(1),
      }),

      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },

    async ({ itemHint }) => {
      try {
        const products = await searchProducts(itemHint);

        return successResponse(products);
      } catch (error) {
        return errorResponse("search_products", error);
      }
    },
  );

  // ============================================
  // ADD TO CART
  // ============================================

  groceryMCPServer.registerTool(
    "add_to_cart",
    {
      title: "Add Item to Cart",

      description: "Add a selected product to the active group grocery cart.",

      inputSchema: z.object({
        ...contextSchema,

        productId: z.number().int().positive(),
        quantity: z.number().int().positive(),
      }),

      annotations: {
        readOnlyHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },

    async ({ groupId, userId, productId, quantity }) => {
      try {
        const context = createAgentContext(groupId, userId);

        const cartItem = await addToCart(context, productId, quantity);

        return successResponse({
          success: true,
          message: "Item added to cart successfully",
          cartItem,
        });
      } catch (error) {
        return errorResponse("add_to_cart", error);
      }
    },
  );

  // ============================================
  // DISPLAY CART
  // ============================================

  groceryMCPServer.registerTool(
    "display_cart",
    {
      title: "View Grocery Cart",

      description:
        "Retrieve the active group grocery cart, including items, quantities, prices and subtotal.",

      inputSchema: z.object({
        ...contextSchema,
      }),

      annotations: {
        readOnlyHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },

    async ({ groupId, userId }) => {
      try {
        const context = createAgentContext(groupId, userId);

        const cart = await displayCart(context);

        return successResponse(cart);
      } catch (error) {
        return errorResponse("display_cart", error);
      }
    },
  );

  // ============================================
  // UPDATE CART QUANTITY
  // ============================================

  groceryMCPServer.registerTool(
    "update_cart_quantity",
    {
      title: "Update Cart Quantity",

      description:
        "Set an existing group cart item's quantity to an exact number.",

      inputSchema: z.object({
        ...contextSchema,

        cartItemId: z.number().int().positive(),
        quantity: z.number().int().positive(),
      }),

      annotations: {
        readOnlyHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },

    async ({ groupId, userId, cartItemId, quantity }) => {
      try {
        const context = createAgentContext(groupId, userId);

        const result = await updateCartQuantity(context, cartItemId, quantity);

        return successResponse(result);
      } catch (error) {
        return errorResponse("update_cart_quantity", error);
      }
    },
  );

  // ============================================
  // ADJUST CART QUANTITY
  // ============================================

  groceryMCPServer.registerTool(
    "adjust_cart_quantity",
    {
      title: "Adjust Cart Quantity",

      description:
        "Increase or decrease an existing group cart item's quantity.",

      inputSchema: z.object({
        ...contextSchema,

        cartItemId: z.number().int().positive(),

        quantityChange: z
          .number()
          .int()
          .refine((value) => value !== 0, "Quantity change cannot be zero"),
      }),

      annotations: {
        readOnlyHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },

    async ({ groupId, userId, cartItemId, quantityChange }) => {
      try {
        const context = createAgentContext(groupId, userId);

        const result = await adjustCartQuantity(
          context,
          cartItemId,
          quantityChange,
        );

        return successResponse(result);
      } catch (error) {
        return errorResponse("adjust_cart_quantity", error);
      }
    },
  );

  // ============================================
  // REMOVE FROM CART
  // ============================================

  groceryMCPServer.registerTool(
    "remove_from_cart",
    {
      title: "Remove Cart Item",

      description:
        "Remove an entire cart entry from the active group grocery cart.",

      inputSchema: z.object({
        ...contextSchema,

        cartItemId: z.number().int().positive(),
      }),

      annotations: {
        readOnlyHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },

    async ({ groupId, userId, cartItemId }) => {
      try {
        const context = createAgentContext(groupId, userId);

        const result = await removeFromCart(context, cartItemId);

        return successResponse(result);
      } catch (error) {
        return errorResponse("remove_from_cart", error);
      }
    },
  );
  return groceryMCPServer;
}
