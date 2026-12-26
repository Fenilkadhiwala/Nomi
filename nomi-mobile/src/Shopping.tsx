import { Groceries } from "./Art";
import { useTheme } from "./ThemeProvider";
import { Owners, PlanPanel } from "./Planning";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  View,
  ActivityIndicator,
  Image,
  Linking,
  ScrollView,
  RefreshControl,
  Keyboard,
} from "react-native";
import { SvgXml } from "react-native-svg";
import {
  ShoppingBag,
  Trash2,
  ArrowRight,
  Search,
  Check,
  Plus,
} from "lucide-react-native";
import { api, illustration } from "./api";
import { canChoose } from "./logic";
import { useRefresh } from "./hooks";
import type { Action, Shop, Tab } from "./models";
import {
  usd,
  split,
  lineWeight,
  blocked,
  type Basket,
} from "./shared/expense.service";
import type { PendingProduct, PendingProductGroup } from "./shared/types";
import {
  Btn,
  Hint,
  Tag,
  Title,
  T,
  Empty,
  Tool,
  Counter,
  Sheet,
  ErrorText,
  Field,
  errorText,
} from "./ui";

export type Controls = ReturnType<typeof useShop>;
export function useShop(group: number, user: number) {
  const [state, set] = useState<Shop>(),
    [busy, working] = useState(false),
    [error, fail] = useState("");
  const guard = useRef(false),
    revision = useRef(0),
    active = useRef(false);
  const refresh = useCallback(async () => {
    if (!active.current || guard.current) return;
    const n = ++revision.current;
    try {
      const data = await api<Shop>("shopping", {
        group,
        action: { kind: "view" },
      });
      if (n === revision.current) set(data);
    } catch (e) {
      if (n === revision.current) fail(errorText(e));
    }
  }, [group]);
  useEffect(() => {
    active.current = true;
    void refresh();
    return () => {
      revision.current++;
      active.current = false;
    };
  }, [refresh]);
  useRefresh(refresh, 20000);
  async function pay(order: number) {
    const { url } = await api<{ url?: string }>("shopping/stripe", {
      group,
      order,
    });
    if (url && active.current) {
      if (!/^https:\/\/checkout\.stripe\.com\//i.test(url))
        throw Error("Couldn’t verify the payment link.");
      await Linking.openURL(url);
    }
  }
  async function run(action: Action) {
    if (!active.current || guard.current) return false;
    guard.current = true;
    revision.current++;
    working(true);
    fail("");
    let reload = false;
    try {
      if (action.kind === "stripe") {
        await pay(action.order);
        reload = true;
      } else {
        const data = await api<Shop>("shopping", { group, action });
        if (!active.current) return false;
        set(data);
        if (action.kind === "checkout" && action.method === "stripe_test") {
          const order = data.orders.find(
            (o) => o.basket.cartId === state?.basket.cartId,
          );
          if (order) await pay(order.id);
        }
      }
      return true;
    } catch (e) {
      fail(errorText(e));
      reload = true;
      return false;
    } finally {
      guard.current = false;
      working(false);
      if (reload) void refresh();
    }
  }
  return {
    group,
    user,
    state,
    busy,
    run,
    refresh,
    error,
    dismiss: () => fail(""),
  };
}
export function Thumbnail({
  id,
  url,
  size = 54,
}: {
  id: number;
  url?: string | null;
  size?: number;
}) {
  const { c } = useTheme();

  const [bad, setBad] = useState(""),
    [art, setArt] = useState("");
  const photo = url?.startsWith("https://") && bad !== url ? url : null;
  useEffect(() => {
    if (photo) return;
    const controller = new AbortController();
    setArt("");
    illustration(id, controller.signal)
      .then((xml) => {
        if (!controller.signal.aborted) setArt(xml);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [id, photo]);
  return (
    <View
      style={{
        height: size,
        width: size,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: c.surface,
        borderRadius: 12,
        overflow: "hidden",
      }}
    >
      {photo ? (
        <Image
          source={{ uri: photo }}
          style={{ width: size, height: size }}
          resizeMode="contain"
          onError={() => setBad(photo)}
        />
      ) : art ? (
        <SvgXml xml={art} height={size} width={size} />
      ) : (
        <ShoppingBag size={21} color={c.sub} />
      )}
    </View>
  );
}
function Product({
  item: p,
  shop,
  choice,
  search,
  onPick,
  editable,
}: {
  item: PendingProduct;
  shop: Controls;
  choice?: PendingProductGroup;
  search?: string;
  onPick: () => void;
  editable: boolean;
}) {
  const { s } = useTheme();

  const [qty, change] = useState(choice?.quantity ?? 1),
    [added, setAdded] = useState(0);
  const name = [p.brand, p.name].filter(Boolean).join(" ");
  async function add() {
    const ok = await shop.run({
      kind: "add",
      product: p.id,
      unit: p.price_cents,
      quantity: qty,
      search,
      choice: choice
        ? { message: Number(choice.sourceMessageId), index: choice.itemIndex }
        : undefined,
    });
    if (ok) {
      setAdded(qty);
      onPick();
    }
  }
  return (
    <View style={s.stack}>
      <View style={s.row}>
        <Thumbnail id={p.id} url={p.image_url} />
        <View style={s.fill}>
          <T bold>{name}</T>
          <Hint>
            {[p.pack_size, usd(p.price_cents)].filter(Boolean).join(" · ")}
          </Hint>
        </View>
      </View>
      {editable && (
        <View style={[s.wrap, { justifyContent: "space-between" }]}>
          <Counter
            name={name}
            value={qty}
            onChange={change}
            disabled={shop.busy}
          />
          <Btn small icon={Plus} disabled={shop.busy} onPress={add}>
            {"Add · " + usd(qty * p.price_cents)}
          </Btn>
        </View>
      )}
      {!!added && !choice && <Hint>{added} added to cart</Hint>}
    </View>
  );
}
export function Choices({
  choice,
  shop,
}: {
  choice: PendingProductGroup;
  shop: Controls;
}) {
  const { c, s } = useTheme();

  const [pick, set] = useState<number>();
  const chosen = choice.selectedProductId ?? pick,
    editable = canChoose(choice, shop.user) && !chosen;
  return (
    <View style={s.card}>
      <View style={s.between}>
        <T bold color={c.ink} style={{ textTransform: "capitalize", flex: 1 }}>
          {choice.itemHint}
        </T>
        {chosen ? (
          <View style={s.row}>
            <Check size={15} color={c.blue} />
            <Tag>Added</Tag>
          </View>
        ) : (
          !editable && (
            <Hint>
              {choice.requestedByUserId === shop.user ? "Expired" : "View only"}
            </Hint>
          )
        )}
      </View>
      {choice.limits && (
        <Hint>
          {choice.limits.rule} ·{" "}
          {choice.limits.cap === undefined
            ? "Limit at listed price"
            : "Maximum " + usd(choice.limits.cap) + " each"}
        </Hint>
      )}
      {choice.products
        .filter((p) => !chosen || chosen === p.id)
        .map((p) => (
          <View key={p.id} style={s.stack}>
            <View style={s.rule} />
            <Product
              item={p}
              shop={shop}
              choice={choice}
              editable={editable}
              onPick={() => set(p.id)}
            />
          </View>
        ))}
    </View>
  );
}
export function Amount({
  name,
  value,
  strong = false,
}: {
  name: string;
  value: number;
  strong?: boolean;
}) {
  const { c, s } = useTheme();

  return (
    <View style={s.between}>
      <T style={s.fill} bold={strong}>
        {name}
      </T>
      <T
        bold
        color={strong ? c.blue : c.ink}
        size={strong ? 18 : 15}
        style={{ fontVariant: ["tabular-nums"] }}
      >
        {usd(value)}
      </T>
    </View>
  );
}
export function BasketPreview({
  basket,
  review = false,
  fee = 0,
}: {
  basket: Basket;
  review?: boolean;
  fee?: number;
}) {
  const { c, s } = useTheme();

  let summary;
  if (review) {
    try {
      summary = split(basket, fee);
    } catch {
      return (
        <ErrorText message="Check the items and group membership before continuing." />
      );
    }
  }
  return (
    <View style={s.stack}>
      {basket.lines.map((l) => (
        <View key={l.id} style={s.row}>
          <Thumbnail id={l.productId} url={l.imageUrl} size={42} />
          <View style={s.fill}>
            <T bold size={14}>
              {l.name}
            </T>
            <Hint>
              {l.delivery?.quantity ?? l.quantity} × {usd(l.unit)}
            </Hint>
            {review && (
              <T size={12} color={c.blue}>
                {basket.members
                  .filter((m) => lineWeight(l, m.id) > 0)
                  .map((m) => m.name)
                  .join(", ")}
              </T>
            )}
          </View>
          <T bold>{usd(l.actualCents ?? l.unit * l.quantity)}</T>
        </View>
      ))}
      {!!fee && <Amount name="Fees and taxes" value={fee} />}
      <View style={s.rule} />
      {summary && (
        <>
          <Tag>Shares</Tag>
          {summary.shares.map((m) => (
            <Amount key={m.id} name={m.name} value={m.cents} />
          ))}
        </>
      )}
      <Amount
        strong
        name={review ? "Total" : "Subtotal"}
        value={
          summary?.total ??
          basket.lines.reduce((a, l) => a + l.quantity * l.unit, 0)
        }
      />
    </View>
  );
}
export function Catalog({
  shop,
  close,
}: {
  shop: Controls;
  close: () => void;
}) {
  const { s } = useTheme();

  const [query, setQuery] = useState(""),
    [result, setResult] = useState<{
      query: string;
      items: PendingProduct[];
    }>(),
    [busy, setBusy] = useState(false),
    [error, fail] = useState("");
  async function search() {
    if (!query.trim() || busy) return;
    Keyboard.dismiss();
    setBusy(true);
    fail("");
    try {
      const items = await api<PendingProduct[]>("shopping", {
        group: shop.group,
        action: { kind: "search", query: query.trim() },
      });
      setResult({ query, items });
    } catch (e) {
      fail(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet title="Find groceries" close={close}>
      <Field
        label="Search the catalog"
        autoFocus
        placeholder="Product or brand"
        maxLength={160}
        value={query}
        onChangeText={setQuery}
        returnKeyType="search"
        onSubmitEditing={search}
      />
      <Btn busy={busy} icon={Search} onPress={search} disabled={!query.trim()}>
        Search
      </Btn>
      <ErrorText message={error || shop.error} />
      {result && !result.items.length && (
        <Hint>No matches for “{result.query}”.</Hint>
      )}
      {result?.items.map((p) => (
        <View key={result.query + p.id} style={s.card}>
          <Product
            shop={shop}
            item={p}
            search={result.query}
            onPick={() => {}}
            editable
          />
        </View>
      ))}
    </Sheet>
  );
}
export function Cart({ shop, go }: { shop: Controls; go: (t: Tab) => void }) {
  const { c, s } = useTheme();

  const [panel, open] = useState<"clear" | "search">();
  const { state, busy, refresh, run, user } = shop;
  if (!state) return <ActivityIndicator color={c.blue} />;
  const { basket, version } = state;
  const frozen = !!basket.deadline && basket.deadline.cutoff <= Date.now();
  const total = basket.lines.reduce((a, l) => a + l.unit * l.quantity, 0);
  return (
    <View style={s.fill}>
      <ScrollView
        refreshControl={
          <RefreshControl refreshing={false} onRefresh={refresh} />
        }
        contentContainerStyle={s.page}
      >
        <View style={s.between}>
          <Title>Group cart</Title>
          <Tool
            icon={Search}
            label="Find groceries"
            onPress={() => open("search")}
            bg={c.tint}
            color={c.blue}
          />
        </View>

        {!basket.lines.length ? (
          <>
            <Groceries height={118} />
            <Empty
              icon={ShoppingBag}
              title="Your cart is empty"
              copy="Add groceries in chat or browse the catalog."
            />
            <Btn onPress={() => go("Chat")}>Back to chat</Btn>
            <Btn tone="plain" onPress={() => open("search")}>
              Browse catalog
            </Btn>
          </>
        ) : (
          <>
            {basket.lines.map((l) => {
              const edit = (quantity: number) =>
                run({ kind: "edit", version, line: l.id, quantity });
              return (
                <View key={l.id} style={s.card}>
                  <View style={s.row}>
                    <Thumbnail size={68} id={l.productId} url={l.imageUrl} />
                    <View style={s.fill}>
                      <T bold size={16}>
                        {l.name}
                      </T>
                      <Hint>{usd(l.unit)} each</Hint>
                    </View>
                    <T bold>{usd(l.unit * l.quantity)}</T>
                  </View>
                  <View style={s.between}>
                    <Counter
                      name={l.name}
                      value={l.quantity}
                      disabled={
                        busy || frozen || l.owner !== user || !!l.consent?.quote
                      }
                      onChange={edit}
                    />
                    {(l.owner === user ||
                      (l.shared && !l.memberIds) ||
                      !basket.members.some((m) => m.id === l.owner)) && (
                      <Tool
                        label={"Remove " + l.name}
                        icon={Trash2}
                        color={c.red}
                        disabled={busy || frozen}
                        onPress={() => edit(0)}
                      />
                    )}
                  </View>
                  <Owners
                    key={version}
                    shop={shop}
                    line={l}
                    disabled={busy || frozen || !!l.consent?.quote}
                  />
                </View>
              );
            })}
            <PlanPanel shop={shop} />
            <Btn
              tone="danger"
              small
              disabled={busy || frozen}
              onPress={() => open("clear")}
            >
              Clear cart
            </Btn>
          </>
        )}
      </ScrollView>
      {!!basket.lines.length && (
        <View
          style={[
            s.between,
            {
              padding: 15,
              backgroundColor: c.surface,
              borderTopWidth: 1,
              borderColor: c.line,
            },
          ]}
        >
          <View>
            <Hint>Subtotal</Hint>
            <T bold size={21}>
              {usd(total)}
            </T>
          </View>
          <Btn
            busy={busy}
            icon={ArrowRight}
            disabled={blocked(basket) || basket.lines.some((l) => l.pending)}
            onPress={async () => {
              if (state.review || (await run({ kind: "review", version })))
                go("Chat");
            }}
          >
            {state.review ? "View review" : "Review order"}
          </Btn>
        </View>
      )}
      {panel === "search" && (
        <Catalog shop={shop} close={() => open(undefined)} />
      )}
      {panel === "clear" && (
        <Sheet title="Clear group cart?" close={() => open(undefined)}>
          <T>All items will be removed for everyone in this group.</T>
          <Btn
            tone="danger"
            busy={busy}
            onPress={async () => {
              await run({ kind: "clear", version });
              open(undefined);
            }}
          >
            Clear cart
          </Btn>
          <Btn tone="plain" onPress={() => open(undefined)}>
            Keep items
          </Btn>
        </Sheet>
      )}
    </View>
  );
}
