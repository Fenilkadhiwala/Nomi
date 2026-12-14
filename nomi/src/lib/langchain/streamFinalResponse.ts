import type { BaseMessageLike } from "@langchain/core/messages";

import { llm } from "./chat";

import { extractAIText, formatAIResponse } from "./formatResponse";

import { StreamResponseFilter } from "./streamResponseFilter";

export type OnResponseChunk = (chunk: string) => void | Promise<void>;

export async function streamFinalResponse(
  messages: BaseMessageLike[],
  onChunk?: OnResponseChunk,
  signal?: AbortSignal,
): Promise<string> {
  const filter = new StreamResponseFilter();

  const stream = await llm.stream(messages, { signal });

  let fullResponse = "";

  async function emit(text: string) {
    if (!text) return;

    fullResponse += text;

    await onChunk?.(text);
  }

  for await (const chunk of stream) {
    const rawText = extractAIText(chunk.content);

    if (!rawText) continue;

    await emit(filter.push(rawText));
  }

  await emit(filter.flush());

  return formatAIResponse(fullResponse);
}
