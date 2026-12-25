// Expo calls this handler for foreground presentation. Background alerts are
// presented by the OS using the sound and channel in the remote payload.
export const foregroundBehavior = {
  shouldShowBanner: false,
  shouldShowList: false,
  shouldPlaySound: false,
  shouldSetBadge: false,
};

export function pushDestination(
  data: Record<string, unknown> | null | undefined,
  userId: number,
) {
  if (!data || Number(data.userId) !== userId) return;
  const groupId = data.groupId;
  if (
    typeof groupId !== "number" ||
    !Number.isSafeInteger(groupId) ||
    groupId <= 0
  )
    return;
  return {
    groupId,
    tab:
      data.type === "decision"
        ? "Cart"
        : data.type === "expense"
          ? "Expenses"
          : "Chat",
  } as const;
}
