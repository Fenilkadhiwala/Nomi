import { fetch } from "expo/fetch";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import type { ChatStreamEvent } from "./shared/chatStream";
import { apiOrigin, decodeStream } from "./logic";
import type { User } from "./models";

const web = Platform.OS === "web";
const defaultOrigin = __DEV__
  ? Platform.OS === "android"
    ? "http://10.0.2.2:3000"
    : "http://127.0.0.1:3000"
  : "https://shopwithnomi.com";
export const origin = web
  ? window.location.origin
  : apiOrigin(process.env.EXPO_PUBLIC_API_ORIGIN || defaultOrigin, __DEV__);
const key = "nomi.session." + origin.replace(/[^\w.-]/g, "_");
let token: string | null = null;
let expired = () => {};
export function onExpired(fn: () => void) {
  expired = fn;
}
export async function restore() {
  if (web) return true;
  token = await SecureStore.getItemAsync(key);
  return !!token;
}
export async function forget() {
  token = null;
  if (!web) await SecureStore.deleteItemAsync(key);
}
async function request(
  path: string,
  body?: unknown,
  method = body === undefined ? "GET" : "POST",
  signal?: AbortSignal,
) {
  const session = token;
  const form = typeof body === "string";
  const response = await fetch(origin + "/api/" + path, {
    method,
    signal,
    credentials: web ? "same-origin" : "omit",
    redirect: "error",
    headers: {
      ...(!web && { "X-Nomi-Client": "native" }),
      ...(session && { Authorization: "Bearer " + session }),
      ...(body !== undefined && {
        "Content-Type": form
          ? "application/x-www-form-urlencoded"
          : "application/json",
      }),
      Accept:
        path === "get-ai-response"
          ? "application/x-ndjson"
          : "application/json",
    },
    body: form ? body : JSON.stringify(body),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    if (
      response.status === 401 &&
      path !== "login" &&
      path !== "register" &&
      session === token
    ) {
      expired();
      await forget();
    }
    throw Error(
      data?.error?.message ??
        data?.message ??
        (typeof data?.error === "string"
          ? data.error
          : "Request failed (" + response.status + ")."),
    );
  }
  return response;
}
export async function api<T>(
  path: string,
  body?: unknown,
  method?: string,
  signal?: AbortSignal,
): Promise<T> {
  return (await request(path, body, method, signal)).json();
}
export async function authenticate(
  email: string,
  password: string,
  name?: string,
) {
  const data = await api<{ user: User; token?: string }>(
    name === undefined ? "login" : "register",
    { email: email.trim(), password, name: name?.trim() },
  );
  if (!web) {
    if (!data.token)
      throw Error("This server needs the Nomi mobile API update.");
    await SecureStore.setItemAsync(key, data.token, {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    });
    token = data.token;
  }
  return data.user;
}
export async function stream(
  message: string,
  threadId: string,
  dispatch: (e: ChatStreamEvent) => void,
  signal: AbortSignal,
  replyToId?:string,
) {
  const response = await request(
    "get-ai-response",
    { message, threadId,replyToId },
    "POST",
    signal,
  );
  const reader = response.body?.getReader();
  if (!reader) throw Error("Couldn’t open the conversation stream.");
  const decoder = new TextDecoder();
  const events = decodeStream(dispatch);
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      events.push(decoder.decode(value, { stream: true }));
    }
    events.push(decoder.decode());
    events.finish();
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
const artCache = new Map<number, string>();
export async function illustration(id: number, signal: AbortSignal) {
  const cached = artCache.get(id);
  if (cached) return cached;
  const xml = await (
    await request("product-image/" + id, undefined, "GET", signal)
  ).text();
  if (!xml.startsWith("<svg")) throw Error("Invalid illustration");
  if (artCache.size >= 150) artCache.clear();
  artCache.set(id, xml);
  return xml;
}
