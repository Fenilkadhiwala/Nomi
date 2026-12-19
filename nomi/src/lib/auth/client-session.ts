// The marker selects a transport, never an identity. Native clients have no
// ambient authority. A native request must never fall back to a web cookie.
type HeaderReader = Pick<Headers, "get">;
export const isMobile = (headers: HeaderReader) =>
  headers.get("x-nomi-client") === "native";

export function requestAllowed(headers: HeaderReader, expected?: string) {
  const origin = headers.get("origin");
  if (isMobile(headers)) {
    if (headers.get("cookie") || headers.get("sec-fetch-site")) return false;
    if (origin === null) return true;
  }
  if (!origin || !expected) return false;
  try {
    const url = new URL(expected);
    return ["https:", "http:"].includes(url.protocol) && origin === url.origin;
  } catch {
    return false;
  }
}

export function bearer(headers: HeaderReader) {
  return /^Bearer ([\w.-]+)$/i.exec(headers.get("authorization") ?? "")?.[1];
}
