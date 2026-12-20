import { getSession } from "@/src/lib/auth/auth";
import { isMobile } from "@/src/lib/auth/client-session";
import { pool } from "@/src/lib/db/pool";
import { ensurePushDeviceSchema } from "@/src/lib/push/devices";

export async function POST(request: Request) {
  const session = isMobile(request.headers) && (await getSession());
  if (!session)
    return Response.json({ error: "Unauthorized" }, { status: 401 });

  await ensurePushDeviceSchema();

  const token = (await request.json().catch(() => null))?.token;
  if (token === null) {
    await pool.query(
      "DELETE FROM public.chat_push_devices WHERE session_id=$1",
      [session.sessionId],
    );
  } else {
    if (
      typeof token !== "string" ||
      !/^(Expo|Exponent)PushToken\[[\w-]{1,200}\]$/.test(token)
    )
      return Response.json({ error: "Invalid token" }, { status: 400 });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        "DELETE FROM public.chat_push_devices WHERE session_id=$1",
        [session.sessionId],
      );
      await client.query(
        `INSERT INTO public.chat_push_devices(session_id,token) VALUES ($1,$2)
 ON CONFLICT(token) DO UPDATE SET session_id=excluded.session_id`,
        [session.sessionId, token],
      );
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
  return Response.json({ ok: true, registered: token !== null });
}
