import { useChatPush } from "./push";
import {
  GlassView,
  isGlassEffectAPIAvailable,
  isLiquidGlassAvailable,
} from "expo-glass-effect";
import { AccessibilityInfo, Animated } from "react-native";
import { Launch } from "./Launch";
import { groupIcon } from "./groupIcon";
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
import { useFonts } from "expo-font";
import { DMSans_500Medium } from "@expo-google-fonts/dm-sans/500Medium";
import { DMSans_700Bold } from "@expo-google-fonts/dm-sans/700Bold";
import { Fraunces_600SemiBold } from "@expo-google-fonts/fraunces/600SemiBold";
import {
  ChevronDown,
  MessageCircle,
  ShoppingBasket,
  ReceiptText,
  Wallet,
  Home,
  Link2,
  Users,
  LogOut,
  X,
} from "lucide-react-native";
import { Auth, BuddyEditor } from "./Account";
import { BuddyFace, Brand, Groceries } from "./Art";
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
  c,
  s,
  Title,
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
  return (
    <View
      style={[
        s.fill,
        { alignItems: "center", justifyContent: "center", gap: 20 },
      ]}
    >
      <Brand size={78} />
      <ActivityIndicator color={c.blue} />
    </View>
  );
}
export default function App() {
  const [launch, showLaunch] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => showLaunch(false), 1700);
    return () => clearTimeout(timer);
  }, []);
  const [ready, fontError] = useFonts({
    DM: DMSans_500Medium,
    DMBold: DMSans_700Bold,
    Fraunces: Fraunces_600SemiBold,
  });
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
      <StatusBar style="dark" />
      <SafeAreaView style={[s.fill, { backgroundColor: c.paper }]}>
        <View
          style={{ flex: 1, maxWidth: 740, width: "100%", alignSelf: "center" }}
        >
          {!ready && !fontError ? (
            <Loader />
          ) : launch ? (
            <Launch />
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
  const SymbolIcon = group && tab !== "Expenses" ? groupIcon(group) : null;
  const expenses = tab === "Expenses";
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
            minHeight: 68,
            borderBottomWidth: 1,
            borderColor: c.line,
          },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Switch group"
          onPress={() => open("groups")}
          style={[s.row, s.fill]}
        >
          {SymbolIcon ? (
            <View
              style={{ backgroundColor: c.lilac, padding: 8, borderRadius: 12 }}
            >
              <SymbolIcon color={c.blue} size={22} />
            </View>
          ) : (
            <Brand size={37} />
          )}
          <View style={{ flexShrink: 1 }}>
            <T bold size={18} lines={1}>
              {expenses ? "All groups" : (group?.name ?? "nomi.")}
            </T>
            {group && !expenses && (
              <Hint>{group.member_count + 1} members</Hint>
            )}
          </View>
          <ChevronDown size={17} color={c.ink} />
        </Pressable>
        {group && !expenses && (
          <Tool
            label="Group details"
            icon={Users}
            onPress={() => open("info")}
          />
        )}
        <Pressable
          accessibilityLabel="My profile"
          accessibilityRole="button"
          onPress={() => open("profile")}
          style={{
            width: 44,
            height: 44,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <BuddyFace config={p.buddy.config} size={39} />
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
          <T bold size={18}>
            {p.profile.user.name}
          </T>
          <Hint>{p.profile.user.email}</Hint>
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
            <Groceries />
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
  Orders: ReceiptText,
  Expenses: Wallet,
};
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
      <View style={{ flex: 1, display: tab === "Chat" ? "flex" : "none" }}>
        <Chat
          profile={profile}
          group={group}
          members={members}
          shop={shop}
          go={go}
          visible={tab === "Chat"}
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
  const keys = Object.keys(tabs);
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
      style={{
        marginHorizontal: 14,
        marginVertical: 7,
        shadowColor: c.indigo,
        shadowOpacity: 0.16,
        shadowRadius: 12,
        shadowOffset: { width: 0, height: 4 },
        borderRadius: 40,
        elevation: 5,
        backgroundColor: glass ? "transparent" : c.white,
      }}
    >
      <Surface
        style={{
          borderRadius: 40,
          padding: 5,
          backgroundColor: glass ? "transparent" : c.white,
          borderWidth: glass ? 0 : 1,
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
              backgroundColor: glass ? "rgba(67,62,193,0.13)" : c.lilac,
              transform: [{ translateX: Animated.multiply(position, width) }],
            }}
          />
          {(Object.keys(tabs) as Tab[]).map((t) => {
            const Icon = tabs[t],
              selected = t === tab,
              color = selected ? c.blue : c.sub;
            return (
              <Pressable
                key={t}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                accessibilityLabel={
                  t === "Cart" && count ? "Cart, " + count + " items" : t
                }
                onPress={() => {
                  go(t);
                }}
                style={{
                  flex: 1,
                  alignItems: "center",
                  gap: 2,
                  paddingVertical: 3,
                }}
              >
                <View
                  style={{
                    paddingHorizontal: 12,
                    paddingTop: 3,
                    borderRadius: 15,
                  }}
                >
                  <Icon
                    size={22}
                    color={color}
                    strokeWidth={selected ? 2.4 : 1.8}
                  />
                  {t === "Cart" && count > 0 && (
                    <View
                      style={{
                        position: "absolute",
                        right: -3,
                        top: 0,
                        minWidth: 18,
                        paddingHorizontal: 4,
                        borderRadius: 10,
                        backgroundColor: c.yellow,
                        alignItems: "center",
                      }}
                    >
                      <T size={12} bold>
                        {count > 99 ? "99+" : count}
                      </T>
                    </View>
                  )}
                </View>
                <T bold size={11} lines={1} color={color}>
                  {t}
                </T>
              </Pressable>
            );
          })}
        </View>
      </Surface>
    </View>
  );
}
