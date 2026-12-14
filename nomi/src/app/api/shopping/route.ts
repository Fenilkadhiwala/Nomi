import { NextRequest } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "@/src/lib/auth/auth";
import {
  verifyRequestOrigin,
  forbiddenOriginResponse,
} from "@/src/lib/auth/auth-request";
import {
  actionSchema,
  shopping,
  ShoppingError,
} from "@/src/services/order.service";
import { createAgentContext } from "@/src/types/agentContext";
import { lookupCatalogTerm } from "@/src/repositories/product.repository";
import { termKey } from "@/src/services/shopping-intent";
import { searchProducts } from "@/src/services/product.service";
import { pool } from "@/src/lib/db/pool";

const body = z.object({
  group: z.int().positive(),
  action: z.union([
    actionSchema,
    z.object({
      kind: z.literal("search"),
      query: z.string().trim().min(1).max(160),
    }),
  ]),
});
export async function POST(req: NextRequest) {
  if (!verifyRequestOrigin(req)) return forbiddenOriginResponse();
  const user = await getCurrentUser();
  if (!user)
    return Response.json({ error: "Please sign in again." }, { status: 401 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success)
    return Response.json(
      { error: "Check your selection and quantities." },
      { status: 400 },
    );
  const { group, action } = parsed.data;
  try {
    const ctx = createAgentContext(group, Number(user.id));
    if (action.kind === "search") {
      const access = await pool.query(
        "SELECT 1 FROM public.household_group_members WHERE group_id=$1 AND user_id=$2",
        [group, ctx.userId],
      );
      if (!access.rowCount) throw new ShoppingError("Group access denied.");
      const exact = await lookupCatalogTerm(termKey(action.query));
      const matches = exact.length ? exact : await searchProducts(action.query);
      return Response.json(
        matches.map(
          ({ id, brand, name, pack_size, price_cents, image_url }) => ({
            id,
            brand,
            name,
            pack_size,
            price_cents,
            image_url,
          }),
        ),
      );
    }
    return Response.json(await shopping(ctx, action));
  } catch (e) {
    if (e instanceof ShoppingError)
      return Response.json({ error: e.message }, { status: 409 });
    console.error("Shopping failed", e instanceof Error ? e.name : "unknown");
    return Response.json(
      { error: "Could not verify your cart. Refresh before trying again." },
      { status: 500 },
    );
  }
}
