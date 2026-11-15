"use client";

import { Box, Group, Text, UnstyledButton } from "@mantine/core";

import { ArrowLeftIcon, SparkleIcon } from "@phosphor-icons/react";

import { useRouter } from "next/navigation";

import { BORDER, GREEN, MUTED, TEXT } from "@/src/utils/constants";

interface BuddyPageHeaderProps {
  title?: string;
  subtitle?: string;
}

export function BuddyPageHeader({
  title = "Customize your Buddy",
  subtitle = "Make your Nomi Buddy yours",
}: BuddyPageHeaderProps) {
  const router = useRouter();

  return (
    <Box
      component="header"
      w="100%"
      h={84}
      bg="#FFFFFF"
      px={{ base: 14, sm: 24 }}
      style={{
        display: "flex",
        alignItems: "center",
        flexShrink: 0,
        borderBottom: `1px solid ${BORDER}`,
        boxSizing: "border-box",
      }}
    >
      <Group gap="md" wrap="nowrap" w="100%">
        <UnstyledButton
          onClick={() => router.push("/dashboard")}
          aria-label="Back to dashboard"
          style={{
            width: 40,
            height: 40,
            flexShrink: 0,
            borderRadius: 12,
            border: `1px solid ${BORDER}`,
            display: "grid",
            placeItems: "center",
          }}
        >
          <ArrowLeftIcon size={19} color={TEXT} />
        </UnstyledButton>

        <Box
          w={42}
          h={42}
          bg="#E4F2E8"
          style={{
            borderRadius: 14,
            display: "grid",
            placeItems: "center",
            flexShrink: 0,
          }}
        >
          <SparkleIcon size={23} color={GREEN} weight="duotone" />
        </Box>

        <Box style={{ minWidth: 0 }}>
          <Text fw={700} fz={{ base: 15, sm: 18 }} c={TEXT} truncate>
            {title}
          </Text>

          <Text fz={12} c={MUTED} truncate>
            {subtitle}
          </Text>
        </Box>
      </Group>
    </Box>
  );
}
