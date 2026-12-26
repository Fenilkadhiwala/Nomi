import { useTheme } from "./ThemeProvider";
import { useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  Monitor,
  Sun,
  Moon,
  X,
  Minus,
  Plus,
  Eye,
  EyeOff,
  ChevronRight,
  type LucideIcon,
} from "lucide-react-native";
export function T({
  children,
  size = 16,
  color,
  bold,
  display,
  style,
  lines,
  adjustsFontSizeToFit,
}: {
  children: ReactNode;
  size?: number;
  color?: string;
  bold?: boolean;
  display?: boolean;
  style?: TextStyle;
  lines?: number;
  adjustsFontSizeToFit?: boolean;
}) {
  const { c } = useTheme();

  return (
    <Text
      numberOfLines={lines}
      adjustsFontSizeToFit={adjustsFontSizeToFit}
      style={[
        {
          color: color ?? c.ink,
          fontSize: size,
          lineHeight: Math.ceil(size * (display ? 1.14 : 1.37)),
          fontWeight: display ? "700" : bold ? "600" : "400",
          letterSpacing: display ? -0.7 : size > 14 ? -0.2 : 0,
        },
        style,
      ]}
    >
      {children}
    </Text>
  );
}
export function Title({ children }: { children: ReactNode }) {
  return (
    <T display size={29}>
      {children}
    </T>
  );
}
export function Hint({ children }: { children: ReactNode }) {
  const { c } = useTheme();

  return (
    <T size={13} color={c.sub}>
      {children}
    </T>
  );
}
export function Tag({ children }: { children: ReactNode }) {
  const { c } = useTheme();

  return (
    <T size={14} bold color={c.sub}>
      {children}
    </T>
  );
}
export function ErrorText({ message }: { message?: string }) {
  const { c } = useTheme();

  return message ? (
    <View
      accessibilityRole="alert"
      style={{ backgroundColor: c.danger, borderRadius: 12, padding: 12 }}
    >
      <T size={14} color={c.red}>
        {message}
      </T>
    </View>
  ) : null;
}
export const errorText = (e: unknown) =>
  e instanceof Error ? e.message : "Something went wrong. Please try again.";
