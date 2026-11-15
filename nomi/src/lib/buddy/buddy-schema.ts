import { z } from "zod";

export const buddyConfigSchema = z
  .object({
    color: z.enum([
      "mint",
      "lavender",
      "sky",
      "peach",
      "pink",
      "yellow",
      "teal",
      "cream",
    ]),
    eyes: z.enum(["round", "happy", "sleepy"]),
    mouth: z.enum(["smile", "open", "neutral"]),
    accessory: z.enum(["none", "cap", "headphones", "bow", "glasses"]),
  })
  .strict();

export type BuddyConfig = z.infer<typeof buddyConfigSchema>;

export const DEFAULT_BUDDY_CONFIG: BuddyConfig = {
  color: "mint",
  eyes: "round",
  mouth: "smile",
  accessory: "none",
};

export function normalizeBuddyConfig(value: unknown): BuddyConfig {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ...DEFAULT_BUDDY_CONFIG };
  }

  const candidate = {
    ...DEFAULT_BUDDY_CONFIG,
    ...value,
  };

  const parsed = buddyConfigSchema.safeParse(candidate);

  return parsed.success ? parsed.data : { ...DEFAULT_BUDDY_CONFIG };
}
