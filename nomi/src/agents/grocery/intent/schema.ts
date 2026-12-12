import { z } from "zod";

import { GROCERY_INTENTS } from "./types";

export const groceryOperationSchema = z
  .object({
    intent: z.enum(GROCERY_INTENTS),

    request: z.string().trim().min(1).max(2000),

    allowPersonalization: z.boolean(),

    itemHint: z.string().trim().min(1).max(300).nullable(),

    quantity: z
      .number()
      .int()
      .positive()
      .max(Number.MAX_SAFE_INTEGER)
      .nullable(),
  })
  .superRefine((operation, ctx) => {
    // Additions require both product and quantity.
    if (operation.intent === "add_item") {
      if (!operation.itemHint) {
        ctx.addIssue({
          code: "custom",
          path: ["itemHint"],
          message: "An add operation requires an item hint.",
        });
      }

      if (operation.quantity === null) {
        ctx.addIssue({
          code: "custom",
          path: ["quantity"],
          message: "An add operation requires a quantity.",
        });
      }
    }

    // Catalog searches require a search target.
    if (operation.intent === "product_inquiry") {
      if (!operation.itemHint) {
        ctx.addIssue({
          code: "custom",
          path: ["itemHint"],
          message: "A catalog inquiry requires an item hint.",
        });
      }

      if (operation.quantity !== null) {
        ctx.addIssue({
          code: "custom",
          path: ["quantity"],
          message: "Catalog inquiries must not specify a purchase quantity.",
        });
      }
    }

    // Only additions and explicit selections use
    // purchase quantities in this phase.
    if (
      operation.intent !== "add_item" &&
      operation.intent !== "select_product" &&
      operation.quantity !== null
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["quantity"],
        message: "Quantity is not supported for this operation.",
      });
    }

    // Cart-wide operations have no product target.
    if (
      ["view_cart", "clear_cart", "other"].includes(operation.intent) &&
      operation.itemHint !== null
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["itemHint"],
        message: "This operation must not contain an item hint.",
      });
    }
  });

export const groceryIntentClassificationSchema = z
  .object({
    operations: z.array(groceryOperationSchema).max(20),

    requiresClarification: z.boolean(),

    clarificationQuestion: z.string().trim().min(1).nullable(),
  })
  .superRefine((result, ctx) => {
    if (result.requiresClarification && !result.clarificationQuestion) {
      ctx.addIssue({
        code: "custom",
        path: ["clarificationQuestion"],
        message: "A clarification question is required.",
      });
    }

    if (!result.requiresClarification && result.operations.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["operations"],
        message: "At least one grocery operation is required.",
      });
    }

    if (
      !result.requiresClarification &&
      result.clarificationQuestion !== null
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["clarificationQuestion"],
        message: "Clarification question must be null.",
      });
    }
  });

export type GroceryIntentExtraction = z.infer<
  typeof groceryIntentClassificationSchema
>;
