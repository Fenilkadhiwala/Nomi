import "server-only";

import { pool } from "@/src/lib/db/pool";

export async function hasCompletedBuddySetup(userId: number): Promise<boolean> {
  const result = await pool.query(
    `
      SELECT 1
      FROM public.nomi_buddies
      WHERE user_id = $1
        AND setup_completed_at IS NOT NULL
      LIMIT 1
    `,
    [userId],
  );

  return (result.rowCount ?? 0) > 0;
}
