import { Image } from "react-native";
import Svg, { G, Circle, Path, Ellipse, Rect } from "react-native-svg";
import {
  BUDDY_COLORS,
  DEFAULT_BUDDY,
  type BuddyConfig,
} from "./shared/buddy-config";
// Keep the character artwork legible on its own pastel fills in either theme.
const c = {
  ink: "#22232A",
  blue: "#255CC0",
  orange: "#FA714D",
};

export function NomiFace({ size = 56 }: { size?: number }) {
  return (
    <Image
      accessibilityLabel="Nomi"
      source={require("../assets/icon.png")}
      style={{ width: size, height: size, borderRadius: size * 0.3 }}
    />
  );
}
// Grocery still life drawn for the sign-in and welcome screens.
export function Groceries({ height = 150 }: { height?: number }) {
  return (
    <Svg height={height} width="100%" viewBox="0 0 340 164">
      <Ellipse cx="170" cy="149" rx="138" ry="7" fill="#E4DBD1" />
      <G
        stroke={c.ink}
        strokeWidth="2.7"
        strokeLinejoin="round"
        strokeLinecap="round"
      >
        <G rotation={-21} origin="117,102">
          <Rect x="86" y="4" width="46" height="132" rx="23" fill={"#F9C657"} />
          <Path
            d="M107 16l-14 9m26 7L93 48m27 6L94 70m26 5L99 88"
            stroke="#AE6234"
            strokeWidth="6"
          />
        </G>
        <G rotation={14} origin="196,90">
          <Path d="M176 113V51l12-19h48l-12 19v62Z" fill="#FFFBF5" />
          <Path d="M224 113V51l12-19 12 19v62Z" fill="#9895EE" />
          <Path d="M188 32v-9h48v9ZM176 51h72M236 32v18" fill="#ACA9FB" />
          <Circle cx="200" cy="78" r="14" fill={c.blue} stroke="none" />
        </G>
        <Path
          d="M147 93C119 87 115 47 136 50C126 22 150 16 156 37C162 2 187 14 178 41C200 31 193 57 163 90"
          fill="#85B5A0"
        />
        <Path d="M156 88l1-51m0 29l-15-8m15 0l15-14" fill="none" />
        <Path
          d="M82 72L98 79L114 72L130 79L147 72L163 79L179 72L195 79L211 72L227 79L243 72L233 148H92Z"
          fill={c.blue}
        />
        <Path
          d="M134 98C134 136 193 136 193 98"
          stroke="#FFF5E1"
          strokeWidth="6"
          fill="none"
        />
        <Circle cx="250" cy="125" r="24" fill={c.orange} />
        <Path d="M250 102q4-20 27-18q-6 20-27 18Z" fill="#85B5A0" />
        <Circle cx="73" cy="129" r="20" fill="#FA8970" />
        <Path d="M57 108l12 4 6-14 1 14 12 2-14 4Z" fill="#85B5A0" />
        <Path d="M46 147h243" fill="none" />
      </G>
    </Svg>
  );
}
export function BuddyFace({
  config = DEFAULT_BUDDY,
  size = 42,
}: {
  config?: BuddyConfig | null;
  size?: number;
}) {
  const { color, eyes, mouth, accessory } = config ?? DEFAULT_BUDDY;
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100">
      <Path
        d="M9 62Q8 15 50 15T91 62Q91 92 50 92T9 62"
        fill={BUDDY_COLORS[color]}
        stroke={c.ink}
        strokeWidth={2.4}
      />
      <Ellipse cx={24} cy={65} rx={8} ry={5} fill="#FF9985" />
      <Ellipse cx={76} cy={65} rx={8} ry={5} fill="#FF9985" />
      <G stroke={c.ink} strokeWidth={3.6} fill="none" strokeLinecap="round">
        {[33, 67].map((x) =>
          eyes === "round" ? (
            <Ellipse key={x} cx={x} cy={53} rx={3.5} ry={5} fill={c.ink} />
          ) : (
            <Path
              key={x}
              d={
                "M" +
                (x - 6) +
                " 54q6 " +
                (eyes === "happy" ? -10 : 8) +
                " 12 0"
              }
            />
          ),
        )}
        {mouth === "open" ? (
          <Ellipse cx={50} cy={66} rx={5} ry={6} fill={c.ink} />
        ) : (
          <Path d={mouth === "smile" ? "M43 64q7 10 14 0" : "M45 67h10"} />
        )}
        {accessory === "glasses" && (
          <>
            <Circle cx={32} cy={52} r={13} />
            <Circle cx={68} cy={52} r={13} />
            <Path d="M45 52h10" />
          </>
        )}
        {accessory === "cap" && (
          <Path fill={c.blue} d="M20 28Q52-17 81 28L95 33H20Z" />
        )}
        {accessory === "bow" && (
          <Path fill={c.orange} d="M65 19Q39-5 49 32L65 24Q94 41 80 8Z" />
        )}
        {accessory === "headphones" && (
          <>
            <Path d="M7 59Q5 8 50 8T93 59" />
            <Rect x={2} y={46} width={13} height={26} rx={6} fill={c.blue} />
            <Rect x={85} y={46} width={13} height={26} rx={6} fill={c.blue} />
          </>
        )}
      </G>
    </Svg>
  );
}
