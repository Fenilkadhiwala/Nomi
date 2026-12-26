import {
  createContext,
  useContext,
  useLayoutEffect,
  useState,
  type ReactNode,
} from "react";
import { Appearance, Platform, StyleSheet, useColorScheme } from "react-native";
import * as SecureStore from "expo-secure-store";
import {
  palettes,
  resolveScheme,
  themePreference,
  type ThemeMode,
  type Palette,
} from "./theme";

const preferenceKey = "nomi.appearance";

function readPreference() {
  try {
    return themePreference(
      Platform.OS === "web"
        ? localStorage.getItem(preferenceKey)
        : SecureStore.getItem(preferenceKey),
    );
  } catch {
    return "system";
  }
}

function styles(c: Palette) {
  return StyleSheet.create({
    fill: { flex: 1 },
    row: { flexDirection: "row", alignItems: "center", gap: 10 },
    between: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 10,
    },
    wrap: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      flexWrap: "wrap",
    },
    page: { padding: 16, paddingTop: 12, paddingBottom: 36, gap: 14 },
    stack: { gap: 12 },
    card: {
      backgroundColor: c.surface,
      borderRadius: 22,
      borderColor: c.line,
      borderWidth: StyleSheet.hairlineWidth,
      padding: 16,
      gap: 12,
      shadowColor: "#000",
      shadowOpacity: 0.045,
      shadowRadius: 10,
      shadowOffset: { width: 0, height: 3 },
      elevation: 1,
    },
    floating: {
      backgroundColor: c.surface,
      shadowColor: "#000",
      shadowOpacity: 0.1,
      shadowRadius: 14,
      shadowOffset: { width: 0, height: 4 },
      elevation: 5,
    },
    rule: { height: StyleSheet.hairlineWidth, backgroundColor: c.line },
    field: {
      backgroundColor: c.muted,
      color: c.ink,
      borderWidth: 1,
      borderColor: "transparent",
      fontSize: 16,
      borderRadius: 17,
      paddingHorizontal: 16,
      minHeight: 50,
      paddingVertical: 11,
    },
  });
}

const themes = {
  light: { c: palettes.light, s: styles(palettes.light), scheme: "light" },
  dark: { c: palettes.dark, s: styles(palettes.dark), scheme: "dark" },
} as const;
type Theme = (typeof themes)[keyof typeof themes] & {
  mode: ThemeMode;
  selectMode: (mode: ThemeMode) => void;
  saveFailed: boolean;
};
const ThemeContext = createContext<Theme | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<ThemeMode>(readPreference);
  const [saveFailed, setSaveFailed] = useState(false);
  const device = useColorScheme();
  const scheme = resolveScheme(mode, device);

  useLayoutEffect(() => {
    if (Platform.OS !== "web") {
      // Reset the native override when returning to System so OS changes resume.
      Appearance.setColorScheme(mode === "system" ? "auto" : scheme);
    } else if (typeof document !== "undefined") {
      document.documentElement.style.colorScheme = scheme;
    }
  }, [mode, scheme]);

  function selectMode(value: ThemeMode) {
    setMode(value);
    try {
      if (Platform.OS === "web") localStorage.setItem(preferenceKey, value);
      else SecureStore.setItem(preferenceKey, value);
      setSaveFailed(false);
    } catch {
      setSaveFailed(true);
    }
  }

  return (
    <ThemeContext.Provider
      value={{ ...themes[scheme], mode, selectMode, saveFailed }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const theme = useContext(ThemeContext);
  if (!theme) throw new Error("ThemeProvider is missing");
  return theme;
}
