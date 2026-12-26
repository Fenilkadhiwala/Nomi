import { useChatPush } from "./push";
import {
  GlassView,
  isGlassEffectAPIAvailable,
  isLiquidGlassAvailable,
} from "expo-glass-effect";
import { AccessibilityInfo, Animated } from "react-native";
import { Launch } from "./Launch";
import { ThemeProvider, useTheme } from "./ThemeProvider";
import * as SecureStore from "expo-secure-store";
import { useState, useEffect, useCallback, useRef } from "react";
import {
  ActivityIndicator,
  View,
  ScrollView,
  Pressable,
  Linking,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  BackHandler,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import {
  SafeAreaView,
  SafeAreaProvider,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import {
  ChevronDown,
  Lightbulb,
  Equal,
  MessageCircle,
  ShoppingBasket,
  ReceiptText,
  Wallet,
  Home,
  Link2,
  LogOut,
  X,
} from "lucide-react-native";
import { Auth, BuddyEditor } from "./Account";
import { BuddyFace, NomiFace } from "./Art";
import { groupIcon } from "./groupIcon";
import { GroupPanel, type Panel } from "./Groups";
import { Chat } from "./Chat";
import { useResource, useRefresh } from "./hooks";
import { Cart, useShop } from "./Shopping";
import { Orders } from "./Orders";
import { Expenses } from "./Expenses";
import { api, forget, onExpired, restore } from "./api";
import { inviteToken } from "./logic";
import {
  T,
  Title,
  ThemePicker,
  Tag,
  Hint,
  Btn,
  Tool,
  Sheet,
  ErrorText,
  errorText,
} from "./ui";
import type { Buddy, Group, Person, Tab, Profile } from "./models";

function Loader() {
  const { c, s } = useTheme();

  return (
    <View
      style={[
        s.fill,
        { alignItems: "center", justifyContent: "center", gap: 20 },
      ]}
    >
      <NomiFace size={70} />
      <ActivityIndicator color={c.blue} />
    </View>
  );
}
export default function App() {
  return (
    <ThemeProvider>
      <NomiApp />
    </ThemeProvider>
  );
}
function NomiApp() {
  const { c, s, scheme } = useTheme();

  const [recovery, setRecovery] = useState<string>();
  const [launch, showLaunch] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => showLaunch(false), 1700);
    return () => clearTimeout(timer);
  }, []);
  const [account, set] = useState<{ profile: Profile; buddy: Buddy } | null>(),
    [invite, incoming] = useState<string>(),
    [error, fail] = useState("");
  const generation = useRef(0);
  const load = useCallback(async () => {
    const n = ++generation.current;
    fail("");
    set(undefined);
    try {
      if (!(await restore())) {
        if (n === generation.current) set(null);
        return;
      }
      const profile = await api<Profile>("me");
      const { buddy } = await api<{ buddy: Buddy }>("buddy");
      if (n === generation.current) set({ profile, buddy });
    } catch (e) {
      if (n === generation.current) fail(errorText(e));
    }
  }, []);
  useEffect(() => {
    const link = ({ url }: { url: string }) => {
      const reset =
        /^https:\/\/shopwithnomi\.com\/reset-password#([A-Za-z0-9_-]{43})$/.exec(
          url,
        );
      if (reset) return setRecovery(reset[1]);
      const token = inviteToken(url);
      if (token) incoming(token);
    };
    const sub = Linking.addEventListener("url", link);
    Linking.getInitialURL()
      .then((url) => {
        if (url) link({ url });
      })
      .catch(() => {});
    onExpired(() => {
      generation.current++;
      set(null);
      fail("");
    });
    void load();
    return () => {
      generation.current++;
      sub.remove();
      onExpired(() => {});
    };
  }, [load]);
  const logout = async () => {
    generation.current++;
    try {
      await api("logout", {});
    } catch {
      /* Clear this device even when offline. */
    }
    await forget();
    set(null);
  };
  return (
    <SafeAreaProvider>
      <StatusBar style={scheme === "dark" ? "light" : "dark"} />
      <SafeAreaView style={[s.fill, { backgroundColor: c.paper }]}>
        <View
          style={{ flex: 1, maxWidth: 740, width: "100%", alignSelf: "center" }}
        >
          {launch ? (
            <Launch />
          ) : recovery ? (
            <Auth
              key={recovery}
              recovery={recovery}
              closeRecovery={async (changed) => {
                if (changed) await logout();
                setRecovery(undefined);
              }}
              next={load}
              invited={false}
            />
          ) : error ? (
            <View style={s.page}>
              <ErrorText message={error} />
              <Btn onPress={load}>Retry</Btn>
              <Btn tone="plain" onPress={logout}>
                Sign out
              </Btn>
            </View>
          ) : account === undefined ? (
            <Loader />
          ) : account === null ? (
            <Auth next={load} invited={!!invite} />
          ) : !account.buddy.setupCompletedAt ? (
            <ScrollView contentContainerStyle={s.page}>
              <Tag>Meet your Buddy</Tag>
              <Title>Make it yours.</Title>
              <BuddyEditor
                buddy={account.buddy}
                done={(buddy) => set({ ...account, buddy })}
              />
              <Btn tone="plain" onPress={logout}>
                Sign out
              </Btn>
            </ScrollView>
          ) : (
            <HomeScreen
              key={account.profile.user.id}
              profile={account.profile}
              buddy={account.buddy}
              save={(buddy) => set({ ...account, buddy })}
              invite={invite}
              dismissInvite={() => incoming(undefined)}
              logout={logout}
            />
          )}
        </View>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
type HomeProps = {
  profile: Profile;
  buddy: Buddy;
  save: (b: Buddy) => void;
  invite?: string;
  dismissInvite: () => void;
  logout: () => void;
};
function HomeScreen(p: HomeProps) {
  const { c, s } = useTheme();

  const insets = useSafeAreaInsets();
  const { data, error, loading, refresh } = useResource<{ groups: Group[] }>(
    "groups",
  );
  const [id, choose] = useState<number>(),
    [panel, open] = useState<Panel | "profile">(),
    [tab, go] = useState<Tab>("Chat");
  const storageKey = "nomi.group." + p.profile.user.id;
  const [restored, setRestored] = useState(false);
  useEffect(() => {
    let active = true;
    async function restoreGroup() {
      try {
        const saved =
          Platform.OS === "web"
            ? localStorage.getItem(storageKey)
            : await SecureStore.getItemAsync(storageKey);
        if (active && saved) choose(Number(saved));
      } catch {
        /* Storage may be disabled */
      } finally {
        if (active) setRestored(true);
      }
    }
    void restoreGroup();
    return () => {
      active = false;
    };
  }, [storageKey]);
  const groups = data?.groups ?? [],
    group = groups.find((g) => g.id === id) ?? groups[0];
  useEffect(() => {
    if (p.invite) open("invite");
  }, [p.invite]);
  useRefresh(refresh, 45000);
  const close = () => {
    if (panel === "create") void refresh();
    open(undefined);
    p.dismissInvite();
  };
  const select = (value?: number, destination: Tab = "Chat") => {
    choose(value);
    if (value != null) {
      if (Platform.OS === "web") {
        try {
          localStorage.setItem(storageKey, String(value));
        } catch {
          /* private browsing */
        }
      } else
        void SecureStore.setItemAsync(storageKey, String(value)).catch(
          () => {},
        );
    }
    go(destination);
    close();
    if (panel !== "create") void refresh();
  };
  useChatPush(p.profile.user.id, restored, select);
  useEffect(() => {
    const back = BackHandler.addEventListener("hardwareBackPress", () => {
      if (tab === "Chat") return false;
      go("Chat");
      return true;
    });
    return () => back.remove();
  }, [tab]);
  if (loading || !restored) return <Loader />;

  const expenses = tab === "Expenses";
  const GroupMark = group && !expenses ? groupIcon(group) : null;
  return (
    <KeyboardAvoidingView
      style={s.fill}
      // The parent starts below the top safe area. Keyboard frames use screen coordinates.
      keyboardVerticalOffset={Platform.OS === "ios" ? insets.top : 0}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <View
        style={[
          s.between,
          {
            paddingHorizontal: 16,
            paddingTop: 4,
            paddingBottom: 9,
            zIndex: 1,
            alignItems: "flex-start",
          },
        ]}
      >
        <View style={[s.floating, { borderRadius: 24 }]}>
          <Tool
            icon={Equal}
            label="Switch group"
            onPress={() => open("groups")}
          />
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            group && !expenses
              ? "Group details, " +
                group.name +
                ", " +
                (group.member_count + 1) +
                " members"
              : "Switch group"
          }
          onPress={() => open(group && !expenses ? "info" : "groups")}
          style={({ pressed }) => ({
            maxWidth: "66%",
            alignItems: "center",
            flexShrink: 1,
            opacity: pressed ? 0.7 : 1,
          })}
        >
          {GroupMark ? (
            <View
              style={{
                width: 50,
                height: 50,
                borderRadius: 18,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: c.tint,
              }}
            >
              <GroupMark size={28} color={c.blue} />
            </View>
          ) : (
            <NomiFace size={53} />
          )}
          <View
            style={[
              s.row,
              s.floating,
              {
                maxWidth: "100%",
                paddingHorizontal: 12,
                paddingVertical: 5,
                borderRadius: 22,
                gap: 4,
                marginTop: -2,
              },
            ]}
          >
            <T size={14} bold style={{ flexShrink: 1 }} lines={1}>
              {expenses ? "All groups" : (group?.name ?? "Nomi")}
            </T>
            <ChevronDown size={13} color={c.sub} />
          </View>
        </Pressable>
        <Pressable
          accessibilityLabel="My profile"
          accessibilityRole="button"
          onPress={() => open("profile")}
          style={({ pressed }) => [
            s.floating,
            {
              width: 44,
              height: 44,
              borderRadius: 22,
              alignItems: "center",
              justifyContent: "center",
              opacity: pressed ? 0.7 : 1,
            },
          ]}
        >
          <BuddyFace config={p.buddy.config} size={33} />
        </Pressable>
      </View>
      {!!error && (
        <View style={s.row}>
          <View style={s.fill}>
            <ErrorText message={error} />
          </View>
          <Btn small onPress={refresh}>
            Retry
          </Btn>
        </View>
      )}
      {panel === "profile" && (
        <Sheet title="Your account" close={close}>
          <View style={{ gap: 3 }}>
            <T bold size={18}>
              {p.profile.user.name}
            </T>
            <Hint>{p.profile.user.email}</Hint>
          </View>
          <ThemePicker />
          <View style={s.rule} />
          <BuddyEditor
            buddy={p.buddy}
            done={(b) => {
              p.save(b);
              close();
            }}
          />
          <Btn tone="plain" icon={LogOut} onPress={p.logout}>
            Sign out
          </Btn>
        </Sheet>
      )}
      {group ? (
        <Room
          key={group.id}
          group={group}
          groups={groups}
          panel={panel === "profile" ? undefined : panel}
          select={select}
          close={close}
          open={open}
          tab={tab}
          go={go}
          refresh={refresh}
          {...p}
        />
      ) : (
        <>
          <ScrollView
            contentContainerStyle={{
              flexGrow: 1,
              padding: 24,
              gap: 16,
              justifyContent: "center",
            }}
          >
            <View style={{ alignItems: "center" }}>
              <NomiFace size={92} />
            </View>
            <Title>Who’s shopping?</Title>
            <T color={c.sub}>
              Start a household, create a group for a special occasion, or join
              your roommates.
            </T>
            <Btn icon={Home} onPress={() => open("house")}>
              Create household
            </Btn>
            <Btn icon={Link2} tone="soft" onPress={() => open("invite")}>
              Join with invitation
            </Btn>
            <Btn tone="plain" onPress={() => open("create")}>
              Create a separate group
            </Btn>
          </ScrollView>
          {panel && panel !== "profile" && (
            <GroupPanel
              key={panel === "invite" ? (p.invite ?? panel) : panel}
              groups={groups}
              members={[]}
              user={p.profile.user}
              invitation={p.invite}
              panel={panel}
              select={select}
              close={close}
              open={open}
              refresh={refresh}
            />
          )}
        </>
      )}
    </KeyboardAvoidingView>
  );
}
const tabs = {
  Chat: MessageCircle,
  Cart: ShoppingBasket,
  Ideas: Lightbulb,
  Orders: ReceiptText,
  Expenses: Wallet,
} satisfies Record<Tab, typeof MessageCircle>;
type RoomProps = HomeProps & {
  group: Group;
  groups: Group[];
  tab: Tab;
  go: (tab: Tab) => void;
  panel?: Panel;
  select: (n?: number) => void;
  open: (p: Panel) => void;
  close: () => void;
  refresh: () => void;
};
function Room({
  group,
  groups,
  tab,
  go,
  panel,
  select,
  open,
  close,
  refresh,
  profile,
  invite,
  buddy,
}: RoomProps) {
  const { s } = useTheme();

  const {
    data,
    error,
    refresh: getMembers,
  } = useResource<{ members: Person[] }>("groups/" + group.id + "/members");
  const shop = useShop(group.id, profile.user.id);
  const [typing, keyboard] = useState(false);
  const reload = () => {
    refresh();
    void getMembers();
    void shop.refresh();
  };
  const members = (data?.members ?? []).map((m) =>
    m.user_id === profile.user.id ? { ...m, buddy_config: buddy.config } : m,
  );
  const count =
    shop.state?.basket.lines.reduce((a, l) => a + l.quantity, 0) ?? 0;
  useEffect(() => {
    if (panel === "info") void getMembers();
  }, [panel, getMembers]);
  useEffect(() => {
    const a = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow",
      () => keyboard(true),
    );
    const b = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide",
      () => keyboard(false),
    );
    return () => {
      a.remove();
      b.remove();
    };
  }, []);
  return (
    <>
      {!!(shop.error || error) && tab !== "Expenses" && (
        <View style={s.row}>
          <View style={s.fill}>
            <ErrorText message={shop.error || error} />
          </View>
          <Tool
            label="Dismiss and refresh"
            icon={X}
            onPress={() => {
              shop.dismiss();
              reload();
            }}
          />
        </View>
      )}
      <View
        style={{
          flex: 1,
          display: tab === "Chat" || tab === "Ideas" ? "flex" : "none",
        }}
      >
        <Chat
          profile={profile}
          group={group}
          members={members}
          shop={shop}
          go={go}
          visible={tab === "Chat"}
          ideas={tab === "Ideas"}
          updateGroups={reload}
        />
      </View>
      {tab === "Cart" && <Cart shop={shop} go={go} />}
      {tab === "Orders" && <Orders shop={shop} go={go} />}
      {tab === "Expenses" && <Expenses user={profile.user.id} />}
      {!typing && (
        <FloatingTabs
          tab={tab}
          count={count}
          go={(next) => {
            go(next);
            if (next !== "Expenses") void shop.refresh();
          }}
        />
      )}
      {panel && (
        <GroupPanel
          key={panel === "invite" ? (invite ?? panel) : panel}
          user={profile.user}
          panel={panel}
          invitation={invite}
          members={members}
          group={group}
          groups={groups}
          open={open}
          close={close}
          select={select}
          refresh={reload}
        />
      )}
    </>
  );
}

