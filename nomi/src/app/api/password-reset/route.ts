import { after, NextRequest } from "next/server";
import { randomInt, createHmac } from "node:crypto";
import { z } from "zod";
import { pool } from "@/src/lib/db/pool";
import { hashPassword } from "@/src/lib/auth/auth";
import { checkAuthRateLimit } from "@/src/lib/auth/auth-rate-limit";
import {
  verifyRequestOrigin,
  forbiddenOriginResponse,
} from "@/src/lib/auth/auth-request";
import { sendResetCode } from "@/src/lib/email/mailer";

const request = z
  .object({ email: z.string().trim().toLowerCase().email().max(255) })
  .strict();
const input = z.union([
  request,
  request.extend({
    code: z.string().regex(/^\d{8}$/),
    password: z.string().min(8).max(128),
  }),
]);
const digest = (email: string, code: string) =>
  createHmac("sha256", process.env.JWT_SECRET!)
    .update(JSON.stringify(["reset", email, code]))
    .digest("hex");
export async function POST(req: NextRequest) {
  if (!verifyRequestOrigin(req)) return forbiddenOriginResponse();
  const body = input.safeParse(await req.json().catch(() => null));
  if (!body.success)
    return Response.json(
      { error: "Check your email and reset details." },
      { status: 400 },
    );
  const { email } = body.data;
  const verify = "code" in body.data;
  if (
    !(await checkAuthRateLimit(
      "reset:" + verify + ":" + email,
      verify ? 5 : 3,
      15,
    ))
  )
    return Response.json(
      { error: "Try again in 15 minutes." },
      { status: 429 },
    );
  if (!("code" in body.data)) {
    after(async () => {
      try {
        const code = String(randomInt(10000000, 100000000));
        const result = await pool.query(
          `INSERT INTO public.nomi_password_resets(user_id,digest,expires_at)
       SELECT id,$2,now()+interval '15 minutes' FROM public.users WHERE email=$1 AND password_hash IS NOT NULL
       ON CONFLICT(user_id) DO UPDATE SET digest=excluded.digest,expires_at=excluded.expires_at`,
          [email, digest(email, code)],
        );
        if (result.rowCount) await sendResetCode(email, code);
      } catch {
        console.error("Password reset delivery failed");
      }
    });
    return Response.json({ ok: true });
  }
  const key = digest(email, body.data.code);
  const invalid = () =>
    Response.json(
      { error: "Invalid or expired code. Use the latest email." },
      { status: 400 },
    );
  const valid = await pool.query(
    "SELECT 1 FROM public.nomi_password_resets WHERE digest=$1 AND expires_at>now()",
    [key],
  );
  if (!valid.rowCount) return invalid();
  const hash = await hashPassword(body.data.password);
  const changed = await pool.query(
    `WITH consumed AS (
 DELETE FROM public.nomi_password_resets WHERE digest=$1 AND expires_at>now() RETURNING user_id
 ), changed AS (
 UPDATE public.users SET password_hash=$2 WHERE id IN (SELECT user_id FROM consumed) AND email=$3 RETURNING id
 ), revoked AS (
 UPDATE public.user_sessions SET revoked_at=now() WHERE user_id IN (SELECT id FROM changed) AND revoked_at IS NULL
 ) SELECT id FROM changed`,
    [key, hash, email],
  );
  return changed.rowCount ? Response.json({ ok: true }) : invalid();
}
