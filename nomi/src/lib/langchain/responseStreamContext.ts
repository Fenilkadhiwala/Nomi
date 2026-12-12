import { AsyncLocalStorage } from "node:async_hooks";

import type { OnResponseChunk } from "./streamFinalResponse";

type ResponseStreamContext = {
  onChunk: OnResponseChunk;
};

export const responseStreamContext =
  new AsyncLocalStorage<ResponseStreamContext>();

export function getResponseStreamCallback(): OnResponseChunk | undefined {
  return responseStreamContext.getStore()?.onChunk;
}
