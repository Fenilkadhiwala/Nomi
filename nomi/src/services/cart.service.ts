import { pool } from "../lib/db/pool";

import type { AgentContext } from "../types/agentContext";

import {
  addToCart as addToCartRepository,
  adjustCartItemQuantity,
  displayCartRepository,
  getActiveCartByGroup,
  getOrCreateActiveCartByGroup,
  removeCartItem,
  updateCartItemQuantity,
} from "../repositories/cart.repository";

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

  const cart = await getOrCreateActiveCartByGroup(context.groupId);

  const cartItem = await addToCartRepository(
    cart.id,
    productId,
    quantity,
    context.userId,
  );

  return cartItem;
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

  const items = await displayCartRepository(cart.id);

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
    cartId: cart.id,
    groupId: context.groupId,
    items,
    itemCount,
    subtotalCents,
  };
}

// ============================================
// UPDATE EXACT QUANTITY
// ============================================

export async function updateCartQuantity(
  context: AgentContext,
  cartItemId: number,
  quantity: number,
) {
  await verifyGroupAccess(context);

  if (!Number.isSafeInteger(quantity) || quantity <= 0 || quantity > 999) {
    throw new Error("Quantity must be between 1 and 999");
  }

  const cart = await getActiveCartByGroup(context.groupId);

  if (!cart) {
    throw new Error("The group cart is empty");
  }

  const updatedItem = await updateCartItemQuantity(
    cart.id,
    cartItemId,
    quantity,
    context.userId,
  );

  if (!updatedItem) {
    throw new Error("Cart item not found in this group");
  }

  return {
    success: true,
    message: "Cart quantity updated successfully",
    cartItem: updatedItem,
  };
}

// ============================================
// ADJUST QUANTITY
// ============================================

export async function adjustCartQuantity(
  context: AgentContext,
  cartItemId: number,
  quantityChange: number,
) {
  await verifyGroupAccess(context);

  if (!Number.isSafeInteger(quantityChange) || quantityChange === 0) {
    throw new Error("Quantity change must be a non-zero integer");
  }

  const cart = await getActiveCartByGroup(context.groupId);

  if (!cart) {
    throw new Error("The group cart is empty");
  }

  const updatedItem = await adjustCartItemQuantity(
    cart.id,
    cartItemId,
    quantityChange,
    context.userId,
  );

  if (!updatedItem) {
    throw new Error(
      "Cart item not found or resulting quantity would be zero or negative",
    );
  }

  return {
    success: true,
    message: "Cart quantity adjusted successfully",
    cartItem: updatedItem,
  };
}

// ============================================
// REMOVE FROM CART
// ============================================

export async function removeFromCart(
  context: AgentContext,
  cartItemId: number,
) {
  await verifyGroupAccess(context);

  const cart = await getActiveCartByGroup(context.groupId);

  if (!cart) {
    throw new Error("The group cart is empty");
  }

  const deletedItem = await removeCartItem(cart.id, cartItemId, context.userId);

  if (!deletedItem) {
    throw new Error("Cart item not found in this group");
  }

  return {
    success: true,
    message: "Item removed from cart successfully",
    deletedItem,
  };
}
