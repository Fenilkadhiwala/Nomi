import { pool } from "../db/pool";

let schemaReady: Promise<void> | null = null;

/**
 * Vercel does not run SQL migration files during a deployment. Keep this
 * small, idempotent schema check next to the feature so a newly deployed
 * push-enabled app can register its first device without a manual DB step.
 */
export function ensurePushDeviceSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = (async () => {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS public.chat_push_devices AS
        SELECT id AS session_id, NULL::text AS token
        FROM public.user_sessions
        WITH NO DATA
      `);
      await pool.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS chat_push_token
        ON public.chat_push_devices(token)
      `);
      await pool.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS chat_push_session
        ON public.chat_push_devices(session_id)
      `);
    })().catch((error) => {
      schemaReady = null;
      throw error;
    });
  }

  return schemaReady;
}
