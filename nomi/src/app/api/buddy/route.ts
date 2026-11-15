import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

import { pool } from "@/src/lib/db/pool";
import { getCurrentUser } from "@/src/lib/auth/auth";
import { ApiError, handleApiError } from "@/src/lib/api/api-error";

import {
  verifyRequestOrigin,
  forbiddenOriginResponse,
} from "@/src/lib/auth/auth-request";

import {
  buddyConfigSchema,
  DEFAULT_BUDDY_CONFIG,
  normalizeBuddyConfig,
} from "@/src/lib/buddy/buddy-schema";

export const runtime = "nodejs";

interface BuddyRow {
  id: number;
  user_id: number;
  name: string | null;
  creature_type: string;
  appearance_seed: string;
  customization: unknown;
  level: number;
  xp: number;
  setup_completed_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

const BUDDY_COLUMNS = `
  id,
  user_id,
  name,
  creature_type,
  appearance_seed,
  customization,
  level,
  xp,
  setup_completed_at,
  created_at,
  updated_at
`;

function serializeBuddy(row: BuddyRow) {
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    creatureType: row.creature_type,
    appearanceSeed: row.appearance_seed,
    config: normalizeBuddyConfig(row.customization),
    level: row.level,
    xp: row.xp,
    setupCompletedAt: row.setup_completed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function requireUser() {
  const user = await getCurrentUser();

  if (!user) {
    throw new ApiError(401, "UNAUTHORIZED", "Please sign in to continue.");
  }

  return user;
}

async function ensureBuddy(userId: number) {
  const result = await pool.query<BuddyRow>(
    `
      INSERT INTO public.nomi_buddies (
        user_id,
        creature_type,
        appearance_seed,
        customization
      )
      VALUES (
        $1,
        'blob',
        $2,
        $3::jsonb
      )
      ON CONFLICT (user_id)
      DO UPDATE SET
        user_id = EXCLUDED.user_id
      RETURNING ${BUDDY_COLUMNS}
    `,
    [
      userId,
      randomBytes(16).toString("hex"),
      JSON.stringify(DEFAULT_BUDDY_CONFIG),
    ],
  );

  const buddy = result.rows[0];

  if (!buddy) {
    throw new Error("Unable to initialize Buddy.");
  }

  return buddy;
}

// GET /api/buddy
export async function GET() {
  try {
    const user = await requireUser();
    const buddy = await ensureBuddy(Number(user.id));

    return NextResponse.json(
      { buddy: serializeBuddy(buddy) },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (error) {
    return handleApiError(error);
  }
}

// PATCH /api/buddy
export async function PATCH(request: NextRequest) {
  if (!verifyRequestOrigin(request)) {
    return forbiddenOriginResponse();
  }

  try {
    const user = await requireUser();

    let body: unknown;

    try {
      body = await request.json();
    } catch {
      throw new ApiError(400, "VALIDATION_ERROR", "Invalid JSON request body.");
    }

    const parsed = buddyConfigSchema.safeParse(body);

    if (!parsed.success) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid Buddy configuration.",
      );
    }

    const result = await pool.query<BuddyRow>(
      `
        INSERT INTO public.nomi_buddies (
          user_id,
          creature_type,
          appearance_seed,
          customization,
          setup_completed_at
        )
        VALUES (
          $1,
          'blob',
          $2,
          $3::jsonb,
          NOW()
        )
        ON CONFLICT (user_id)
        DO UPDATE SET
          customization = EXCLUDED.customization,
          setup_completed_at = COALESCE(
            public.nomi_buddies.setup_completed_at,
            NOW()
          ),
          updated_at = NOW()
        RETURNING ${BUDDY_COLUMNS}
      `,
      [
        Number(user.id),
        randomBytes(16).toString("hex"),
        JSON.stringify(parsed.data),
      ],
    );

    const buddy = result.rows[0];

    if (!buddy) {
      throw new Error("Unable to save Buddy.");
    }

    return NextResponse.json(
      {
        message: "Buddy saved successfully.",
        buddy: serializeBuddy(buddy),
      },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (error) {
    return handleApiError(error);
  }
}
