import { NextRequest } from "next/server";
import { getCurrentUser } from "@/src/lib/auth/auth";
import {
  forbiddenOriginResponse,
  verifyRequestOrigin,
} from "@/src/lib/auth/auth-request";
import { pool } from "@/src/lib/db/pool";
import { pusherServer } from "@/src/lib/pusher/server";

export async function POST(request: NextRequest) {
  if (!verifyRequestOrigin(request)) return forbiddenOriginResponse();
  const user = await getCurrentUser();
  if (!user) return Response.json({}, { status: 401 });
  const { groupId, session, sequence, typing } =
    (await request.json().catch(() => null)) ?? {};
  if (
    !Number.isSafeInteger(groupId) ||
    groupId < 1 ||
    typeof session !== "string" ||
    !/^[a-z0-9]{8,32}$/.test(session) ||
    !Number.isSafeInteger(sequence) ||
    sequence < 1 ||
    typeof typing !== "boolean"
  )
    return Response.json({}, { status: 400 });
  const membership = await pool.query(
    "SELECT 1 FROM public.household_group_members WHERE group_id=$1 AND user_id=$2 LIMIT 1",
    [groupId, user.id],
  );
  if (!membership.rowCount) return Response.json({}, { status: 403 });
  await pusherServer.trigger(
    "private-household-group_" + groupId,
    "member-typing",
    { userId: Number(user.id), session, sequence, typing },
  );
  return Response.json({ ok: true });
}