function FloatingTabs({
  tab,
  count,
  go,
}: {
  tab: Tab;
  count: number;
  go: (tab: Tab) => void;
}) {
  const { c, s, scheme } = useTheme();

  const keys = Object.keys(tabs) as Tab[];
  const index = keys.indexOf(tab);
  const [width, measure] = useState(0);
  const [reduceMotion, motion] = useState(true);
  const [opaque, transparency] = useState(true);
  const position = useRef(new Animated.Value(index)).current;
  useEffect(() => {
    const m = AccessibilityInfo.addEventListener("reduceMotionChanged", motion);
    void AccessibilityInfo.isReduceMotionEnabled().then(motion);
    if (Platform.OS !== "ios") return () => m.remove();
    const t = AccessibilityInfo.addEventListener(
      "reduceTransparencyChanged",
      transparency,
    );
    void AccessibilityInfo.isReduceTransparencyEnabled().then(transparency);
    return () => {
      m.remove();
      t.remove();
    };
  }, []);
  useEffect(() => {
    if (reduceMotion) {
      position.setValue(index);
      return;
    }
    const slide = Animated.spring(position, {
      toValue: index,
      damping: 24,
      stiffness: 280,
      mass: 0.8,
      useNativeDriver: true,
    });
    slide.start();
    return () => slide.stop();
  }, [index, position, reduceMotion]);
  const glass =
    !opaque &&
    Platform.OS === "ios" &&
    isLiquidGlassAvailable() &&
    isGlassEffectAPIAvailable();
  const Surface = glass ? GlassView : View;
  return (
    <View
      style={[
        s.floating,
        {
          marginHorizontal: 16,
          marginTop: 7,
          marginBottom: 5,
          borderRadius: 40,
          backgroundColor: glass ? "transparent" : c.surface,
        },
      ]}
    >
      <Surface
        {...(glass && { colorScheme: scheme })}
        style={{
          borderRadius: 40,
          padding: 4,
          borderWidth: glass ? 0 : 0.5,
          borderColor: c.line,
        }}
      >
        <View
          accessibilityRole="tablist"
          onLayout={(e) => measure(e.nativeEvent.layout.width / keys.length)}
          style={{ flexDirection: "row" }}
        >
          <Animated.View
            pointerEvents="none"
            style={{
              position: "absolute",
              top: 0,
              bottom: 0,
              left: 0,
              width,
              borderRadius: 32,
              backgroundColor: c.selected,
              transform: [{ translateX: Animated.multiply(position, width) }],
            }}
          />
          {keys.map((t) => {
            const Icon = tabs[t],
              selected = t === tab;
            return (
              <Pressable
                key={t}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                accessibilityLabel={
                  t === "Cart" && count ? "Cart, " + count + " items" : t
                }
                onPress={() => go(t)}
                style={({ pressed }) => ({
                  flex: 1,
                  minHeight: 50,
                  justifyContent: "center",
                  alignItems: "center",
                  opacity: pressed ? 0.55 : 1,
                })}
              >
                <View>
                  <Icon
                    size={24}
                    color={c.ink}
                    strokeWidth={selected ? 2.15 : 1.85}
                  />
                  {t === "Cart" && count > 0 && (
                    <View
                      style={{
                        position: "absolute",
                        left: 15,
                        top: -7,
                        minWidth: 17,
                        paddingHorizontal: 4,
                        borderRadius: 12,
                        backgroundColor: c.action,
                        alignItems: "center",
                      }}
                    >
                      <T color={c.onAction} size={12} bold>
                        {count > 99 ? "99+" : count}
                      </T>
                    </View>
                  )}
                </View>
              </Pressable>
            );
          })}
        </View>
      </Surface>
    </View>
  );
}
