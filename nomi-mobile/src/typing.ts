export type TypingEvent = {
  userId: number;
  session: string;
  sequence: number;
  typing: boolean;
};

// Keep stop events briefly so a delayed heartbeat cannot restart the indicator.
export function typingRoster(self: number) {
  const sessions = new Map<string, TypingEvent & { seen: number }>();
  return {
    receive(event: TypingEvent, now = Date.now()) {
      if (event.userId === self) return;
      const key = event.userId + ":" + event.session;
      if ((sessions.get(key)?.sequence ?? 0) >= event.sequence) return;
      sessions.set(key, { ...event, seen: now });
    },
    sent(id: number) {
      for (const entry of sessions.values())
        if (entry.userId === id) entry.typing = false;
    },
    active(now = Date.now()) {
      const users = new Set<number>();
      for (const [key, event] of sessions) {
        if (now - event.seen >= 15000) sessions.delete(key);
        else if (event.typing && now - event.seen < 5500)
          users.add(event.userId);
      }
      return [...users];
    },
  };
}
export function typingLabel(names: string[]) {
  if (!names.length) return "";
  if (names.length === 1) return names[0] + " is typing…";
  return (
    names.slice(0, -1).join(", ") +
    " and " +
    names[names.length - 1] +
    " are typing…"
  );
}
