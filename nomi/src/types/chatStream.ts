import type { ChatMessage } from "./types";

export type AssistantStreamEvent = {
  type: "start" | "chunk" | "end" | "error";

  streamId: string;
  threadId: string;

  createdAt?: string;

  userMessageId?: number | string;

  content?: string;

  sequence?: number;

  messageId?: number | string;
};

export type ChatStreamResult = {
  response: string;
  status: string;
  itemCount: number;
};

export type ChatStreamEvent =
  | AssistantStreamEvent
  | {
      type: "accepted";
      threadId: string;
    }
  | {
      type: "message";
      message: ChatMessage;
    }
  | {
      type: "silent";
    }
  | {
      type: "done";
      result: ChatStreamResult;
    }
  | {
      type: "request_error";
      message: string;
    };

export type StreamingChatMessage = {
  streamId: string;
  threadId: string;

  content: string;
  createdAt: string;

  sequence: number;

  updatedAt: number;
};
