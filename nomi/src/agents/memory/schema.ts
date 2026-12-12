import { z } from "zod";

import { USER_MEMORY_CATEGORIES } from "@/src/lib/memory/user/types";

const upsertMemorySchema = z.object({
  action: z.literal("upsert"),

  category: z.enum(USER_MEMORY_CATEGORIES),

  memoryKey: z
    .string()
    .min(1)
    .max(150)
    .regex(/^[a-z0-9]+(?:[._-][a-z0-9]+)*$/),

  value: z.string().min(1).max(500),
});

const deleteMemorySchema = z.object({
  action: z.literal("delete"),

  memoryKey: z
    .string()
    .min(1)
    .max(150)
    .regex(/^[a-z0-9]+(?:[._-][a-z0-9]+)*$/),
});

export const memoryExtractionSchema = z.object({
  operations: z
    .array(
      z.discriminatedUnion("action", [upsertMemorySchema, deleteMemorySchema]),
    )
    .max(10),

  requestType: z.enum(["none", "memory_only", "mixed", "memory_recall"]),

  requiresClarification: z.boolean(),

  clarificationQuestion: z.string().nullable(),
});

export type MemoryExtraction = z.infer<typeof memoryExtractionSchema>;
