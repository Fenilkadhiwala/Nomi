"use client";

import Image from "next/image";

interface NomiAvatarProps {
  size?: number;
  className?: string;
}

export function NomiAvatar({ size = 36, className }: NomiAvatarProps) {
  return (
    <Image
      src="/avatars/nomi-3d.png"
      alt="Nomi AI Assistant"
      width={size}
      height={size}
      className={className}
      priority={false}
      style={{
        width: size,
        height: size,
        borderRadius: "50%",
        objectFit: "cover",
        flexShrink: 0,
      }}
    />
  );
}
