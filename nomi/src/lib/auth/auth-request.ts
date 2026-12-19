import "server-only";

import { NextRequest, NextResponse } from "next/server";

import { requestAllowed } from "./client-session";

export function verifyRequestOrigin(request: NextRequest): boolean {
  return requestAllowed(request.headers, process.env.APP_ORIGIN);
}

export function forbiddenOriginResponse() {
  return NextResponse.json(
    { message: "Invalid request origin" },
    { status: 403 },
  );
}
