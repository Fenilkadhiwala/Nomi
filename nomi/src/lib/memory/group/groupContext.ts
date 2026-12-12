import { pool } from "@/src/lib/db/pool";

import type { GroupContext, GroupMemberContext } from "../types";

interface GroupRow {
  id: number;
  name: string;
  household_id: number | null;
  household_name: string | null;
  is_default: boolean;
}

interface MemberRow {
  id: number;
  name: string;
  role: string;
}

export async function getGroupContext(
  groupId: number,
  userId: number,
): Promise<GroupContext> {
  const groupResult = await pool.query<GroupRow>(
    `
      SELECT
        g.id,
        g.name,
        g.household_id,
        g.is_default,
        h.name AS household_name
      FROM public.household_groups g

      LEFT JOIN public.households h
        ON h.id = g.household_id

      WHERE g.id = $1

      AND EXISTS (
        SELECT 1
        FROM public.household_group_members gm
        WHERE gm.group_id = g.id
        AND gm.user_id = $2
      )

      LIMIT 1
    `,
    [groupId, userId],
  );

  const group = groupResult.rows[0];

  if (!group) {
    throw new Error("Group not found or access denied.");
  }

  const membersResult = await pool.query<MemberRow>(
    `
      SELECT
        u.id,
        u.name,
        gm.role

      FROM public.household_group_members gm

      INNER JOIN public.users u
        ON u.id = gm.user_id

      WHERE gm.group_id = $1

      AND EXISTS (
        SELECT 1
        FROM public.household_group_members requester
        WHERE requester.group_id = $1
        AND requester.user_id = $2
      )

      ORDER BY gm.joined_at ASC, u.id ASC
    `,
    [groupId, userId],
  );

  const members: GroupMemberContext[] = membersResult.rows.map((member) => ({
    id: member.id,
    name: member.name,
    role: member.role,
  }));

  if (!members.some((member) => member.id === userId)) {
    throw new Error("Group membership is no longer active.");
  }

  return {
    id: group.id,

    name: group.name,

    householdId: group.household_id,

    householdName: group.household_name,

    type: group.household_id === null ? "private" : "household",

    isDefault: group.is_default,

    members,
  };
}
