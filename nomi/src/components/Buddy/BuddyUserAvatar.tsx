"use client";

import { Avatar, Box } from "@mantine/core";

import type { BuddyConfig } from "@/src/lib/buddy/buddy-schema";

import { GREEN } from "@/src/utils/constants";
import { BuddyAvatar } from "./BuddyAvatar";

interface BuddyUserAvatarProps {
  config?: BuddyConfig | null;
  name?: string;
  size?: number;
}

function initials(name?: string) {
  return (
    name
      ?.trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0])
      .join("")
      .toUpperCase() || "U"
  );
}

export function BuddyUserAvatar({
  config,
  name,
  size = 36,
}: BuddyUserAvatarProps) {
  // Fallback to initials if the user
  // doesn't have a Buddy configuration.
  if (!config) {
    return (
      <Avatar size={size} radius="xl" bg="#DDECE1" c={GREEN}>
        {initials(name)}
      </Avatar>
    );
  }

  // Display the user's personalized Buddy.
  return (
    <Box
      aria-label={`${name || "User"}'s Buddy`}
      role="img"
      w={size}
      h={size}
      style={{
        flexShrink: 0,
        overflow: "hidden",
        borderRadius: "50%",
        background: "#EAF2EA",
        display: "grid",
        placeItems: "center",
      }}
    >
      <BuddyAvatar config={config} size={size} />
    </Box>
  );
}
