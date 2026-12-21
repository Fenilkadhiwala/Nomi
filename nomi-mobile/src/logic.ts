import type { ChatMessage, PendingProductGroup } from "./shared/types";
import type { ChatStreamEvent } from "./shared/chatStream";
export function apiOrigin(input: string, development: boolean) {
  const url = new URL(input);
  if (
    (url.protocol !== "https:" && !(development && url.protocol === "http:")) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/"
  )
    throw Error(
      "Set EXPO_PUBLIC_API_ORIGIN to the HTTPS origin of the Nomi server.",
    );
  return url.origin;
}
export function inviteToken(input: string) {
  return /^(?:(?:https:\/\/(?:www\.)?shopwithnomi\.com\/|nomi:\/\/)invite\/)?([a-f0-9]{64})\/?(?:[?#].*)?$/i.exec(
    input.trim(),
  )?.[1];
}
// A housemate chatting while you read a recipe shouldn't hide its action.
// Stop at your own next message. The server also validates the quoted offer.
export function recipeActionId(
  rows: ChatMessage[],
  user: number,
  now = Date.now(),
) {
  for (let i = rows.length - 1; i >= Math.max(0, rows.length - 30); i--) {
    const m = rows[i];
    if (m.role === "user" && Number(m.sender_id) === user) break;
    const offer = m.metadata?.recipeOffer;
    if (
      m.role === "assistant" &&
      offer?.userId === user &&
      !m.metadata?.is_streaming
    )
      return offer.expiresAt > now ? m.id : undefined;
  }
}
export function choicesFor(message: ChatMessage, group: number) {
  const meta = message.metadata;
  return message.role === "assistant"
    ? meta?.suggestions?.filter(
        (c) =>
          c.groupId === group &&
          c.products.length &&
          c.sourceMessageId != null &&
          String(c.sourceMessageId) === String(meta.reply_to_message_id),
      )
    : [];
}
export function canChoose(c: PendingProductGroup, user: number) {
  return (
    !!c.sourceMessageId &&
    c.requestedByUserId === user &&
    !c.selectedProductId &&
    !!c.expiresAt &&
    Date.parse(c.expiresAt) > Date.now()
  );
}
export function cents(v: string, max = 100000000) {
  if (!/^\d+(?:[.,]\d{1,2})?$/.test(v)) return NaN;
  const [d, f = ""] = v.split(/[.,]/);
  const n = Number(d) * 100 + Number(f.padEnd(2, "0"));
  return n <= max ? n : NaN;
}
export function decodeStream(onEvent: (event: ChatStreamEvent) => void) {
  let pending = "",
    done = false;
  function parse(line: string) {
    if (!line.trim()) return;
    const event = JSON.parse(line) as ChatStreamEvent;
    if (event.type === "request_error") throw Error(event.message);
    if (event.type === "done") done = true;
    onEvent(event);
  }
  return {
    push(chunk: string) {
      const lines = (pending + chunk).split("\n");
      pending = lines.pop()!;
      lines.forEach(parse);
    },
    finish() {
      parse(pending);
      if (!done)
        throw Error(
          "Connection interrupted. Check the chat before sending again.",
        );
    },
  };
}
// HTTP and Pusher deliver the same chunks, sometimes out of order.
export function timeline(thread: string) {
  const rows = new Map<string, ChatMessage>();
  const streams = new Map<
    string,
    { parts: Map<number, string>; lastSeen: number }
  >();
  const finished = new Set<string>();
  const put = (m: ChatMessage) => {
    if (m.thread_id && m.thread_id !== thread) return;
    const stream = m.metadata?.stream_id;
    if (stream) {
      finished.add(stream);
      streams.delete(stream);
      rows.delete("live-" + stream);
    }
    const id = String(m.id);
    const old = rows.get(id);
    if (old?.metadata?.suggestions && m.metadata?.suggestions) {
      const picks = old.metadata.suggestions;
      m = {
        ...m,
        metadata: {
          ...m.metadata,
          suggestions: m.metadata.suggestions.map((s) => ({
            ...s,
            selectedProductId:
              s.selectedProductId ??
              picks.find(
                (p) =>
                  p.itemIndex === s.itemIndex &&
                  p.sourceMessageId === s.sourceMessageId,
              )?.selectedProductId,
          })),
        },
      };
    }
    rows.set(id, { ...m, id });
  };
  function event(e: ChatStreamEvent) {
    if (e.type === "message") return put(e.message);
    if (!("streamId" in e) || e.threadId !== thread || finished.has(e.streamId))
      return;
    const id = "live-" + e.streamId;
    if (e.type === "error") {
      rows.delete(id);
      streams.delete(e.streamId);
      finished.add(e.streamId);
    }
    if (e.type !== "chunk" || !e.sequence || !e.content) return;
    const parts = streams.get(e.streamId)?.parts ?? new Map<number, string>();
    parts.set(e.sequence, e.content);
    streams.set(e.streamId, { parts, lastSeen: Date.now() });
    let content = "";
    for (let i = 1; parts.has(i); i++) content += parts.get(i);
    if (content)
      rows.set(id, {
        id,
        role: "assistant",
        created_at: e.createdAt,
        content,
        metadata: { is_streaming: true, stream_id: e.streamId },
      });
  }
  return {
    put,
    event,
    prune(now = Date.now()) {
      let changed = false;
      for (const [streamId, { lastSeen }] of streams) {
        if (now - lastSeen < 120000) continue;
        event({ type: "error", streamId, threadId: thread });
        changed = true;
      }
      return changed;
    },
    list: () =>
      Array.from(rows.values()).sort(
        (a, b) =>
          Date.parse(a.created_at ?? "") - Date.parse(b.created_at ?? "") ||
          Number(a.id) - Number(b.id),
      ),
  };
}
