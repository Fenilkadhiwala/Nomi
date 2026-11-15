"use client";

import { useId } from "react";

import { BUDDY_COLORS, DEFAULT_BUDDY, type BuddyConfig } from "./buddy-config";

interface BuddyAvatarProps {
  config?: BuddyConfig;
  size?: number;
  className?: string;
}

export function BuddyAvatar({
  config = DEFAULT_BUDDY,
  size = 120,
  className,
}: BuddyAvatarProps) {
  const id = useId().replace(/:/g, "");

  const color = BUDDY_COLORS[config.color] ?? BUDDY_COLORS.mint;

  const bodyGradient = `${id}-body`;
  const limbGradient = `${id}-limb`;
  const eyeGradient = `${id}-eye`;
  const shadowFilter = `${id}-shadow`;
  const bodyShadow = `${id}-body-shadow`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 200 200"
      className={className}
      role="img"
      aria-label="Nomi Buddy avatar"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <radialGradient id={bodyGradient} cx="34%" cy="23%" r="82%">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.88" />
          <stop offset="24%" stopColor={color} />
          <stop offset="72%" stopColor={color} />
          <stop offset="100%" stopColor="#557D65" stopOpacity="0.75" />
        </radialGradient>

        <linearGradient id={limbGradient} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={color} />
          <stop offset="100%" stopColor="#557D65" stopOpacity="0.75" />
        </linearGradient>

        <radialGradient id={eyeGradient} cx="30%" cy="20%" r="80%">
          <stop offset="0%" stopColor="#525252" />
          <stop offset="45%" stopColor="#242424" />
          <stop offset="100%" stopColor="#080808" />
        </radialGradient>

        <filter id={shadowFilter} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="5" />
        </filter>

        <filter id={bodyShadow} x="-30%" y="-30%" width="160%" height="170%">
          <feDropShadow
            dx="0"
            dy="5"
            stdDeviation="4"
            floodColor="#244A32"
            floodOpacity="0.18"
          />
        </filter>
      </defs>

      {/* Ground shadow */}
      <ellipse
        cx="100"
        cy="181"
        rx="57"
        ry="8"
        fill="#000"
        opacity="0.14"
        filter={`url(#${shadowFilter})`}
      />

      {/* Feet */}
      <ellipse
        cx="73"
        cy="158"
        rx="21"
        ry="18"
        fill={`url(#${limbGradient})`}
      />
      <ellipse
        cx="127"
        cy="158"
        rx="21"
        ry="18"
        fill={`url(#${limbGradient})`}
      />

      {/* Arms */}
      <ellipse
        cx="43"
        cy="116"
        rx="17"
        ry="26"
        fill={`url(#${limbGradient})`}
        transform="rotate(25 43 116)"
      />
      <ellipse
        cx="157"
        cy="116"
        rx="17"
        ry="26"
        fill={`url(#${limbGradient})`}
        transform="rotate(-25 157 116)"
      />

      {/* Small hair tufts */}
      <ellipse
        cx="86"
        cy="30"
        rx="9"
        ry="15"
        fill={color}
        transform="rotate(-25 86 30)"
      />
      <ellipse
        cx="111"
        cy="27"
        rx="9"
        ry="15"
        fill={color}
        transform="rotate(25 111 27)"
      />

      {/* Main body */}
      <path
        d="
          M 100 29
          C 57 29 31 62 31 106
          C 31 147 56 167 100 167
          C 144 167 169 147 169 106
          C 169 62 143 29 100 29
          Z
        "
        fill={`url(#${bodyGradient})`}
        filter={`url(#${bodyShadow})`}
      />

      {/* Glossy forehead */}
      <ellipse
        cx="74"
        cy="57"
        rx="35"
        ry="19"
        fill="#FFFFFF"
        opacity="0.16"
        transform="rotate(-25 74 57)"
      />

      {/* Eyes */}
      {config.eyes === "round" && (
        <>
          <ellipse
            cx="73"
            cy="101"
            rx="16"
            ry="20"
            fill={`url(#${eyeGradient})`}
          />
          <ellipse
            cx="127"
            cy="101"
            rx="16"
            ry="20"
            fill={`url(#${eyeGradient})`}
          />

          <circle cx="68" cy="93" r="6.5" fill="#FFFFFF" />
          <circle cx="122" cy="93" r="6.5" fill="#FFFFFF" />

          <circle cx="79" cy="109" r="2.5" fill="#FFFFFF" opacity="0.75" />
          <circle cx="133" cy="109" r="2.5" fill="#FFFFFF" opacity="0.75" />
        </>
      )}

      {config.eyes === "happy" && (
        <>
          <path
            d="M 59 102 Q 73 85 87 102"
            stroke="#252525"
            strokeWidth="6"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d="M 113 102 Q 127 85 141 102"
            stroke="#252525"
            strokeWidth="6"
            strokeLinecap="round"
            fill="none"
          />
        </>
      )}

      {config.eyes === "sleepy" && (
        <>
          <path
            d="M 59 101 Q 73 109 87 101"
            stroke="#252525"
            strokeWidth="5"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d="M 113 101 Q 127 109 141 101"
            stroke="#252525"
            strokeWidth="5"
            strokeLinecap="round"
            fill="none"
          />
        </>
      )}

      {/* Cheeks */}
      <ellipse cx="51" cy="122" rx="15" ry="8" fill="#F59BAA" opacity="0.55" />
      <ellipse cx="149" cy="122" rx="15" ry="8" fill="#F59BAA" opacity="0.55" />

      {/* Mouth */}
      {config.mouth === "smile" && (
        <path
          d="M 88 126 Q 100 141 112 126"
          stroke="#663B3B"
          strokeWidth="5"
          strokeLinecap="round"
          fill="none"
        />
      )}

      {config.mouth === "open" && (
        <>
          <ellipse cx="100" cy="131" rx="13" ry="15" fill="#623535" />
          <ellipse cx="100" cy="139" rx="8" ry="5" fill="#F48FA2" />
        </>
      )}

      {config.mouth === "neutral" && (
        <path
          d="M 91 131 L 109 131"
          stroke="#663B3B"
          strokeWidth="4"
          strokeLinecap="round"
        />
      )}

      {/* Accessories */}

      {config.accessory === "cap" && (
        <g>
          <path
            d="
              M 49 66
              C 54 27 87 15 119 24
              C 144 30 153 48 153 66
              Z
            "
            fill="#245C3D"
          />
          <path
            d="
              M 47 66
              Q 101 47 160 68
              Q 155 81 100 78
              Q 62 79 47 66
              Z
            "
            fill="#17452D"
          />
          <path
            d="M 88 41 Q 100 32 112 41"
            stroke="#D4F2D8"
            strokeWidth="5"
            strokeLinecap="round"
            fill="none"
          />
        </g>
      )}

      {config.accessory === "headphones" && (
        <g>
          <path
            d="M 42 97 C 37 14 163 14 158 97"
            stroke="#EDE6D8"
            strokeWidth="12"
            fill="none"
            strokeLinecap="round"
          />
          <rect x="29" y="84" width="24" height="47" rx="12" fill="#356B4C" />
          <rect x="147" y="84" width="24" height="47" rx="12" fill="#356B4C" />
          <rect x="33" y="90" width="14" height="35" rx="7" fill="#EDE6D8" />
          <rect x="153" y="90" width="14" height="35" rx="7" fill="#EDE6D8" />
        </g>
      )}

      {config.accessory === "bow" && (
        <g transform="translate(121 33)">
          <ellipse
            cx="-13"
            cy="0"
            rx="17"
            ry="12"
            fill="#F08EAC"
            transform="rotate(25 -13 0)"
          />
          <ellipse
            cx="13"
            cy="0"
            rx="17"
            ry="12"
            fill="#F08EAC"
            transform="rotate(-25 13 0)"
          />
          <circle cx="0" cy="0" r="8" fill="#E66F96" />
          <circle cx="-3" cy="-3" r="2" fill="#FFFFFF" opacity="0.6" />
        </g>
      )}

      {config.accessory === "glasses" && (
        <g stroke="#473A48" strokeWidth="5" fill="none">
          <circle cx="73" cy="101" r="24" />
          <circle cx="127" cy="101" r="24" />
          <path d="M 97 98 Q 100 94 103 98" />
          <path d="M 49 97 L 34 91" />
          <path d="M 151 97 L 166 91" />
        </g>
      )}
    </svg>
  );
}
