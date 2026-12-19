import { isMobile } from "@/src/lib/auth/client-session";
import { getCurrentUser } from "@/src/lib/auth/auth";
import { NextResponse } from "next/server";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const user = await getCurrentUser();

  if (!user) {
    return NextResponse.json(
      { message: "Unauthorized" },
      {
        status: 401,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }

  return NextResponse.json(
    {
      user,
      ...(isMobile(request.headers) && {
        realtime: {
          key: process.env.NEXT_PUBLIC_PUSHER_KEY,
          cluster: process.env.NEXT_PUBLIC_PUSHER_CLUSTER,
        },
      }),
    },
    {
      headers: { "Cache-Control": "no-store" },
    },
  );
}
