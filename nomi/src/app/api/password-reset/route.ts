import { after, NextRequest } from "next/server";
import { randomBytes, createHash } from "node:crypto";
import { z } from "zod";
import { pool } from "@/src/lib/db/pool";
import { hashPassword } from "@/src/lib/auth/auth";
import { checkAuthRateLimit } from "@/src/lib/auth/auth-rate-limit";
import {
  verifyRequestOrigin,
  forbiddenOriginResponse,
} from "@/src/lib/auth/auth-request";
import { sendResetLink } from "@/src/lib/email/mailer";

const input = z.union([
  z
    .object({ email: z.string().trim().toLowerCase().email().max(255) })
    .strict(),
  z
    .object({
      token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
      password: z.string().min(12).max(128),
    })
    .strict(),
]);
const digest = (token: string) =>
  createHash("sha256").update(token).digest("hex");
const failed = () =>
  Response.json(
    {
      error:
        "Password recovery is temporarily unavailable. Please try again later.",
    },
    { status: 503 },
  );
function logFailure(stage: string, err: unknown) {
  const e = err as { code?: string; responseCode?: number };
  console.error("Password recovery failed", stage, e?.code, e?.responseCode);
}
export async function POST(req: NextRequest) {
  if (!verifyRequestOrigin(req)) return forbiddenOriginResponse();
  const body = input.safeParse(await req.json().catch(() => null));
  if (!body.success)
    return Response.json(
      {
        error:
          "Check your email or request a new link. Passwords must be 12–128 characters.",
      },
      { status: 400 },
    );
  try {
    const ip = req.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim();
    if (ip && !(await checkAuthRateLimit("reset-ip:" + ip, 30, 15)))
      return Response.json(
        { error: "Try again in 15 minutes." },
        { status: 429 },
      );
    if ("email" in body.data) {
      const { email } = body.data;
      if (!(await checkAuthRateLimit("reset-email:" + email, 3, 15)))
        return Response.json(
          { error: "Try again in 15 minutes." },
          { status: 429 },
        );
      if (
        !process.env.SMTP_HOST ||
        !process.env.SMTP_USER ||
        !process.env.SMTP_PASSWORD ||
        !process.env.SMTP_FROM
      )
        return failed();
      const token = randomBytes(32).toString("base64url");
      const key = digest(token);
      const result = await pool.query(
        `INSERT INTO public.nomi_password_resets(user_id,digest,expires_at,reset_email)
 SELECT id,$2,now()+interval '15 minutes',email FROM public.users WHERE email=$1 AND password_hash IS NOT NULL
 ON CONFLICT(user_id) DO UPDATE SET digest=excluded.digest,expires_at=excluded.expires_at,reset_email=excluded.reset_email`,
        [email, key],
      );
      // Same HTTP result for registered and unknown addresses. Never log the address or link.
      after(async () => {
        if (!result.rowCount) return;
        try {
          await sendResetLink(email, token);
        } catch (err) {
          logFailure("SMTP", err);
          await pool
            .query("DELETE FROM public.nomi_password_resets WHERE digest=$1", [
              key,
            ])
            .catch((e) => logFailure("cleanup", e));
        }
      });
      return Response.json({ ok: true });
    }
    const key = digest(body.data.token);
    const invalid = () =>
      Response.json(
        {
          error:
            "This link expired or was already used. Request a new link from sign-in.",
        },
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
 DELETE FROM public.nomi_password_resets WHERE digest=$1 AND expires_at>now() RETURNING user_id,reset_email
 ), changed AS (
 UPDATE public.users u SET password_hash=$2 FROM consumed c WHERE u.id=c.user_id AND u.email=c.reset_email RETURNING u.id
 ), revoked AS (
 UPDATE public.user_sessions SET revoked_at=now() WHERE user_id IN (SELECT id FROM changed) AND revoked_at IS NULL
 ) SELECT id FROM changed`,
      [key, hash],
    );
    return changed.rowCount ? Response.json({ ok: true }) : invalid();
  } catch (err) {
    logFailure("database", err);
    return failed();
  }
}
