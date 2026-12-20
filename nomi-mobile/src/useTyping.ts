import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState } from "react-native";
import { api } from "./api";
import { typingLabel, typingRoster, type TypingEvent } from "./typing";
import type { Person } from "./models";

export function useTyping(
  groupId: number,
  self: number,
  visible: boolean,
  members: Person[],
) {
  const roster = useMemo(() => typingRoster(self), [self, groupId]);
  const [ids, setIds] = useState<number[]>([]);
  const sync = useCallback(() => {
    const next = roster.active();
    setIds((old) => (old.join() === next.join() ? old : next));
  }, [roster]);
  const receive = useCallback(
    (event: TypingEvent) => {
      roster.receive(event);
      sync();
    },
    [roster, sync],
  );
  const sent = useCallback(
    (id: number) => {
      roster.sent(id);
      sync();
    },
    [roster, sync],
  );
  useEffect(() => {
    if (!ids.length) return;
    const timer = setInterval(sync, 500);
    return () => clearInterval(timer);
  }, [ids, sync]);
  const session = useRef(
    Date.now().toString(36) + Math.random().toString(36).slice(2),
  );
  const sequence = useRef(0);
  const last = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const publish = useCallback(
    (typing: boolean) => {
      void api("pusher/typing", {
        groupId,
        session: session.current,
        sequence: ++sequence.current,
        typing,
      }).catch(() => {
        /* Presence is best effort. */
      });
    },
    [groupId],
  );
  const stop = useCallback(() => {
    clearTimeout(timer.current);
    if (last.current) publish(false);
    last.current = 0;
  }, [publish]);
  useEffect(() => {
    if (!visible) {
      stop();
      return;
    }
    const sub = AppState.addEventListener("change", (state) => {
      if (state !== "active") stop();
    });
    return () => {
      sub.remove();
      stop();
    };
  }, [visible, stop]);
  function edit(text: string) {
    if (!visible || !text.trim()) return stop();
    const now = Date.now();
    if (now - last.current >= 2000) {
      last.current = now;
      publish(true);
    }
    clearTimeout(timer.current);
    timer.current = setTimeout(stop, 2500);
  }
  const names = ids.map(
    (id) => members.find((m) => Number(m.user_id) === id)?.name || "Someone",
  );
  return { receive, sent, stop, edit, label: typingLabel(names) };
}
