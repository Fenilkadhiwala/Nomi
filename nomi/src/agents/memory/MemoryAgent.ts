import { HumanMessage, SystemMessage } from "@langchain/core/messages";

import { llm } from "@/src/lib/langchain/chat";

import {
  extractAIText,
  formatAIResponse,
} from "@/src/lib/langchain/formatResponse";

import type { AgentContext } from "@/src/types/agentContext";

import type { ConversationContext } from "@/src/lib/memory/types";

import type {
  MemoryAgentResult,
  MemoryOperationResult,
} from "@/src/lib/memory/user/types";

import { saveMemory, forgetMemory } from "@/src/services/memory.service";

import { memoryAgentPrompt } from "./prompts";

import { memoryExtractionSchema, type MemoryExtraction } from "./schema";

const MAX_EXTRACTION_ATTEMPTS = 2;

const ALLOWED_MEMORY_CATEGORIES = [
  "brand_preference",
  "product_preference",
  "food_dislike",
  "shopping_preference",
];

const jsonOutputInstructions = `
Return exactly one valid JSON object.

Do not return Markdown.
Do not return explanations.
Do not return thinking tags.
Do not return code fences.
Do not call any tools.

The JSON object must follow this structure:

{
  "operations": [],
  "requestType": "none",
  "requiresClarification": false,
  "clarificationQuestion": null
}

Allowed requestType values:

- none
- memory_only
- mixed
- memory_recall

For an upsert operation:

{
  "action": "upsert",
  "category": "product_preference",
  "memoryKey": "milk.preference",
  "value": "Almond milk"
}

For a delete operation:

{
  "action": "delete",
  "memoryKey": "milk.preference"
}

Example input:
"I prefer almond milk."

Expected JSON output:

{
  "operations": [
    {
      "action": "upsert",
      "category": "product_preference",
      "memoryKey": "milk.preference",
      "value": "Almond milk"
    }
  ],
  "requestType": "memory_only",
  "requiresClarification": false,
  "clarificationQuestion": null
}

Example input:
"Add two cartons of milk."

Expected JSON output:

{
  "operations": [],
  "requestType": "none",
  "requiresClarification": false,
  "clarificationQuestion": null
}

Return only the JSON object.
`.trim();

export class MemoryAgent {
  // ========================================
  // 1. PARSE AND VALIDATE JSON
  // ========================================

  private parseExtraction(rawText: string): MemoryExtraction {
    const cleanedText = formatAIResponse(rawText)
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/, "")
      .trim();

    const parsed: unknown = JSON.parse(cleanedText);

