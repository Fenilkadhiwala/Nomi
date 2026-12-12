import { pool } from "@/src/lib/db/pool";

import type {
  UserMemory,
  UserMemoryCategory,
  SaveUserMemoryInput,
} from "@/src/lib/memory/user/types";

type UserMemoryRow = Omit<UserMemory, "confidence"> & {
  confidence: string | number;
};

function normalizeMemory(row: UserMemoryRow): UserMemory {
  return {
    ...row,
    confidence: Number(row.confidence),
  };
}

// ========================================
// CREATE OR UPDATE USER MEMORY
// ========================================

export async function upsertUserMemory(
  userId: number,
  input: SaveUserMemoryInput,
): Promise<UserMemory> {
  const result = await pool.query<UserMemoryRow>(
    `
      INSERT INTO public.user_memories (
        user_id,
        category,
        memory_key,
        memory_value,
        source,
        confidence,
        source_message_id,
        is_active
      )
      SELECT
        $1,
        $2,
        $3,
        $4::jsonb,
        'explicit',
        1.000,
        $5,
        TRUE
      FROM public.messages m
      WHERE m.id = $5
        AND m.sender_id = $1::integer::text
        AND m.role = 'user'

      ON CONFLICT (user_id, memory_key)
      DO UPDATE SET
        category = EXCLUDED.category,
        memory_value = EXCLUDED.memory_value,
        source = EXCLUDED.source,
        confidence = EXCLUDED.confidence,
        source_message_id = EXCLUDED.source_message_id,
        is_active = TRUE,
        expires_at = NULL,
        updated_at = NOW()

      WHERE user_memories.source_message_id IS NULL
         OR user_memories.source_message_id
            <= EXCLUDED.source_message_id

      RETURNING *
    `,
    [
      userId,
      input.category,
      input.memoryKey,
      JSON.stringify(input.memoryValue),
      input.sourceMessageId,
    ],
  );

  const row = result.rows[0];

  if (!row) {
    throw new Error(
      "Memory could not be saved. Invalid source or newer memory exists.",
    );
  }

  return normalizeMemory(row);
}

// ========================================
// GET ALL ACTIVE USER MEMORIES
// ========================================

export async function getUserMemories(userId: number): Promise<UserMemory[]> {
  const result = await pool.query<UserMemoryRow>(
    `
      SELECT *
      FROM public.user_memories
      WHERE user_id = $1
        AND is_active = TRUE
        AND (
          expires_at IS NULL
          OR expires_at > NOW()
        )
      ORDER BY updated_at DESC, id DESC
    `,
    [userId],
  );

  return result.rows.map(normalizeMemory);
}

// ========================================
// GET SPECIFIC USER MEMORY
// ========================================

export async function getUserMemoryByKey(
  userId: number,
  memoryKey: string,
): Promise<UserMemory | null> {
  const result = await pool.query<UserMemoryRow>(
    `
      SELECT *
      FROM public.user_memories
      WHERE user_id = $1
        AND memory_key = $2
        AND is_active = TRUE
        AND (
          expires_at IS NULL
          OR expires_at > NOW()
        )
      LIMIT 1
    `,
    [userId, memoryKey],
  );

  return result.rows[0] ? normalizeMemory(result.rows[0]) : null;
}

// ========================================
// GET MEMORIES BY CATEGORY
// ========================================

export async function getUserMemoriesByCategory(
  userId: number,
  category: UserMemoryCategory,
): Promise<UserMemory[]> {
  const result = await pool.query<UserMemoryRow>(
    `
      SELECT *
      FROM public.user_memories
      WHERE user_id = $1
        AND category = $2
        AND is_active = TRUE
        AND (
          expires_at IS NULL
          OR expires_at > NOW()
        )
      ORDER BY updated_at DESC
    `,
    [userId, category],
  );

  return result.rows.map(normalizeMemory);
}

// ========================================
// DELETE SPECIFIC USER MEMORY
// ========================================

export async function deleteUserMemory(
  userId: number,
  memoryKey: string,
): Promise<boolean> {
  const result = await pool.query(
    `
      DELETE FROM public.user_memories
      WHERE user_id = $1
        AND memory_key = $2
    `,
    [userId, memoryKey],
  );

  return (result.rowCount ?? 0) > 0;
}

// ========================================
// DELETE ALL USER MEMORIES
// ========================================

export async function deleteAllUserMemories(userId: number): Promise<number> {
  const result = await pool.query(
    `
      DELETE FROM public.user_memories
      WHERE user_id = $1
    `,
    [userId],
  );

  return result.rowCount ?? 0;
}
