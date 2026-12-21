import { useTyping } from "./useTyping";
import {
  useEffect,
  useState,
  useCallback,
  useRef,
  useMemo,
  type ReactNode,
} from "react";
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  View,
  TextInput,
  Pressable,
  ScrollView,
  Text,
  Image,
} from "react-native";
import {
  ArrowUp,
  Reply,
  X,
  ArrowDown,
  Copy,
  Check,
  Sandwich,
  Utensils,
  Soup,
} from "lucide-react-native";
import * as Clipboard from "expo-clipboard";
import { marked, type Token } from "marked";
import PusherModule from "pusher-js/react-native";
import { api, stream } from "./api";
import { timeline, choicesFor, recipeActionId } from "./logic";
import { useRefresh } from "./hooks";
import { BuddyFace, Groceries } from "./Art";
import { Choices, BasketPreview, Amount, type Controls } from "./Shopping";
import { Checkout, Pending, Claims } from "./Orders";
import {
  s,
  c,
  T,
  Tag,
  Hint,
  Tool,
  Btn,
  ErrorText,
  errorText,
  font,
} from "./ui";
import type { Profile, Person, Tab, Group } from "./models";
import type { ChatMessage } from "./shared/types";
import type { ShareCard } from "./shared/share-card";
import type {
  ChatStreamEvent,
  AssistantStreamEvent,
} from "./shared/chatStream";
import { choiceCaption } from "./shared/productChoices";
import { usd } from "./shared/expense.service";

// Metro can wrap the CommonJS Pusher export in one or more default objects.
function getPusherConstructor(): typeof PusherModule {
  let candidate: unknown = PusherModule;
  for (let i = 0; i < 4; i++) {
    if (typeof candidate === "function") {
      return candidate as typeof PusherModule;
    }
    if (!candidate || typeof candidate !== "object") break;
    const exports = candidate as { default?: unknown; Pusher?: unknown };
    candidate = exports.default ?? exports.Pusher;
  }
  throw new Error(
    "Pusher constructor is unavailable in the React Native bundle",
  );
}

