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
  X,
  Minus,
  Plus,
  Eye,
  EyeOff,
  ChevronRight,
  type LucideIcon,
} from "lucide-react-native";
export const c = {
  ink: "#21213A",
  sub: "#68677C",
  paper: "#FCFAF6",
  white: "#FFFFFF",
  line: "#E6E2DC",
  blue: "#3937AF",
  indigo: "#292572",
  lilac: "#EFEDFF",
  pink: "#FFE2D7",
  red: "#B43520",
  yellow: "#FFCF62",
  orange: "#FA714D",
  muted: "#F2EFEA",
};
export const font = { text: "DM", bold: "DMBold", title: "Fraunces" };
export const s = StyleSheet.create({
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
  page: { padding: 18, paddingBottom: 36, gap: 16 },
  stack: { gap: 12 },
  card: {
    backgroundColor: c.white,
    borderRadius: 20,
    borderColor: c.line,
    borderWidth: 1,
    padding: 15,
    gap: 12,
  },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: c.line },
  field: {
    fontFamily: font.text,
    backgroundColor: c.white,
    color: c.ink,
    borderWidth: 1,
    borderColor: "#DAD6D3",
    fontSize: 16,
    borderRadius: 14,
    paddingHorizontal: 14,
    minHeight: 50,
    paddingVertical: 11,
  },
});
export function T({
  children,
  size = 15,
  color = c.ink,
  bold,
  display,
  style,
  lines,
}: {
  children: ReactNode;
  size?: number;
  color?: string;
  bold?: boolean;
  display?: boolean;
  style?: TextStyle;
  lines?: number;
}) {
  return (
    <Text
      numberOfLines={lines}
      style={[
        {
          color,
          fontSize: size,
          lineHeight: Math.ceil(size * (display ? 1.14 : 1.37)),
          fontFamily: display ? font.title : bold ? font.bold : font.text,
          letterSpacing: display ? -0.8 : 0,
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
    <T display size={32}>
      {children}
    </T>
  );
}
export function Hint({ children }: { children: ReactNode }) {
  return (
    <T size={13} color={c.sub}>
      {children}
    </T>
  );
}
export function Tag({ children }: { children: ReactNode }) {
  return (
    <T
      size={11}
      bold
      color={c.blue}
      style={{ letterSpacing: 1.25, textTransform: "uppercase" }}
    >
      {children}
    </T>
  );
}
export function ErrorText({ message }: { message?: string }) {
  return message ? (
    <View
      accessibilityRole="alert"
      style={{ backgroundColor: c.pink, borderRadius: 12, padding: 12 }}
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
  tone?: "main" | "soft" | "plain" | "danger" | "warm";
  icon?: LucideIcon;
  busy?: boolean;
  style?: ViewStyle;
  small?: boolean;
}) {
  const color = {
    main: c.white,
    soft: c.blue,
    plain: c.blue,
    danger: c.red,
    warm: c.ink,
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
          borderRadius: 15,
          justifyContent: "center",
          backgroundColor: {
            main: c.blue,
            soft: c.lilac,
            plain: "transparent",
            danger: c.pink,
            warm: c.yellow,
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
  color = c.ink,
}: {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  bg?: string;
  color?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => ({
        width: 44,
        height: 44,
        borderRadius: 22,
        backgroundColor: bg,
        alignItems: "center",
        justifyContent: "center",
        opacity: disabled ? 0.4 : pressed ? 0.6 : 1,
      })}
    >
      <Icon size={21} color={color} />
    </Pressable>
  );
}
export function Field({
  label,
  secureTextEntry,
  style,
  ...props
}: TextInputProps & { label: string }) {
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
          placeholderTextColor="#87849A"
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
  return (
    <View style={[s.row, { minHeight: 44 }]}>
      <T style={s.fill} size={14}>
        {label}
      </T>
      <Switch
        accessibilityLabel={label}
        value={value}
        onValueChange={onChange}
        trackColor={{ true: c.blue }}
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
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={{
        paddingHorizontal: 14,
        borderRadius: 13,
        minHeight: 44,
        justifyContent: "center",
        backgroundColor: active ? c.ink : c.muted,
      }}
    >
      <T color={active ? c.white : c.ink} size={14} bold>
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
  return (
    <View
      style={[s.row, { gap: 0, borderRadius: 15, backgroundColor: c.muted }]}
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
          backgroundColor: "#11112969",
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
            <T display size={25} style={s.fill}>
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
