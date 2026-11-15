export const BUDDY_COLORS = {
  mint: "#A8DDB5",
  lavender: "#C9B5F0",
  sky: "#9ED6F5",
  peach: "#FFC39F",
  pink: "#F5B5C9",
  yellow: "#FFE08A",
  teal: "#91D8D0",
  cream: "#F4E4C3",
} as const;

export type BuddyColor = keyof typeof BUDDY_COLORS;

export type BuddyEyes = "round" | "happy" | "sleepy";

export type BuddyMouth = "smile" | "open" | "neutral";

export type BuddyAccessory = "none" | "cap" | "headphones" | "bow" | "glasses";

export interface BuddyConfig {
  color: BuddyColor;
  eyes: BuddyEyes;
  mouth: BuddyMouth;
  accessory: BuddyAccessory;
}

export const DEFAULT_BUDDY: BuddyConfig = {
  color: "mint",
  eyes: "round",
  mouth: "smile",
  accessory: "none",
};

export const BUDDY_ACCESSORIES: {
  value: BuddyAccessory;
  label: string;
}[] = [
  { value: "none", label: "None" },
  { value: "cap", label: "Cap" },
  { value: "headphones", label: "Headphones" },
  { value: "bow", label: "Bow" },
  { value: "glasses", label: "Glasses" },
];
