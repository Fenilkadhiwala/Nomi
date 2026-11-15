export const NOMI_MEMBER = {
  id: "nomi",
  name: "Nomi",
  role: "assistant",
  description: "Your grocery AI assistant",
  avatar: "/avatars/nomi-3d.png",
} as const;

export function getDisplayMemberCount(
  humanMemberCount: number | null | undefined,
): number {
  return Math.max(0, humanMemberCount ?? 0) + 1;
}
