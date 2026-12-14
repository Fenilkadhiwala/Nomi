import { NextRequest } from "next/server";
import {
  verifyRequestOrigin,
  forbiddenOriginResponse,
} from "@/src/lib/auth/auth-request";
import { getCurrentUser } from "@/src/lib/auth/auth";
import { hostedPayment } from "@/src/agents/payment/stripe";
import { ShoppingError } from "@/src/services/order.service";
import { createAgentContext } from "@/src/types/agentContext";
import { z } from "zod";
export async function POST(req: NextRequest) {
  if (!verifyRequestOrigin(req)) return forbiddenOriginResponse();
  const user = await getCurrentUser();
  if (!user) return new Response(null, { status: 401 });
  const input = z
    .object({ group: z.int().positive(), order: z.int().positive() })
    .safeParse(await req.json().catch(() => null));
  if (!input.success) return new Response(null, { status: 400 });
  try {
    const url = await hostedPayment(
      createAgentContext(input.data.group, Number(user.id)),
      input.data.order,
    );
    return Response.json({ url }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return Response.json(
      {
        error:
          e instanceof ShoppingError
            ? e.message
            : "Unable to open Stripe. Retry from this order.",
      },
      { status: 409 },
    );
  }
}
