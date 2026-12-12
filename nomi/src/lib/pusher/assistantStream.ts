import { randomUUID } from "node:crypto";

import { pusherServer } from "./server";

export type AssistantStreamEvent = {
  type: "start" | "chunk" | "end" | "error";
  streamId: string;
  threadId: string;
  createdAt: string;
  userMessageId: number;
  content?: string;
  sequence?: number;
  messageId?: number;
};

type StreamListener = (event: AssistantStreamEvent) => void;

const EVENT_NAMES = {
  start: "assistant-stream-start",
  chunk: "assistant-stream-chunk",
  end: "assistant-stream-end",
  error: "assistant-stream-error",
} as const;

const FLUSH_INTERVAL = 100;
const MAX_CHUNK_BYTES = 3000;

export function createAssistantStream(
  threadId: string,
  userMessageId: number,
  listener?: StreamListener,
) {
  const streamId = randomUUID();

  const channel = `private-household-${threadId}`;

  const createdAt = new Date().toISOString();

  let started = false;
  let closed = false;
  let sequence = 0;

  let pendingContent = "";

  let timer: ReturnType<typeof setTimeout> | null = null;

  let publishQueue: Promise<void> = Promise.resolve();

  function publish(
    type: AssistantStreamEvent["type"],
    payload: Partial<AssistantStreamEvent> = {},
  ) {
    const event: AssistantStreamEvent = {
      ...payload,
      type,
      streamId,
      threadId,
      createdAt,
      userMessageId,
    };

    try {
      listener?.(event);
    } catch (error) {
      console.error("HTTP stream listener failed:", error);
    }

    publishQueue = publishQueue
      .then(async () => {
        await pusherServer.trigger(channel, EVENT_NAMES[type], event);
      })
      .catch((error) => {
        console.error(`Unable to publish ${EVENT_NAMES[type]}:`, error);
      });
  }

  function clearTimer() {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  }

  function flush() {
    clearTimer();

    if (!pendingContent) return;

    let batch = "";
    let bytes = 0;

    function emitBatch() {
      if (!batch) return;

      sequence += 1;

      publish("chunk", {
        content: batch,
        sequence,
      });

      batch = "";
      bytes = 0;
    }

    for (const character of pendingContent) {
      const size = Buffer.byteLength(character, "utf8");

      if (bytes + size > MAX_CHUNK_BYTES) {
        emitBatch();
      }

      batch += character;
      bytes += size;
    }

    emitBatch();

    pendingContent = "";
  }

  function scheduleFlush() {
    if (timer) return;

    timer = setTimeout(() => {
      timer = null;
      flush();
    }, FLUSH_INTERVAL);
  }

  async function onChunk(chunk: string) {
    if (!chunk || closed) return;

    if (!started) {
      started = true;

      publish("start");

      pendingContent += chunk;

      // Deliver the first text immediately.
      flush();

      return;
    }

    pendingContent += chunk;

    if (Buffer.byteLength(pendingContent, "utf8") >= MAX_CHUNK_BYTES) {
      flush();
      return;
    }

    scheduleFlush();
  }

  async function end(messageId: number) {
    if (closed) return;

    closed = true;

    flush();

    if (started) {
      publish("end", {
        messageId,
        sequence,
      });
    }

    await publishQueue;
  }

  async function error() {
    if (closed) return;

    closed = true;

    clearTimer();

    pendingContent = "";

    if (started) {
      publish("error");
    }

    await publishQueue;
  }

  return {
    streamId,
    onChunk,
    end,
    error,
  };
}
