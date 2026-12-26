import { useTheme } from "./ThemeProvider";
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
} from "react-native";
import {
  ArrowUp,
  Reply,
  X,
  ArrowDown,
  Copy,
  Check,
  Plus,
  Ellipsis,
} from "lucide-react-native";
import * as Clipboard from "expo-clipboard";
import { marked, type Token } from "marked";
import PusherModule from "pusher-js/react-native";
import { api, stream } from "./api";
import { timeline, choicesFor, recipeActionId } from "./logic";
import { useRefresh } from "./hooks";
import { BuddyFace, NomiFace } from "./Art";
import { Dictation } from "./Dictation";
import { Ideas, MealIdeas } from "./Ideas";
import {
  Catalog,
  Choices,
  BasketPreview,
  Amount,
  type Controls,
} from "./Shopping";
import { Checkout, Pending, Claims } from "./Orders";
import { T, Tag, Hint, Tool, Btn, ErrorText, errorText, Sheet } from "./ui";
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
  ideas: boolean;
};
function rich(tokens: Token[]): ReactNode {
  return tokens.map((t, i) => {
    if (t.type === "space" || t.type === "br") return "\n";
    if (t.type === "list")
      return t.items.map((item: Token, j: number) => (
        <Text key={j}>
          {j || i ? "\n" : ""}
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
            ? { fontWeight: "600" }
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
  const { s } = useTheme();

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
  actions,
}: {
  item: ChatMessage;
  shop: Controls;
  members: Person[];
  go: Props["go"];
  actions: () => void;
}) {
  const { c, s } = useTheme();

  const meta = m.metadata;
  if (m.role === "system")
    return (
      <T color={c.sub} size={12} style={{ textAlign: "center" }}>
        {m.content}
      </T>
    );
  const assistant = m.role === "assistant";
  const own = !assistant && Number(m.sender_id) === shop.user;
  const peer = !own && !assistant;
  const person = peer
    ? members.find((p) => p.user_id === Number(m.sender_id))
    : undefined;
  const choices = assistant ? choicesFor(m, shop.group) : undefined;
  const hasCard =
    assistant && !!(choices?.length || meta?.shareCard || meta?.cartSnapshot);
  const caption = !assistant
    ? m.content
    : (meta?.cartSnapshot || meta?.shareCard) &&
        /^\$[\d,]+\.\d{2}$/.test(m.content)
      ? ""
      : choiceCaption(m.content, choices);
  const color = own ? c.onOutgoing : c.ink;
  return (
    <View style={{ gap: 6, alignItems: own ? "flex-end" : "flex-start" }}>
      {(peer || assistant) && (
        <View style={[s.row, { gap: 6, marginLeft: 4 }]}>
          {assistant ? (
            <NomiFace size={25} />
          ) : (
            <BuddyFace size={23} config={person?.buddy_config} />
          )}
          <T bold size={13} color={c.sub}>
            {assistant ? "Nomi" : (person?.name ?? "Member")}
          </T>
        </View>
      )}
      {(!!caption || meta?.quote) && (
        <Pressable
          disabled={meta?.is_streaming}
          onPress={actions}
          onLongPress={actions}
          accessibilityRole="button"
          accessibilityHint="Show message time, reply or copy"
          style={({ pressed }) => ({
            maxWidth: own ? "86%" : "94%",
            backgroundColor: own ? c.outgoing : c.incoming,
            borderRadius: 22,
            borderBottomRightRadius: own ? 6 : 22,
            borderBottomLeftRadius: own ? 22 : 6,
            paddingVertical: 10,
            paddingHorizontal: 15,
            gap: 7,
            opacity: pressed ? 0.75 : 1,
          })}
        >
          {meta?.quote && (
            <View
              style={{
                borderLeftWidth: 2,
                borderColor: color,
                paddingLeft: 9,
                opacity: 0.85,
              }}
            >
              <T size={13} bold color={color}>
                {meta.quote.author}
              </T>
              <T size={14} lines={2} color={color}>
                {meta.quote.content.replace(/\*\*/g, "")}
              </T>
            </View>
          )}
          {assistant ? (
            <Markdown content={caption} />
          ) : (
            <T color={color}>{caption}</T>
          )}
        </Pressable>
      )}
      {hasCard && (
        <View style={{ width: "100%", gap: 9 }}>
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
          {!caption && !meta?.is_streaming && (
            <Tool icon={Ellipsis} label="Message actions" onPress={actions} />
          )}
        </View>
      )}
    </View>
  );
}

function MessageActions({
  item,
  author,
  reply,
  close,
}: {
  item: ChatMessage;
  author: string;
  reply: () => void;
  close: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [error, fail] = useState("");
  return (
    <Sheet title={author} close={close}>
      {item.created_at && (
        <Hint>{new Date(item.created_at).toLocaleString()}</Hint>
      )}
      {!!item.content && <T lines={4}>{item.content}</T>}
      <Btn icon={Reply} onPress={reply}>
        Reply
      </Btn>
      {!!item.content && (
        <Btn
          icon={copied ? Check : Copy}
          tone="soft"
          onPress={async () => {
            try {
              if (!(await Clipboard.setStringAsync(item.content)))
                throw Error();
              setCopied(true);
              fail("");
            } catch {
              fail("Couldn’t copy the message.");
            }
          }}
        >
          {copied ? "Copied" : "Copy"}
        </Btn>
      )}
      <ErrorText message={error} />
    </Sheet>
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
  ideas,
}: Props) {
  const { c, s, scheme } = useTheme();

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
  const [selected, select] = useState<ChatMessage>();
  const [catalog, showCatalog] = useState(false);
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
  function selectIdea(prompt: string) {
    go("Chat");
    write((current) =>
      current.trim() ? current.trimEnd() + "\n" + prompt : prompt,
    );
    requestAnimationFrame(() => input.current?.focus());
  }
  if (ideas) return <Ideas group={group.name} choose={selectIdea} />;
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
              paddingHorizontal: 16,
              paddingTop: 10,
              paddingBottom: 6,
              gap: 10,
              flexGrow: 1,
              justifyContent: "flex-end",
            }}
            renderItem={({ item }) => (
              <View style={{ gap: 8 }}>
                <Bubble
                  shop={shop}
                  go={go}
                  members={members}
                  item={item}
                  actions={() => select(item)}
                />
                {recipeId === item.id && (
                  <Btn
                    small
                    disabled={sending || shop.busy}
                    onPress={() => void send("Add the ingredients", item)}
                  >
                    Add ingredients to cart
                  </Btn>
                )}
              </View>
            )}
            ListHeaderComponent={
              <View style={s.stack}>
                {sending && !rows.some((m) => m.metadata?.is_streaming) && (
                  <View
                    accessible
                    accessibilityLiveRegion="polite"
                    accessibilityLabel="Nomi is typing"
                    style={[
                      s.row,
                      {
                        gap: 4,
                        alignSelf: "flex-start",
                        borderRadius: 22,
                        backgroundColor: c.incoming,
                        paddingHorizontal: 16,
                        paddingVertical: 16,
                      },
                    ]}
                  >
                    {[0.48, 1, 0.48].map((opacity, i) => (
                      <View
                        key={i}
                        style={{
                          width: 7,
                          height: 7,
                          borderRadius: 4,
                          backgroundColor: c.sub,
                          opacity,
                        }}
                      />
                    ))}
                  </View>
                )}
                {!hasHistory && !sending && !error && (
                  <View style={{ gap: 14, paddingTop: 18 }}>
                    <MealIdeas group={group.name} choose={selectIdea} />
                  </View>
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
              backgroundColor: c.action,
              borderRadius: 24,
            }}
          >
            <Tool
              label="Jump to latest"
              icon={ArrowDown}
              color={c.onAction}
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
      <View style={{ paddingHorizontal: 16, paddingTop: 6, paddingBottom: 6 }}>
        {reply && (
          <View
            style={[
              s.row,
              {
                padding: 10,
                borderRadius: 12,
                backgroundColor: c.tint,
                marginBottom: 6,
              },
            ]}
          >
            <View style={s.fill}>
              <T bold color={c.blue} size={13}>
                Replying to {author(reply)}
              </T>
              <T size={14} lines={2}>
                {reply.content}
              </T>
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
            s.floating,
            {
              gap: 0,
              borderRadius: 26,
              paddingHorizontal: 2,
              paddingVertical: 2,
              alignItems: "flex-end",
              borderWidth: 0.5,
              borderColor: c.line,
            },
          ]}
        >
          <Tool
            icon={Plus}
            label="Find groceries"
            onPress={() => {
              Keyboard.dismiss();
              showCatalog(true);
            }}
          />
          <TextInput
            ref={input}
            accessibilityLabel="Message"
            autoCapitalize="sentences"
            keyboardAppearance={scheme}
            placeholder="Message"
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
              paddingHorizontal: 3,
              fontSize: 16,
            }}
          />
          {draft.trim() ? (
            <View style={{ padding: 4 }}>
              <Tool
                label="Send message"
                icon={ArrowUp}
                size={36}
                color={c.onOutgoing}
                bg={c.outgoing}
                disabled={sending || shop.busy || loading}
                onPress={() => send(draft)}
              />
            </View>
          ) : (
            visible &&
            !sending && (
              <Dictation
                insert={(text) => {
                  write(text);
                  requestAnimationFrame(() => input.current?.focus());
                }}
                mention={() => {
                  write("@");
                  input.current?.focus();
                }}
              />
            )
          )}
        </View>
      </View>
      {visible && catalog && (
        <Catalog shop={shop} close={() => showCatalog(false)} />
      )}
      {visible && selected && (
        <MessageActions
          item={selected}
          author={
            selected.role === "user" && Number(selected.sender_id) === shop.user
              ? "You"
              : author(selected)
          }
          close={() => select(undefined)}
          reply={() => {
            setReply(selected);
            select(undefined);
            requestAnimationFrame(() => input.current?.focus());
          }}
        />
      )}
    </View>
  );
}