    return memoryExtractionSchema.parse(parsed);
  }

  // ========================================
  // 2. EXTRACT MEMORY USING NORMAL LLM CALL
  // ========================================

  private async extractMemories(
    userMessage: string,
    conversationContext: ConversationContext,
  ): Promise<MemoryExtraction> {
    const payload = JSON.stringify({
      currentUser: {
        name: conversationContext.currentUser.name,
      },

      existingMemories: conversationContext.userMemories,

      currentMessage: userMessage,
    });

    for (let attempt = 1; attempt <= MAX_EXTRACTION_ATTEMPTS; attempt++) {
      try {
        const response = await llm.invoke([
          new SystemMessage(
            `
${memoryAgentPrompt}

${jsonOutputInstructions}

${
  attempt > 1
    ? "Your previous response was invalid. Return valid JSON matching the required structure."
    : ""
}
            `.trim(),
          ),

          new HumanMessage(payload),
        ]);

        const rawText = extractAIText(response.content);

        if (process.env.NODE_ENV === "development") {
          console.log("MEMORY EXTRACTION RAW RESPONSE:", rawText);
        }

        const extraction = this.parseExtraction(rawText);

        if (process.env.NODE_ENV === "development") {
          console.log(
            "MEMORY EXTRACTION RESULT:",
            JSON.stringify(extraction, null, 2),
          );
        }

        return extraction;
      } catch (error) {
        console.error(`MEMORY EXTRACTION ATTEMPT ${attempt} FAILED:`, error);

        if (attempt === MAX_EXTRACTION_ATTEMPTS) {
          throw new Error("Unable to extract valid memory operations.");
        }
      }
    }

    throw new Error("Memory extraction failed.");
  }

  // ========================================
  // 3. MAIN MEMORY AGENT WORKFLOW
  // ========================================

  async run(
    userMessage: string,
    context: AgentContext,
    conversationContext: ConversationContext,
  ): Promise<MemoryAgentResult> {
    // Validate authenticated context.

    if (
      conversationContext.currentUser.id !== context.userId ||
      conversationContext.group.id !== context.groupId
    ) {
      throw new Error("Invalid memory agent context.");
    }

    const message = userMessage.trim();

    // A cart assignment is a one-time instruction, even when written as a
    // fragment. The extractor may see saved preferences, but those alone
    // must never authorize a new memory operation.
    const memorySignal =
      /\b(?:remember|forget|save|saved|preferences?|prefer|favo[u]?rite|usually|always|every time|from now on|memories|memory|know about me|i (?:really )?(?:like|love|hate|dislike|avoid|don't like|do not like))\b/i;
    if (!memorySignal.test(message.replaceAll("’", "'"))) {
      return {
        operations: [],
        requestType: "none",
        requiresClarification: false,
        clarificationQuestion: null,
      };
    }

    // ========================================
    // 4. EXTRACT MEMORY OPERATIONS
    // ========================================

    const validated = await this.extractMemories(message, conversationContext);

    // ========================================
    // 5. HANDLE CLARIFICATION
    // ========================================

    if (validated.requiresClarification) {
      return {
        operations: [],

        requestType: validated.requestType,

        requiresClarification: true,

        clarificationQuestion:
          validated.clarificationQuestion ??
          "Could you clarify which preference you mean?",
      };
    }

    // ========================================
    // 6. HANDLE NON-MUTATING REQUESTS
    // ========================================

    if (
      validated.requestType === "none" ||
      validated.requestType === "memory_recall"
    ) {
      return {
        operations: [],

        requestType: validated.requestType,

        requiresClarification: false,

        clarificationQuestion: null,
      };
    }

    // ========================================
    // 7. EXECUTE MEMORY OPERATIONS
    // ========================================

    const results: MemoryOperationResult[] = [];

    const existingKeys = new Set(
      conversationContext.userMemories.map((memory) => memory.key),
    );

    for (const operation of validated.operations) {
      try {
        // ====================================
        // CREATE OR UPDATE MEMORY
        // ====================================

        if (operation.action === "upsert") {
          if (!ALLOWED_MEMORY_CATEGORIES.includes(operation.category)) {
            results.push({
              action: "upsert",

              memoryKey: operation.memoryKey,

              success: false,

              error: "This memory category is not supported yet.",
            });

            continue;
          }

          const result = await saveMemory(context, {
            category: operation.category,

            memoryKey: operation.memoryKey,

            memoryValue: {
              value: operation.value,
            },

            sourceMessageId: conversationContext.currentMessageId,
          });

          if (result.success) {
            existingKeys.add(operation.memoryKey);
          }

          console.log("MEMORY UPSERT RESULT:", {
            userId: context.userId,

            success: result.success,
          });

          results.push({
            action: "upsert",

            memoryKey: operation.memoryKey,

            success: result.success,
          });

          continue;
        }

        // ====================================
        // DELETE MEMORY
        // ====================================

        if (operation.action === "delete") {
          if (!existingKeys.has(operation.memoryKey)) {
            results.push({
              action: "delete",

              memoryKey: operation.memoryKey,

              success: false,

              error: "Memory not found.",
            });

            continue;
          }

          const result = await forgetMemory(context, operation.memoryKey);

          if (result.success) {
            existingKeys.delete(operation.memoryKey);
          }

          console.log("MEMORY DELETE RESULT:", {
            userId: context.userId,

            success: result.success,
          });

          results.push({
            action: "delete",

            memoryKey: operation.memoryKey,

            success: result.success,
          });
        }
      } catch (error) {
        console.error("MEMORY OPERATION FAILED:", error);

        results.push({
          action: operation.action,

          memoryKey: operation.memoryKey,

          success: false,

          error: "Memory operation failed.",
        });
      }
    }

    // ========================================
    // 8. RETURN VERIFIED RESULTS
    // ========================================

    return {
      operations: results,

      requestType: validated.requestType,

      requiresClarification: false,

      clarificationQuestion: null,
    };
  }
}
