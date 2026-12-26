import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { getChatResponse } from "@/src/services/chat.service";
import { pool } from "@/src/lib/db/pool";
import { getCurrentUser } from "@/src/lib/auth/auth";

import {
  forbiddenOriginResponse,
  verifyRequestOrigin,
} from "@/src/lib/auth/auth-request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const chatRequestSchema = z
  .object({
    message: z
      .string()
      .trim()
      .min(1, "Message cannot be empty.")
      .max(10000, "Message is too long."),

    replyToId: z.string().regex(/^[1-9]\d{0,17}$/).optional(),
    threadId: z
      .string()
      .regex(/^group_([1-9]\d*)$/, "Invalid group conversation ID."),
  })
  .strict();

export async function POST(req: NextRequest) {
  if (!verifyRequestOrigin(req)) {
    return forbiddenOriginResponse();
  }

  try {
    // =========================================
    // 1. AUTHENTICATION
    // =========================================

    const user = await getCurrentUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // =========================================
    // 2. VALIDATE REQUEST
    // =========================================

    let body: unknown;

    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid request body." },
        { status: 400 },
      );
    }

    const parsed = chatRequestSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message ?? "Invalid request.",
        },
        { status: 400 },
      );
    }

    const { message, threadId, replyToId } = parsed.data;

    const groupId = Number(threadId.replace("group_", ""));

    if (!Number.isSafeInteger(groupId)) {
      return NextResponse.json({ error: "Invalid group ID." }, { status: 400 });
    }

    // =========================================
    // 3. VERIFY GROUP MEMBERSHIP
    // =========================================

    const membership = await pool.query(
      `
        SELECT 1
        FROM public.household_groups g
        INNER JOIN public.household_group_members gm
          ON gm.group_id = g.id
        WHERE g.id = $1
          AND gm.user_id = $2
        LIMIT 1
      `,
      [groupId, user.id],
    );

    if (membership.rowCount === 0) {
      return NextResponse.json({ error: "Group not found." }, { status: 404 });
    }

    // =========================================
    // 4. INITIALIZE HTTP STREAM
    // =========================================

    const encoder = new TextEncoder();

    let disconnected = false;

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        function send(event: unknown) {
          if (disconnected) return;

          try {
            controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
          } catch {
            disconnected = true;
          }
        }

        async function execute() {
          try {
            send({
              type: "accepted",
              threadId,
            });

            const result = await getChatResponse(
              message,
              String(user?.id),
              threadId,
              send,
              replyToId,
            );

            send({
              type: "done",
              result,
            });
          } catch (error) {
            const reference = crypto.randomUUID().slice(0, 8);
            console.error("AI response error [" + reference + "]:", error instanceof Error ? error.name : "unknown");

            send({
              type: "request_error",
              message:
                "Nomi hit a temporary service problem. Please try once more. Reference: " +
                reference,
            });
          } finally {
            if (!disconnected) {
              try {
                controller.close();
              } catch {
                disconnected = true;
              }
            }
          }
        }

        void execute();
      },

      cancel() {
        disconnected = true;
      },
    });

    return new Response(stream, {
      status: 200,

      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",

        "Cache-Control": "no-cache, no-store, no-transform",

        "X-Accel-Buffering": "no",
      },
    });
  } catch (error) {
    const reference = crypto.randomUUID().slice(0, 8);
    console.error("AI response error [" + reference + "]:", error instanceof Error ? error.name : "unknown");

    return NextResponse.json(
      {
        error:
          "Nomi hit a temporary service problem. Please try once more. Reference: " +
          reference,
      },
      { status: 500 },
    );
  }
}
