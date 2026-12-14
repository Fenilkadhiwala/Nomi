import { getCurrentUser } from "@/src/lib/auth/auth";
import {
  expenseOverview,
  groupExpenses,
} from "@/src/services/expense-overview";
import type { NextRequest } from "next/server";

export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user)
    return Response.json({ error: "Please sign in again." }, { status: 401 });
  const group = request.nextUrl.searchParams.get("group");
  if (
    group !== null &&
    (!/^[1-9]\d{0,9}$/.test(group) || Number(group) > 2147483647)
  )
    return Response.json({ error: "Invalid group." }, { status: 400 });
  const data =
    group === null
      ? await expenseOverview(Number(user.id))
      : await groupExpenses(Number(user.id), Number(group));
  if (!data)
    return Response.json(
      { error: "This group is no longer available." },
      { status: 404 },
    );
  return Response.json(data, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