export function Btn({
  children,
  onPress,
  disabled,
  tone = "main",
  icon: Icon,
  busy,
  style,
  small,
}: {
  children: string;
  onPress: () => void;
  disabled?: boolean;
  tone?: "main" | "soft" | "plain" | "danger";
  icon?: LucideIcon;
  busy?: boolean;
  style?: ViewStyle;
  small?: boolean;
}) {
  const { c, s } = useTheme();

  const color = {
    main: c.onAction,
    soft: c.ink,
    plain: c.blue,
    danger: c.red,
  }[tone];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={children}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        s.row,
        {
          minHeight: small ? 44 : 52,
          paddingHorizontal: small ? 12 : 17,
          borderRadius: 30,
          justifyContent: "center",
          backgroundColor: {
            main: c.action,
            soft: c.muted,
            plain: "transparent",
            danger: c.danger,
          }[tone],
          opacity: disabled ? 0.46 : pressed ? 0.75 : 1,
        },
        style,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={color} />
      ) : (
        Icon && <Icon size={18} color={color} />
      )}
      <T
        size={small ? 14 : 16}
        style={{ flexShrink: 1, textAlign: "center" }}
        color={color}
        bold
      >
        {children}
      </T>
    </Pressable>
  );
}
export function Tool({
  icon: Icon,
  label,
  onPress,
  disabled,
  bg = "transparent",
  size = 44,
  color,
}: {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  bg?: string;
  size?: number;
  color?: string;
}) {
  const { c } = useTheme();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={Math.max(0, (44 - size) / 2)}
      disabled={disabled}
      style={({ pressed }) => ({
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: bg,
        alignItems: "center",
        justifyContent: "center",
        opacity: disabled ? 0.4 : pressed ? 0.6 : 1,
      })}
    >
      <Icon size={21} color={color ?? c.ink} />
    </Pressable>
  );
}
export function Field({
  label,
  secureTextEntry,
  style,
  ...props
}: TextInputProps & { label: string }) {
  const { c, s, scheme } = useTheme();

  const [show, set] = useState(false),
    [focus, setFocus] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <T bold size={13}>
        {label}
      </T>
      <View>
        <TextInput
          accessibilityLabel={label}
          placeholderTextColor={c.sub}
          keyboardAppearance={scheme}
          selectionColor={c.blue}
          onFocus={() => setFocus(true)}
          onBlur={() => setFocus(false)}
          secureTextEntry={secureTextEntry && !show}
          {...props}
          style={[
            s.field,
            focus && { borderColor: c.blue },
            secureTextEntry && { paddingRight: 50 },
            style,
          ]}
        />
        {secureTextEntry && (
          <View style={{ position: "absolute", right: 4, top: 3 }}>
            <Tool
              icon={show ? EyeOff : Eye}
              label={show ? "Hide password" : "Show password"}
              onPress={() => set(!show)}
            />
          </View>
        )}
      </View>
    </View>
  );
}
export function Toggle({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: (b: boolean) => void;
}) {
  const { c, s } = useTheme();

  return (
    <View style={[s.row, { minHeight: 44 }]}>
      <T style={s.fill} size={14}>
        {label}
      </T>
      <Switch
        accessibilityLabel={label}
        value={value}
        onValueChange={onChange}
        trackColor={{ true: c.action }}
      />
    </View>
  );
}
export function Pick({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  const { c } = useTheme();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={{
        paddingHorizontal: 14,
        borderRadius: 24,
        minHeight: 44,
        justifyContent: "center",
        backgroundColor: active ? c.tint : c.muted,
      }}
    >
      <T color={active ? c.blue : c.ink} size={14} bold>
        {label}
      </T>
    </Pressable>
  );
}
export function Counter({
  value,
  onChange,
  disabled,
  name,
}: {
  value: number;
  onChange: (v: number) => void;
  disabled?: boolean;
  name: string;
}) {
  const { c, s } = useTheme();

  return (
    <View
      style={[s.row, { gap: 0, borderRadius: 30, backgroundColor: c.muted }]}
    >
      <Tool
        icon={Minus}
        label={"Decrease " + name}
        onPress={() => onChange(value - 1)}
        disabled={disabled || value <= 1}
      />
      <T bold style={{ minWidth: 24, textAlign: "center" }}>
        {value}
      </T>
      <Tool
        icon={Plus}
        label={"Increase " + name}
        onPress={() => onChange(value + 1)}
        disabled={disabled || value >= 999}
      />
    </View>
  );
}
export function Entry({
  label,
  caption,
  start,
  end,
  onPress,
}: {
  label: string;
  caption?: string;
  start?: ReactNode;
  end?: ReactNode;
  onPress?: () => void;
}) {
  const { c, s } = useTheme();

  return (
    <Pressable
      accessibilityRole={onPress ? "button" : undefined}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [
        s.row,
        { minHeight: 52, paddingVertical: 6, opacity: pressed ? 0.6 : 1 },
      ]}
    >
      {start}
      <View style={s.fill}>
        <T bold>{label}</T>
        {caption && <Hint>{caption}</Hint>}
      </View>
      {end}
      {onPress && <ChevronRight size={17} color={c.sub} />}
    </Pressable>
  );
}
export function Sheet({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  const { c, s } = useTheme();

  const inset = useSafeAreaInsets();
  return (
    <Modal
      transparent
      animationType="slide"
      onRequestClose={close}
      visible
      statusBarTranslucent
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{
          flex: 1,
          justifyContent: "flex-end",
          backgroundColor: c.scrim,
          paddingTop: inset.top + 18,
        }}
      >
        <Pressable
          accessibilityLabel="Close dialog"
          onPress={close}
          style={StyleSheet.absoluteFill}
        />
        <View
          style={{
            maxHeight: "96%",
            width: "100%",
            maxWidth: 620,
            alignSelf: "center",
            backgroundColor: c.paper,
            borderTopLeftRadius: 28,
            borderTopRightRadius: 28,
            paddingBottom: inset.bottom + 10,
          }}
        >
          <View style={[s.between, { paddingTop: 14, paddingHorizontal: 20 }]}>
            <T display size={22} style={s.fill}>
              {title}
            </T>
            <Tool icon={X} label="Close" onPress={close} bg={c.muted} />
          </View>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={s.page}
          >
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
export function Empty({
  icon: Icon,
  title,
  copy,
}: {
  icon: LucideIcon;
  title: string;
  copy: string;
}) {
  const { c } = useTheme();

  return (
    <View
      style={{
        alignItems: "center",
        paddingVertical: 40,
        paddingHorizontal: 18,
        gap: 12,
      }}
    >
      <Icon size={42} color={c.blue} strokeWidth={1.6} />
      <T display size={23}>
        {title}
      </T>
      <T size={14} color={c.sub} style={{ textAlign: "center" }}>
        {copy}
      </T>
    </View>
  );
}

const modes = [
  { id: "system", title: "System", icon: Monitor },
  { id: "white", title: "White", icon: Sun },
  { id: "dark", title: "Dark", icon: Moon },
] as const;

export function ThemePicker() {
  const { c, s, mode, selectMode, saveFailed } = useTheme();

  return (
    <View style={{ gap: 9 }}>
      <T bold>Appearance</T>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel="Appearance"
        style={[s.row, { gap: 8 }]}
      >
        {modes.map(({ id, title, icon: Icon }) => {
          const selected = mode === id;
          return (
            <Pressable
              key={id}
              accessibilityRole="radio"
              accessibilityLabel={id === "system" ? "System default" : title}
              accessibilityState={{ checked: selected }}
              onPress={() => selectMode(id)}
              style={({ pressed }) => [
                s.row,
                {
                  flex: 1,
                  minHeight: 44,
                  flexDirection: "column",
                  gap: 7,
                  paddingVertical: 13,
                  alignItems: "center",
                  justifyContent: "center",
                  borderRadius: 16,
                  backgroundColor: selected ? c.tint : c.surface,
                  borderWidth: 1.5,
                  borderColor: selected ? c.blue : c.line,
                  opacity: pressed ? 0.65 : 1,
                },
              ]}
            >
              <Icon size={22} color={selected ? c.blue : c.sub} />
              <T size={14} bold={selected} color={selected ? c.ink : c.sub}>
                {title}
              </T>
            </Pressable>
          );
        })}
      </View>
      {saveFailed && (
        <ErrorText message="Appearance changed for this session. Your device could not save the setting." />
      )}
    </View>
  );
}
