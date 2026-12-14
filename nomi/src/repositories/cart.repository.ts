import { pool } from "../lib/db/pool";

export type CartRow = {
  id: number;
  group_id: number;
  status: "active" | "completed" | "cancelled";
  created_at: Date;
  updated_at: Date;
};

export type CartItemRow = {
  id: number;
  cart_id: number;
  product_id: number;
  quantity: number;
  added_by: number;
  created_at: Date;
  updated_at: Date;
};

// ============================================
// GET ACTIVE CART
// ============================================

export async function getActiveCartByGroup(
  groupId: number,
): Promise<CartRow | null> {
  const { rows } = await pool.query<CartRow>(
    `
      SELECT
        id,
        group_id,
        status,
        created_at,
        updated_at
      FROM public.carts
      WHERE group_id = $1
        AND status = 'active'
      LIMIT 1
    `,
    [groupId],
  );

  return rows[0] ?? null;
}

// ============================================
// GET OR CREATE ACTIVE CART
// ============================================

export async function getOrCreateActiveCartByGroup(
  groupId: number,
): Promise<CartRow> {
  const { rows } = await pool.query<CartRow>(
    `
      INSERT INTO public.carts (
        group_id,
        status
      )
      VALUES ($1, 'active')

      ON CONFLICT (group_id)
      WHERE status = 'active'

      DO UPDATE SET
        updated_at = NOW()

      RETURNING *
    `,
    [groupId],
  );

  if (!rows[0]) {
    throw new Error("Unable to create active cart");
  }

  return rows[0];
}

// ============================================
// ADD PRODUCT
// ============================================

export async function addToCart(
  cartId: number,
  productId: number,
  quantity: number,
  addedBy: number,
): Promise<CartItemRow> {
  const { rows } = await pool.query<CartItemRow>(
    `
      INSERT INTO public.cart_items (
        cart_id,
        product_id,
        quantity,
        added_by
      )
      SELECT $1,$2,$3,$4 FROM public.carts WHERE id=$1 AND status='active' FOR UPDATE

      ON CONFLICT (cart_id, product_id, added_by)

      DO UPDATE SET
        quantity = cart_items.quantity + EXCLUDED.quantity,
        updated_at = NOW()
      WHERE cart_items.quantity + EXCLUDED.quantity <= 999

      RETURNING *
    `,
    [cartId, productId, quantity, addedBy],
  );

  if (!rows[0]) {
    throw new Error("Unable to add product to cart");
  }

  return rows[0];
}

// ============================================
// DISPLAY CART
// ============================================

export async function displayCartRepository(cartId: number) {
  const { rows } = await pool.query(
    `
      SELECT
        ci.id,
        ci.cart_id,
        ci.product_id,
        p.name,
        p.brand,
        p.category,
        p.pack_size,
        p.price_cents,
        p.image_url,
        ci.quantity,
        ci.added_by,
        ci.created_at,
        ci.updated_at
      FROM public.cart_items ci
      JOIN public.products p
        ON p.id = ci.product_id
      WHERE ci.cart_id = $1
      ORDER BY ci.created_at ASC, ci.id ASC
    `,
    [cartId],
  );

  return rows;
}

// ============================================
// UPDATE EXACT QUANTITY
// ============================================

export async function updateCartItemQuantity(
  cartId: number,
  cartItemId: number,
  quantity: number,
  userId: number,
) {
  const { rows } = await pool.query<CartItemRow>(
    `
      UPDATE public.cart_items
      SET quantity = $3,
          updated_at = NOW()
      WHERE cart_id = $1
        AND id = $2
        AND added_by=$4
        AND cart_id IN (SELECT id FROM public.carts WHERE id=$1 AND status='active' FOR UPDATE)
      RETURNING *
    `,
    [cartId, cartItemId, quantity, userId],
  );

  return rows[0] ?? null;
}

// ============================================
// ADJUST QUANTITY
// ============================================

export async function adjustCartItemQuantity(
  cartId: number,
  cartItemId: number,
  quantityChange: number,
  userId: number,
) {
  const { rows } = await pool.query<CartItemRow>(
    `
      UPDATE public.cart_items
      SET quantity = quantity + $3,
          updated_at = NOW()
      WHERE cart_id = $1
        AND id = $2
        AND added_by=$4
        AND cart_id IN (SELECT id FROM public.carts WHERE id=$1 AND status='active' FOR UPDATE)
        AND quantity + $3 BETWEEN 1 AND 999
      RETURNING *
    `,
    [cartId, cartItemId, quantityChange, userId],
  );

  return rows[0] ?? null;
}

// ============================================
// REMOVE CART ITEM
// ============================================

export async function removeCartItem(
  cartId: number,
  cartItemId: number,
  userId: number,
) {
  const { rows } = await pool.query<CartItemRow>(
    `
      WITH removed AS (
      DELETE FROM public.cart_items
      WHERE cart_id = $1
        AND id = $2
        AND (added_by=$3 OR EXISTS (
          SELECT 1 FROM public.nomi_shared_lines
          WHERE cart_id=$1 AND item_id=$2 AND member_ids IS NULL
        ))
        AND cart_id IN (SELECT id FROM public.carts WHERE id=$1 AND status='active' FOR UPDATE)
      RETURNING *
      ), cleared AS (
        DELETE FROM public.nomi_shared_lines s USING removed r
        WHERE s.cart_id=r.cart_id AND s.item_id=r.id
      )
      SELECT * FROM removed
    `,
    [cartId, cartItemId, userId],
  );

  return rows[0] ?? null;
}
