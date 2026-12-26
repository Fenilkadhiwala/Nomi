import { readFile } from "node:fs/promises";
import pg from "pg";
import nodemailer from "nodemailer";

const env = process.env;
if (env.VERCEL_ENV === "production") {
  for (const name of ["DATABASE_URL", "SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD", "SMTP_FROM", "GROQ_API_KEY"]) {
    if (!env[name] || env[name] === "[SENSITIVE]") throw Error("Missing " + name);
  }
  const db = new pg.Client({connectionString:env.DATABASE_URL, connectionTimeoutMillis:10000});
  try {
    await db.connect();
    const existing = await db.query("SELECT to_regclass('public.nomi_password_resets') IS NOT NULL AS present");
    console.log("Recovery table present before migration:", existing.rows[0].present);
    await db.query(await readFile(new URL("./migrations/password-reset.sql",import.meta.url),"utf8"));
    await db.query("SELECT user_id, digest, expires_at, reset_email FROM public.nomi_password_resets LIMIT 0");
    console.log("Reset migration verified");
  } catch (err) {
    throw Error("Recovery migration failed: " + err.code);
  } finally {await db.end()}
  const mail = nodemailer.createTransport({
    host:env.SMTP_HOST, port:Number(env.SMTP_PORT || 587),
    secure:env.SMTP_SECURE==="true", requireTLS:true,
    connectionTimeout:10000, greetingTimeout:10000, socketTimeout:15000,
    auth:{user:env.SMTP_USER,pass:env.SMTP_PASSWORD}
  });
  try {
    await mail.verify();
    console.log("SMTP TLS and authentication verified");
  } catch (err) {
    console.warn("SMTP verification failed",err.code,err.responseCode,err.command);
  } finally {mail.close()}
}
