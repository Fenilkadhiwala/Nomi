export type ThemeMode = "system" | "white" | "dark";

export function themePreference(value: unknown): ThemeMode {
  return value === "white" || value === "dark" ? value : "system";
}

export function resolveScheme(
  mode: ThemeMode,
  device: string | null | undefined,
) {
  return mode === "dark" || (mode === "system" && device === "dark")
    ? "dark"
    : "light";
}

const light = {
  paper: "#FCFBF6",
  surface: "#FFFFFF",
  muted: "#F2F2EB",
  line: "#E4E4E7",
  ink: "#111114",
  sub: "#64646C",
  blue: "#126345",
  tint: "#E1F4E7",
  red: "#AF232A",
  danger: "#FDE8E8",
  action: "#14704E",
  onAction: "#FFFFFF",
  incoming: "#ECECEE",
  outgoing: "#D6F2DE",
  onOutgoing: "#0E1C2A",
  selected: "#E6EFE5",
  scrim: "rgba(0,0,0,0.32)",
};
export type Palette = typeof light;
const dark: Palette = {
  paper: "#101712",
  surface: "#1C1C1E",
  muted: "#2C2C2E",
  line: "#38383C",
  ink: "#F9F9FA",
  sub: "#B4B4BC",
  blue: "#91E2B7",
  tint: "#183C30",
  red: "#FFADB1",
  danger: "#472023",
  action: "#14704E",
  onAction: "#FFFFFF",
  incoming: "#222224",
  outgoing: "#186547",
  onOutgoing: "#FFFFFF",
  selected: "#39393D",
  scrim: "rgba(0,0,0,0.64)",
};
export const palettes = { light, dark };
