import { pool } from "@/src/lib/db/pool";

import type { UserContext } from "../types";

interface UserRow {
  id: number;
  name: string;
}

export async function getUserContext(userId: number): Promise<UserContext> {
  const result = await pool.query<UserRow>(
    `
      SELECT
        id,
        name
      FROM public.users
      WHERE id = $1
      LIMIT 1
    `,
    [userId],
  );

  const user = result.rows[0];

  if (!user) {
    throw new Error("Unable to retrieve user context.");
  }

  const name = user.name.trim();

  const firstName = name.split(/\s+/)[0] || name;

  return {
    id: user.id,
    name,
    firstName,
  };
}
