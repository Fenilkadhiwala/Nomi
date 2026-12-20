import { NextRequest, NextResponse } from "next/server";
import {
  createReceiptToken,
  getCurrentUser,
  verifyReceiptToken,
} from "@/src/lib/auth/auth";
import { shopping } from "@/src/services/order.service";
import { receiptPdf } from "@/src/services/receipt-pdf";
import { pool } from "@/src/lib/db/pool";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function validId(value: string) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ orderId: string }> },
) {
  const user = await getCurrentUser();
  const orderId = validId((await params).orderId);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!orderId)
    return NextResponse.json({ error: "Invalid order" }, { status: 400 });
  const result = await pool.query<{ group_id: number }>(
    `SELECT o.group_id::int FROM public.nomi_orders o
     JOIN public.household_group_members gm ON gm.group_id=o.group_id
     WHERE o.id=$1 AND gm.user_id=$2 LIMIT 1`,
    [orderId, user.id],
  );
  const groupId = result.rows[0]?.group_id;
  if (!groupId)
    return NextResponse.json({ error: "Order not found" }, { status: 404 });
  const token = await createReceiptToken(user.id, groupId, orderId);
  return NextResponse.json({
    url: `/api/orders/${orderId}/receipt?token=${encodeURIComponent(token)}`,
  });
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ orderId: string }> },
) {
  const orderId = validId((await params).orderId);
  const token = request.nextUrl.searchParams.get("token");
  const payload = token ? await verifyReceiptToken(token) : null;
  if (
    !orderId ||
    !payload ||
    payload.order !== orderId ||
    Number(payload.sub) <= 0
  )
    return new NextResponse("Receipt link is invalid or expired.", {
      status: 401,
    });
  const state = await shopping({
    groupId: payload.group,
    userId: Number(payload.sub),
  });
  const order = state.orders.find((candidate) => candidate.id === orderId);
  if (!order) return new NextResponse("Order not found.", { status: 404 });
  const group = await pool.query<{ name: string }>(
    "SELECT name FROM public.household_groups WHERE id=$1",
    [payload.group],
  );
  const pdf = receiptPdf(order, group.rows[0]?.name ?? "Nomi group");
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="nomi-order-${order.id}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
