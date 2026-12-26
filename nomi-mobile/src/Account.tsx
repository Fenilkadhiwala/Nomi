import { resetPasswordError } from "./resetValidation";
import { useTheme } from "./ThemeProvider";
import { useState } from "react";
import {
  View,
  ScrollView,
  Pressable,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { ArrowRight } from "lucide-react-native";
import { T, Hint, Btn, Field, ErrorText, errorText, Pick, Toggle } from "./ui";
import { api, authenticate } from "./api";
import { NomiFace, BuddyFace } from "./Art";
import {
  BUDDY_COLORS,
  BUDDY_ACCESSORIES,
  type BuddyConfig,
} from "./shared/buddy-config";
import type { Buddy } from "./models";

export function Auth({
  next,
  recovery,
  closeRecovery,
  invited,
}: {
  next: () => void;
  recovery?: string;
  closeRecovery?: (changed: boolean) => Promise<void>;
  invited: boolean;
}) {
  const { c, s } = useTheme();

  const [join, setJoin] = useState(false),
    [reset, setReset] = useState<"request" | "verify" | "sent" | "done" | undefined>(
      recovery ? "verify" : undefined,
    ),
    [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [name, setName] = useState(""),
    [again, setAgain] = useState(""),
    [agree, setAgree] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function submit() {
    if (busy) return;
    if (reset === "done") return closeRecovery?.(true);
    if (reset === "request" || reset === "verify") {
      if (reset === "request" && !email.trim())
        return setError("Enter your email address.");
      if (reset === "verify") {
        const problem = resetPasswordError(password, again);
        if (problem) return setError(problem);
      }
      setBusy(true);
      setError("");
      try {
        await api(
          "password-reset",
          reset === "verify"
            ? { token: recovery, password }
            : { email: email.trim() },
        );
        setReset(reset === "request" ? "sent" : "done");
        setPassword("");
        setAgain("");
      } catch (e) {
        setError(errorText(e));
      } finally {
        setBusy(false);
      }
      return;
    }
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
        <View style={{ gap: 8, alignItems: "center", marginBottom: 10 }}>
          <NomiFace size={join ? 58 : 88} />
          <T display size={29} style={{ textAlign: "center" }}>
            {reset === "request"
              ? "Forgot password?"
              : reset === "sent"
                ? "Check your email"
                : reset === "done"
                  ? "Password updated"
                  : reset === "verify"
                    ? "Reset password"
                    : join
                      ? "Join Nomi"
                      : "Welcome to Nomi"}
          </T>
          <T color={c.sub} style={{ textAlign: "center" }}>
            {reset === "request"
              ? "Enter your email to get a secure sign-in recovery link."
              : reset === "verify"
                ? "Choose a new password of 12 to 128 characters."
                : reset === "sent"
                  ? "If this email belongs to a Nomi account, open the link on your iPhone within 15 minutes. Check your spam folder too."
                  : reset === "done"
                    ? "Password updated. Sign in with your new password."
                    : invited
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
        {(!reset || reset === "request") && (
          <Field
            label="Email address"
            autoComplete="email"
            autoCapitalize="none"
            keyboardType="email-address"
            autoCorrect={false}
            value={email}
            onChangeText={setEmail}
          />
        )}
        {(!reset || reset === "verify") && (
          <Field
            label={reset === "verify" ? "New password" : "Password"}
            autoComplete={
              join || reset === "verify" ? "new-password" : "current-password"
            }
            secureTextEntry
            value={password}
            autoCapitalize="none"
            autoCorrect={false}
            onChangeText={(text) => {
              setPassword(text);
              if (reset === "verify") setError("");
            }}
            onSubmitEditing={join || reset === "verify" ? undefined : submit}
          />
        )}
        {(join || reset === "verify") && (
          <>
            <Field
              label="Confirm password"
              autoComplete="new-password"
              secureTextEntry
              value={again}
              autoCapitalize="none"
              autoCorrect={false}
              onChangeText={(text) => {
                setAgain(text);
                if (reset === "verify") setError("");
              }}
            />
            {join && (
              <Toggle
                label="I agree to the Terms of Service and Privacy Policy"
                value={agree}
                onChange={setAgree}
              />
            )}
          </>
        )}
        {reset === "verify" && !error && !!(password || again) && (
          <T size={13} color={c.sub}>
            {resetPasswordError(password, again) || "Passwords match."}
          </T>
        )}
        <ErrorText message={error} />
        {reset !== "sent" && (
          <Btn busy={busy} icon={ArrowRight} onPress={submit}>
            {reset === "request"
              ? "Email me a reset link"
              : reset === "done"
                ? "Continue to sign in"
                : reset === "verify"
                  ? "Reset password"
                  : join
                    ? "Create account"
                    : "Sign in"}
          </Btn>
        )}
        {!join && reset !== "done" && (
          <Btn
            tone="plain"
            disabled={busy}
            onPress={() => {
              if (recovery) return closeRecovery?.(false);
              setReset(reset ? undefined : "request");
              setError("");

              setAgain("");
              setPassword("");
            }}
          >
            {recovery
              ? "Cancel"
              : reset
                ? "Back to sign in"
                : "Forgot password?"}
          </Btn>
        )}
        {!reset && (
          <Btn
            tone="plain"
            disabled={busy}
            onPress={() => {
              setReset(undefined);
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
        )}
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
  const { c, s } = useTheme();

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
