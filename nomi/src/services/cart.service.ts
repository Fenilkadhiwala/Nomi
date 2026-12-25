import { shopping } from "./order.service";
import type { Line } from "./expense.service";
import { pool } from "../lib/db/pool";

import type { AgentContext } from "../types/agentContext";

import { getActiveCartByGroup } from "../repositories/cart.repository";

// ============================================
// VERIFY GROUP ACCESS
// ============================================

async function verifyGroupAccess(context: AgentContext): Promise<void> {
  const { groupId, userId } = context;

  if (!Number.isSafeInteger(groupId) || groupId <= 0) {
    throw new Error("Invalid group ID");
  }

  if (!Number.isSafeInteger(userId) || userId <= 0) {
    throw new Error("Invalid user ID");
  }

  const result = await pool.query(
    `
      SELECT 1
      FROM public.household_group_members
      WHERE group_id = $1
        AND user_id = $2
      LIMIT 1
    `,
    [groupId, userId],
  );

  if (result.rowCount === 0) {
    throw new Error("You are not authorized to access this group cart");
  }
}

// ============================================
// ADD TO CART
// ============================================

export async function addToCart(
  context: AgentContext,
  productId: number,
  quantity: number,
) {
  await verifyGroupAccess(context);

  if (!Number.isSafeInteger(productId) || productId <= 0) {
    throw new Error("Invalid product ID");
  }

  if (!Number.isSafeInteger(quantity) || quantity <= 0 || quantity > 999) {
    throw new Error("Quantity must be between 1 and 999");
  }

  const product = (
    await pool.query("SELECT price_cents FROM public.products WHERE id=$1", [
      productId,
    ])
  ).rows[0];
  if (!product) throw Error("Product unavailable");
  const { basket } = await shopping(context, {
    kind: "add",
    product: productId,
    quantity,
    unit: product.price_cents,
  });
  const line = basket.lines.find(
    (l) => l.productId === productId && l.owner === context.userId,
  )!;
  return row(line, basket.cartId);
}
function row(l: Line, cart: number | null) {
  return {
    id: l.id,
    cart_id: cart,
    product_id: l.productId,
    quantity: l.quantity,
    added_by: l.owner,
  };
}

// ============================================
// DISPLAY CART
// ============================================

export async function displayCart(context: AgentContext) {
  await verifyGroupAccess(context);

  const cart = await getActiveCartByGroup(context.groupId);

  if (!cart) {
    return {
      success: true,
      cartId: null,
      groupId: context.groupId,
      items: [],
      itemCount: 0,
      subtotalCents: 0,
    };
  }

  const { basket } = await shopping(context);
  const items = basket.lines.map((l) => ({
    ...row(l, basket.cartId),
    name: l.name,
    price_cents: l.unit,
    image_url: l.imageUrl,
    pending: l.pending,
  }));

  const subtotalCents = items.reduce(
    (total, item) => total + Number(item.price_cents) * Number(item.quantity),
    0,
  );

  const itemCount = items.reduce(
    (total, item) => total + Number(item.quantity),
    0,
  );

  return {
    success: true,
    cartId: basket.cartId,
    groupId: context.groupId,
    items,
    itemCount,
    subtotalCents,
  };
}

// ============================================
// All agent mutations must pass the same deadline and owner checks as the app.
async function edit(
  ctx: AgentContext,
  id: number,
  change: (q: number) => number,
  remove = false,
) {
  const { basket, version } = await shopping(ctx);
  const l = basket.lines.find((x) => x.id === id && x.owner === ctx.userId);
  if (!l) throw Error("Cart item unavailable");
  const quantity = change(l.quantity);
  if (
    !remove &&
    (!Number.isInteger(quantity) || quantity < 1 || quantity > 999)
  )
    throw Error("Invalid quantity");
  await shopping(ctx, { kind: "edit", version, line: id, quantity });
  return {
    success: true,
    message: remove ? "Item removed from cart" : "Cart quantity updated",
    cartItem: row(
      { ...l, quantity: remove ? l.quantity : quantity },
      basket.cartId,
    ),
  };
}
export function updateCartQuantity(
  ctx: AgentContext,
  id: number,
  quantity: number,
) {
  return edit(ctx, id, () => quantity);
}
export function adjustCartQuantity(
  ctx: AgentContext,
  id: number,
  delta: number,
) {
  return edit(ctx, id, (q) => q + delta);
}
export function removeFromCart(ctx: AgentContext, id: number) {
  return edit(ctx, id, () => 0, true);
}
