"use client";

import { Badge, Box, Divider, Group, Text } from "@mantine/core";

import { NomiAvatar } from "./NomiAvatar";
import { NOMI_MEMBER } from "@/src/lib/nomi/nomi-member";
import { MUTED, TEXT } from "@/src/utils/constants";

interface NomiGroupMemberProps {
  showDivider?: boolean;
}

export function NomiGroupMember({ showDivider = true }: NomiGroupMemberProps) {
  return (
    <Box>
      <Group py={14} gap={14} wrap="nowrap">
        <NomiAvatar size={44} />

        <Box
          style={{
            flex: 1,
            minWidth: 0,
          }}
        >
          <Text fw={600} fz={14} c={TEXT}>
            {NOMI_MEMBER.name}
          </Text>

          <Text fz={12} c={MUTED}>
            {NOMI_MEMBER.description}
          </Text>
        </Box>

        <Badge size="sm" radius="sm" variant="light" color="green" tt="none">
          AI Assistant
        </Badge>
      </Group>

      {showDivider && <Divider color="#F0F1ED" />}
    </Box>
  );
}
