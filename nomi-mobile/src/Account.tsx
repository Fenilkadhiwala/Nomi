import { useState } from "react";
import {
  View,
  ScrollView,
  Pressable,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { ArrowRight } from "lucide-react-native";
import {
  c,
  s,
  T,
  Hint,
  Btn,
  Field,
  ErrorText,
  errorText,
  Pick,
  Toggle,
} from "./ui";
import { api, authenticate } from "./api";
import { Brand, Groceries, BuddyFace } from "./Art";
import {
  BUDDY_COLORS,
  BUDDY_ACCESSORIES,
  type BuddyConfig,
} from "./shared/buddy-config";
import type { Buddy } from "./models";

export function Auth({
  next,
  invited,
}: {
  next: () => void;
  invited: boolean;
}) {
  const [join, setJoin] = useState(false),
    [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [name, setName] = useState(""),
    [again, setAgain] = useState(""),
    [agree, setAgree] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function submit() {
    if (busy) return;
    if (!email.trim() || !password || (join && name.trim().length < 2))
      return setError("Fill in your account details.");
    if (join && (password !== again || password.length < 8))
      return setError(
        "Use at least eight characters and enter the same password twice.",
      );
    if (join && !agree)
      return setError("Accept the terms to create your account.");
    setBusy(true);
    setError("");
    try {
      await authenticate(email, password, join ? name : undefined);
      next();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={s.fill}
    >
      <ScrollView
        contentContainerStyle={{
          flexGrow: 1,
          justifyContent: "center",
          padding: 26,
          gap: 16,
        }}
        keyboardShouldPersistTaps="handled"
      >
        <View style={s.row}>
          <Brand size={38} />
          <T display size={32}>
            nomi.
          </T>
        </View>
        {!join && <Groceries height={164} />}
        <View style={{ gap: 6 }}>
          <T display size={36}>
            {join ? "Let’s get started." : "Welcome back."}
          </T>
          <T color={c.sub}>
            {invited
              ? "Use the email your invitation was sent to."
              : join
                ? "One list for your whole household."
                : "Sign in to shop with your people."}
          </T>
        </View>
        {join && (
          <Field
            label="Full name"
            value={name}
            autoComplete="name"
            onChangeText={setName}
          />
        )}
        <Field
          label="Email address"
          autoComplete="email"
          autoCapitalize="none"
          keyboardType="email-address"
          autoCorrect={false}
          value={email}
          onChangeText={setEmail}
        />
        <Field
          label="Password"
          autoComplete={join ? "new-password" : "current-password"}
          secureTextEntry
          value={password}
          onChangeText={setPassword}
          onSubmitEditing={join ? undefined : submit}
        />
        {join && (
          <>
            <Field
              label="Confirm password"
              autoComplete="new-password"
              secureTextEntry
              value={again}
              onChangeText={setAgain}
            />
            <Toggle
              label="I agree to the Terms of Service and Privacy Policy"
              value={agree}
              onChange={setAgree}
            />
          </>
        )}
        <ErrorText message={error} />
        <Btn busy={busy} icon={ArrowRight} onPress={submit}>
          {join ? "Create account" : "Sign in"}
        </Btn>
        <Btn
          tone="plain"
          disabled={busy}
          onPress={() => {
            setJoin(!join);
            setError("");
            setPassword("");
            setAgain("");
            setAgree(false);
          }}
        >
          {join
            ? "Already a member? Sign in"
            : "New to Nomi? Create an account"}
        </Btn>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
export function BuddyEditor({
  buddy,
  done,
}: {
  buddy: Buddy;
  done: (b: Buddy) => void;
}) {
  const [config, set] = useState(buddy.config),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function save() {
    setBusy(true);
    try {
      done((await api<{ buddy: Buddy }>("buddy", config, "PATCH")).buddy);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  function options<K extends keyof BuddyConfig>(
    field: K,
    values: BuddyConfig[K][],
  ) {
    return (
      <>
        <T bold>{field[0].toUpperCase() + field.slice(1)}</T>
        <View style={s.wrap}>
          {values.map((v) => (
            <Pick
              label={v[0].toUpperCase() + v.slice(1)}
              key={v}
              active={config[field] === v}
              onPress={() => set({ ...config, [field]: v })}
            />
          ))}
        </View>
      </>
    );
  }
  return (
    <>
      <View style={{ alignItems: "center" }}>
        <BuddyFace config={config} size={132} />
        <Hint>
          Level {buddy.level} · {buddy.xp} XP
        </Hint>
      </View>
      <T bold>Color</T>
      <View style={s.wrap}>
        {(Object.keys(BUDDY_COLORS) as BuddyConfig["color"][]).map((color) => (
          <Pressable
            key={color}
            accessibilityLabel={color}
            accessibilityRole="button"
            accessibilityState={{ selected: color === config.color }}
            onPress={() => set({ ...config, color })}
            style={{
              width: 44,
              height: 44,
              borderRadius: 22,
              padding: 3,
              borderWidth: 2,
              borderColor: color === config.color ? c.ink : "transparent",
            }}
          >
            <View
              style={{
                flex: 1,
                borderRadius: 20,
                backgroundColor: BUDDY_COLORS[color],
              }}
            />
          </Pressable>
        ))}
      </View>
      {options("eyes", ["round", "happy", "sleepy"])}
      {options("mouth", ["smile", "open", "neutral"])}
      {options(
        "accessory",
        BUDDY_ACCESSORIES.map((a) => a.value),
      )}
      <ErrorText message={error} />
      <Btn busy={busy} onPress={save}>
        {buddy.setupCompletedAt ? "Save Buddy" : "Continue"}
      </Btn>
    </>
  );
}