type Props = {
  shop: Controls;
  go: (t: Tab) => void;
  group: Group;
  profile: Profile;
  members: Person[];
  updateGroups: () => void;
  visible: boolean;
};
function rich(tokens: Token[]): ReactNode {
  return tokens.map((t, i) => {
    if (t.type === "space" || t.type === "br") return "\n";
    if (t.type === "list")
      return t.items.map((item: Token, j: number) => (
        <Text key={j}>
          {j ? "\n" : ""}
          {t.ordered ? j + 1 + ". " : "• "}
          {"tokens" in item && item.tokens ? rich(item.tokens) : item.raw}
        </Text>
      ));
    const bold = t.type === "strong" || t.type === "heading";
    return (
      <Text
        key={i}
        style={
          bold
            ? { fontFamily: font.bold }
            : t.type === "em"
              ? { fontStyle: "italic" }
              : undefined
        }
      >
        {"tokens" in t && t.tokens?.length
          ? rich(t.tokens)
          : "text" in t
            ? t.text
            : t.raw}
        {t.type === "heading" ? "\n" : ""}
      </Text>
    );
  });
}
function Markdown({ content }: { content: string }) {
  const result = useMemo(() => {
    try {
      return rich(marked.lexer(content));
    } catch {
      return content;
    }
  }, [content]);
  return <T>{result}</T>;
}
function Share({
  card,
  go,
  user,
}: {
  card: ShareCard;
  go: Props["go"];
  user: number;
}) {
  return (
    <View style={s.card}>
      <Tag>
        {card.kind === "estimate"
          ? "Estimated shares"
          : (card.kind === "posted" ? "Expense" : "Proposed split") +
            " · #" +
            card.order}
      </Tag>
      {card.kind === "estimate" ? (
        <>
          {!!card.everyoneCount && (
            <Hint>{card.everyoneCount} shared with everyone</Hint>
          )}
          {card.allocations.map((l, i) => (
            <T key={i} size={14}>
              {l.product} · {l.people.join(", ")}
            </T>
          ))}
        </>
      ) : (
        <Hint>
          {card.payer.name} paid {usd(card.total)}
        </Hint>
      )}
      {card.shares.map((m) => (
        <Amount key={m.id} name={m.name} value={m.cents} />
      ))}
      <View style={s.rule} />
      <Amount name="Total" value={card.total} strong />
      {card.kind === "posted" && (
        <>
          <Tag>{card.outstanding.length ? "Outstanding" : "Settled"}</Tag>
          {card.outstanding.map((m) => (
            <Amount key={m.id} name={m.name} value={m.cents} />
          ))}
          <Btn small onPress={() => go("Expenses")}>
            View expenses
          </Btn>
        </>
      )}
      {card.kind === "proposal" && card.payer.id === user && (
        <Btn small onPress={() => go("Orders")}>
          Review expense
        </Btn>
      )}
    </View>
  );
}
function Bubble({
  item: m,
  shop,
  members,
  go,
}: {
  item: ChatMessage;
  shop: Controls;
  members: Person[];
  go: Props["go"];
}) {
  const [copied, set] = useState(false);
  const meta = m.metadata;
  const time = m.created_at
    ? new Date(m.created_at).toLocaleTimeString([], {
        hour: "numeric",
        minute: "2-digit",
      })
    : "";
  if (m.role === "system")
    return (
      <T color={c.sub} size={12} style={{ textAlign: "center" }}>
        {m.content}
      </T>
    );
  if (m.role === "assistant") {
    const choices = choicesFor(m, shop.group);
    const caption =
      (meta?.cartSnapshot || meta?.shareCard) &&
      /^\$[\d,]+\.\d{2}$/.test(m.content)
        ? ""
        : choiceCaption(m.content, choices);
    return (
      <View
        style={{
          backgroundColor: c.lilac,
          borderRadius: 20,
          borderTopLeftRadius: 5,
          padding: 12,
          paddingTop: 4,
          gap: 8,
          alignSelf: "flex-start",
          minWidth: 174,
          width:
            choices?.length || meta?.shareCard || meta?.cartSnapshot
              ? "100%"
              : undefined,
          maxWidth: "100%",
        }}
      >
        <View style={s.between}>
          <View style={s.row}>
            <Image
              source={require("../assets/nomi.png")}
              style={{ width: 28, height: 28, borderRadius: 14 }}
            />
            <T bold color={c.indigo}>
              Nomi
            </T>
            <T size={11} color={c.sub}>
              {time}
            </T>
          </View>
          {!meta?.is_streaming && (
            <Tool
              icon={copied ? Check : Copy}
              label="Copy response"
              color={c.indigo}
              onPress={async () => {
                if (await Clipboard.setStringAsync(m.content)) {
                  set(true);
                  setTimeout(() => set(false), 1800);
                }
              }}
            />
          )}
        </View>
        {!!caption && <Markdown content={caption} />}
        {meta?.shareCard && (
          <Share card={meta.shareCard} go={go} user={shop.user} />
        )}
        {meta?.cartSnapshot && (
          <View style={s.card}>
            <BasketPreview basket={meta.cartSnapshot} />
          </View>
        )}
        {choices?.map((choice) => (
          <Choices
            key={choice.sourceMessageId + "-" + choice.itemIndex}
            shop={shop}
            choice={choice}
          />
        ))}
      </View>
    );
  }
  const own = Number(m.sender_id) === shop.user,
    person = members.find((p) => p.user_id === Number(m.sender_id));
  return (
    <View
      style={[
        s.row,
        {
          alignSelf: own ? "flex-end" : "flex-start",
          alignItems: "flex-end",
          maxWidth: "88%",
        },
      ]}
    >
      {!own && <BuddyFace size={32} config={person?.buddy_config} />}
      <View
        style={{
          gap: 4,
          flexShrink: 1,
          alignItems: own ? "flex-end" : "flex-start",
        }}
      >
        <T size={12} bold color={c.sub}>
          {own ? "You" : (person?.name ?? "Member")} · {time}
        </T>
        <View
          style={{
            backgroundColor: own ? c.blue : c.muted,
            paddingVertical: 11,
            paddingHorizontal: 15,
            borderRadius: 19,
            borderBottomRightRadius: own ? 4 : 19,
            borderBottomLeftRadius: own ? 19 : 4,
          }}
        >
          <T color={own ? c.white : c.ink}>{m.content}</T>
        </View>
      </View>
    </View>
  );
}
function Welcome({
  first,
  group,
  send,
}: {
  first: string;
  group: string;
  send: (text: string) => void;
}) {
  const name = group.toLowerCase();
  const ideas = /birthday|bday/.test(name)
    ? ["birthday cake", "party pizza", "party snacks"]
    : /31st|new year|nye|party/.test(name)
      ? ["party pizza", "mocktails", "party snacks"]
      : /trip|travel|vacation|camp/.test(name)
        ? ["sandwiches", "travel snacks", "easy picnic"]
        : ["white sauce pasta", "homemade pizza", "easy dinner"];
  return (
    <View style={[s.stack, { paddingVertical: 20 }]}>
      <Groceries height={132} />
      <T display size={31}>
        Hi, {first}.
      </T>
      <T color={c.sub}>
        Pick an idea for {group}, get the recipe, and shop its ingredients.
      </T>
      <View style={s.wrap}>
        <Btn
          small
          tone="warm"
          icon={Sandwich}
          onPress={() =>
            send(`Give me a recipe for ${ideas[0]} and add the ingredients`)
          }
        >
          {ideas[0]}
        </Btn>
        <Btn
          small
          tone="soft"
          icon={Soup}
          onPress={() =>
            send(`Give me a recipe for ${ideas[1]} and add the ingredients`)
          }
        >
          {ideas[1]}
        </Btn>
        <Btn
          small
          icon={Utensils}
          tone="soft"
          onPress={() =>
            send(`Give me a recipe for ${ideas[2]} and add the ingredients`)
          }
        >
          {ideas[2]}
        </Btn>
      </View>
    </View>
  );
}
export function Chat({
  shop,
  group,
  profile,
  members,
  go,
  updateGroups,
  visible,
}: Props) {
  const thread = "group_" + group.id;
  const { receive, sent, stop, edit, label } = useTyping(
    group.id,
    profile.user.id,
    visible,
    members,
  );
  const feed = useMemo(() => timeline(thread), [thread]);
  const [rows, set] = useState<ChatMessage[]>([]),
    [draft, write] = useState(""),
    [loading, load] = useState(true),
    [sending, sendState] = useState(false),
    [error, fail] = useState(""),
    [jump, showJump] = useState(false),
    [height, grow] = useState(44);
  const list = useRef<FlatList<ChatMessage>>(null),
    abort = useRef<AbortController | null>(null),
    active = useRef(false),
    pending = useRef(false),
    connected = useRef(false);
  const shopRefresh = shop.refresh;
  const update = useRef(updateGroups);
  update.current = updateGroups;
  const merge = useCallback(
    (e: ChatStreamEvent) => {
      if (!active.current) return;
      feed.event(e);
      set(feed.list());
    },
    [feed],
  );
  const history = useCallback(async () => {
    if (pending.current || !active.current) return;
    pending.current = true;
    try {
      const data = await api<{ messages: ChatMessage[] }>(
        "messages?threadId=" + thread,
      );
      if (active.current) {
        data.messages.forEach(feed.put);
        set(feed.list());
      }
    } catch (e) {
      if (active.current) fail(errorText(e));
    } finally {
      pending.current = false;
      if (active.current) load(false);
    }
  }, [thread, feed]);
  useEffect(() => {
    active.current = true;
    void history();
    return () => {
      active.current = false;
      abort.current?.abort();
    };
  }, [history]);
  useRefresh(() => {
    if (feed.prune()) set(feed.list());
    if (!connected.current) void history();
  }, 6000);
  useRefresh(history, 60000);
  useEffect(() => {
    const { key, cluster } = profile.realtime ?? {};
    if (!key || !cluster) return;
    let disconnect: (() => void) | undefined;
    try {
      const Pusher = getPusherConstructor();
      const pusher = new Pusher(key, {
        cluster,
        forceTLS: true,
        channelAuthorization: {
          customHandler: ({ socketId, channelName }, cb) => {
            api<{ auth: string }>(
              "pusher/auth",
              "socket_id=" +
                encodeURIComponent(socketId) +
                "&channel_name=" +
                encodeURIComponent(channelName),
            ).then(
              (result) => cb(null, result),
              (e) => cb(e, null),
            );
          },
        },
      });
      disconnect = () => pusher.disconnect();
      const channel = pusher.subscribe("private-household-" + thread);
      const personal = pusher.subscribe("private-user-" + profile.user.id);
      for (const name of ["group.updated", "group.removed", "group.added"])
        personal.bind(name, () => update.current());
      pusher.connection.bind(
        "state_change",
        ({ current }: { current: string }) => {
          if (current !== "connected") connected.current = false;
        },
      );
      channel.bind("pusher:subscription_succeeded", () => {
        connected.current = true;
        void history();
      });
      channel.bind("member-typing", receive);
      channel.bind("new-message", (message: ChatMessage) => {
        if (message.role === "user") sent(Number(message.sender_id));
        merge({ type: "message", message });
        if (message.role === "assistant") void shopRefresh();
        if (message.role === "system") update.current();
      });
      for (const type of ["start", "chunk", "end", "error"] as const)
        channel.bind(
          "assistant-stream-" + type,
          (msg: AssistantStreamEvent) => {
            merge({ ...msg, type });
            if (type === "end" || type === "error") void history();
          },
        );
      return () => {
        connected.current = false;
        channel.unbind_all();
        personal.unbind_all();
        pusher.disconnect();
      };
    } catch (e) {
      connected.current = false;
      disconnect?.();
      console.warn("Pusher initialization failed; using chat polling", e);
      void history();
    }
  }, [profile, thread, history, merge, shopRefresh, receive, sent]);
  function scroll() {
    list.current?.scrollToOffset({ offset: 0, animated: false });
    showJump(false);
  }
  useEffect(() => {
    if (visible) {
      void history();
      requestAnimationFrame(scroll);
    }
  }, [visible, history]);
  const [reply, setReply] = useState<ChatMessage>();
  const input = useRef<React.ComponentRef<typeof TextInput>>(null);
  useEffect(() => setReply(undefined), [thread]);
  const author = (m: ChatMessage) =>
    m.role === "assistant"
      ? "Nomi"
      : (members.find((p) => p.user_id === Number(m.sender_id))?.name ??
        "Member");
  const mention = draft.match(/(?:^|\s)@([\p{L}\d_-]*)$/u);
  async function send(text: string, recipe?: ChatMessage) {
    if (!text.trim() || abort.current || loading || shop.busy) return;
    const controller = new AbortController();
    abort.current = controller;
    stop();
    const target = recipe ?? reply;
    if (!recipe) {
      write("");
      setReply(undefined);
    }
    sendState(true);
    fail("");
    Keyboard.dismiss();
    scroll();
    let saved = false;
    try {
      await stream(
        text.trim(),
        thread,
        (e) => {
          if (e.type === "message" && e.message.role === "user") saved = true;
          merge(e);
        },
        controller.signal,
        target ? String(target.id) : undefined,
      );
    } catch (e) {
      if (active.current) {
        fail(errorText(e));
        if (!saved && !recipe) {
          write((d) => d || text);
          setReply(reply);
        }
      }
    } finally {
      abort.current = null;
      if (active.current) {
        sendState(false);
        void history();
        void shopRefresh();
      }
    }
  }
  const hasHistory = rows.some((r) => r.role !== "system");
  const recipeId = recipeActionId(rows, shop.user);
  return (
    <View style={s.fill}>
      <View style={s.fill}>
        {loading ? (
          <ActivityIndicator color={c.blue} style={s.fill} />
        ) : (
          <FlatList
            ref={list}
            data={rows.slice().reverse()}
            inverted
            keyExtractor={(m) => m.id}
            keyboardDismissMode="on-drag"
            keyboardShouldPersistTaps="handled"
            onScroll={(e) => showJump(e.nativeEvent.contentOffset.y > 100)}
            scrollEventThrottle={50}
            style={s.fill}
            contentContainerStyle={{
              padding: 14,
              gap: 16,
              flexGrow: 1,
              justifyContent: "flex-end",
            }}
            renderItem={({ item }) => (
              <View>
                {item.metadata?.quote && (
                  <View
                    style={{
                      borderLeftWidth: 3,
                      borderColor: c.blue,
                      padding: 8,
                      backgroundColor: c.lilac,
                      borderRadius: 8,
                      marginBottom: 5,
                    }}
                  >
                    <T bold color={c.blue} size={12}>
                      {item.metadata.quote.author}
                    </T>
                    <Text numberOfLines={2}>{item.metadata.quote.content}</Text>
                  </View>
                )}
                <Bubble shop={shop} go={go} members={members} item={item} />
                {recipeId === item.id && (
                  <Btn
                    small
                    disabled={sending || shop.busy}
                    onPress={() => void send("Add the ingredients", item)}
                  >
                    Add ingredients to cart
                  </Btn>
                )}
                {item.role !== "system" && !item.metadata?.is_streaming && (
                  <Pressable
                    hitSlop={6}
                    accessibilityRole="button"
                    accessibilityLabel={"Reply to " + author(item)}
                    onPress={() => {
                      setReply(item);
                      input.current?.focus();
                    }}
                    style={{
                      alignSelf:
                        Number(item.sender_id) === shop.user
                          ? "flex-end"
                          : "flex-start",
                      padding: 5,
                      flexDirection: "row",
                      gap: 4,
                    }}
                  >
                    <Reply size={15} color={c.sub} />
                    <T size={12} color={c.sub}>
                      Reply
                    </T>
                  </Pressable>
                )}
              </View>
            )}
            ListHeaderComponent={
              <View style={s.stack}>
                {sending && !rows.some((m) => m.metadata?.is_streaming) && (
                  <T color={c.blue} size={14}>
                    Nomi is typing…
                  </T>
                )}
                {!hasHistory && !sending && !error && (
                  <Welcome
                    first={profile.user.name.split(" ")[0]}
                    group={group.name}
                    send={send}
                  />
                )}
                <Checkout shop={shop} go={go} />
                <Claims shop={shop} />
                <Pending shop={shop} go={go} />
              </View>
            }
          />
        )}
        {jump && (
          <View
            style={{
              position: "absolute",
              alignSelf: "center",
              bottom: 2,
              backgroundColor: c.white,
              borderRadius: 24,
              borderColor: c.line,
              borderWidth: 1,
            }}
          >
            <Tool
              label="Jump to latest"
              icon={ArrowDown}
              color={c.blue}
              onPress={scroll}
            />
          </View>
        )}
      </View>
      {!!error && (
        <View style={s.row}>
          <View style={s.fill}>
            <ErrorText message={error} />
          </View>
          <Btn
            small
            tone="plain"
            onPress={() => {
              fail("");
              void history();
            }}
          >
            Refresh
          </Btn>
        </View>
      )}
      {!!label && (
        <View
          accessible
          accessibilityLiveRegion="polite"
          style={{ paddingHorizontal: 22, paddingTop: 5 }}
        >
          <T color={c.blue} size={13}>
            {label}
          </T>
        </View>
      )}
      <View style={{ paddingHorizontal: 13, paddingVertical: 8 }}>
        {reply && (
          <View
            style={[
              s.row,
              {
                padding: 10,
                borderRadius: 12,
                backgroundColor: c.lilac,
                marginBottom: 6,
              },
            ]}
          >
            <View style={s.fill}>
              <T bold color={c.blue} size={13}>
                Replying to {author(reply)}
              </T>
              <Text numberOfLines={2}>{reply.content}</Text>
            </View>
            <Pressable
              accessibilityLabel="Cancel reply"
              hitSlop={10}
              onPress={() => setReply(undefined)}
            >
              <X size={20} color={c.blue} />
            </Pressable>
          </View>
        )}
        {mention && (
          <ScrollView
            keyboardShouldPersistTaps="always"
            style={{ maxHeight: 165 }}
          >
            {["Nomi", ...members.map((m) => m.name)]
              .filter((name) =>
                name.toLowerCase().startsWith(mention[1].toLowerCase()),
              )
              .map((name, i) => (
                <Pressable
                  key={i}
                  style={{ padding: 12 }}
                  onPress={() => {
                    write(
                      draft.slice(0, draft.lastIndexOf("@")) + "@" + name + " ",
                    );
                    input.current?.focus();
                  }}
                >
                  <T bold color={c.blue}>
                    @{name}
                  </T>
                </Pressable>
              ))}
          </ScrollView>
        )}
        <View
          style={[
            s.row,
            {
              padding: 6,
              paddingLeft: 16,
              borderWidth: 1,
              borderColor: "#D4CFDA",
              backgroundColor: c.white,
              borderRadius: 27,
              alignItems: "flex-end",
            },
          ]}
        >
          <TextInput
            ref={input}
            accessibilityLabel="Message"
            autoCapitalize="sentences"
            placeholder={"Message " + group.name + "…"}
            placeholderTextColor={c.sub}
            value={draft}
            onChangeText={(text) => {
              write(text);
              edit(text);
            }}
            onBlur={stop}
            multiline
            submitBehavior="submit"
            returnKeyType="send"
            onSubmitEditing={() => void send(draft)}
            maxLength={10000}
            onContentSizeChange={(e) =>
              grow(
                Math.min(130, Math.max(44, e.nativeEvent.contentSize.height)),
              )
            }
            style={{
              flex: 1,
              height: draft ? height : 44,
              paddingVertical: 11,
              color: c.ink,
              fontFamily: font.text,
              fontSize: 16,
            }}
          />
          <Tool
            label="Send message"
            icon={ArrowUp}
            color={c.white}
            bg={c.blue}
            disabled={!draft.trim() || sending || shop.busy || loading}
            onPress={() => send(draft)}
          />
        </View>
      </View>
    </View>
  );
}
