"use client";
import { useCallback, useEffect, useState } from "react";
import {
  Button,
  Image,
  Stack,
  Text,
  Group,
  Paper,
  TextInput,
  Alert,
  Loader,
  Badge,
  Divider,
} from "@mantine/core";
import { ConfirmButton } from "./ConfirmButton";
import styles from "./dashboard/ShoppingChat.module.css";
import { GREEN } from "@/src/utils/constants";
import type {
  PendingProduct,
  PendingProductGroup,
} from "@/src/lib/graph/state";
import type { Action, ShoppingState } from "@/src/services/order.service";
import {
  split,
  usd,
  outstanding,
  type Basket,
  type Receipt,
} from "@/src/services/expense.service";

export type Panel = "Cart" | "Orders" | "Expenses";
export async function request<T>(
  group: number,
  action: Action | { kind: "search"; query: string },
): Promise<T> {
  const response = await fetch("/api/shopping", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ group, action }),
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.error || "Shopping unavailable.");
  return result;
}
function Thumbnail({ id, url }: { id: number; url?: string | null }) {
  const fallback = "/api/product-image/" + id;
  return (
    <Image
      className={styles.thumbnail}
      alt=""
      loading="lazy"
      referrerPolicy="no-referrer"
      src={url && /^(https:\/\/|\/(?!\/))/.test(url) ? url : fallback}
      fallbackSrc={fallback}
    />
  );
}
function QuantityStepper({
  name,
  value,
  busy,
  onChange,
}: {
  name: string;
  value: number;
  busy: boolean;
  onChange: (next: number) => void;
}) {
  return (
    <div
      className={styles.stepper}
      role="group"
      aria-label={`Quantity for ${name}`}
    >
      <button
        type="button"
        aria-label={`Decrease ${name}`}
        disabled={busy || value <= 1}
        onClick={() => onChange(value - 1)}
      >
        −
      </button>
      <output>{value}</output>
      <button
        type="button"
        aria-label={`Increase ${name}`}
        disabled={busy || value >= 999}
        onClick={() => onChange(value + 1)}
      >
        +
      </button>
    </div>
  );
}
function Products({
  group,
  products,
  readOnly = false,
  choice,
  search,
  quantity: initialQuantity,
  onAdded,
}: {
  group: number;
  products: PendingProduct[];
  readOnly?: boolean;
  choice?: PendingProductGroup;
  search?: string;
  quantity: number;
  onAdded?: (state: ShoppingState) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<number>();
  const selected = choice?.selectedProductId ?? picked;
  const [notice, setNotice] = useState("");
  const [quantities, setQuantities] = useState<Record<number, number>>({});
  async function add(p: PendingProduct, quantity: number) {
    setBusy(true);
    try {
      const next = await request<ShoppingState>(group, {
        kind: "add",
        product: p.id,
        search,
        choice: choice?.sourceMessageId
          ? { message: Number(choice.sourceMessageId), index: choice.itemIndex }
          : undefined,
        unit: p.price_cents,
        quantity,
      });
      if (choice) setPicked(p.id);
      setNotice(`Added ${quantity} × ${p.name} to your cart.`);
      onAdded?.(next);
    } catch (e) {
      setNotice(
        e instanceof Error ? e.message : "Check the cart before retrying.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {products
        .filter((p) => !selected || p.id === selected)
        .map((p) => {
          const quantity = quantities[p.id] ?? initialQuantity;
          const label = [p.brand, p.name, p.pack_size]
            .filter(Boolean)
            .join(" ");
          return (
            <div key={p.id} className={styles.row}>
              <Thumbnail id={p.id} url={p.image_url} />
              <div className={styles.details}>
                {p.brand &&
                  !p.name.toLowerCase().startsWith(p.brand.toLowerCase()) && (
                    <div className={styles.brand}>{p.brand}</div>
                  )}
                <div className={styles.name}>{p.name}</div>
                <div className={styles.cost}>
                  <strong>{usd(p.price_cents)}</strong>
                  {p.pack_size && <span>{p.pack_size}</span>}
                </div>
              </div>
              {selected ? (
                <Badge color="teal">Added</Badge>
              ) : (
                !readOnly && (
                  <div className={styles.productActions}>
                    <QuantityStepper
                      name={label}
                      value={quantity}
                      busy={busy}
                      onChange={(next) =>
                        setQuantities((prev) => ({ ...prev, [p.id]: next }))
                      }
                    />
                    <button
                      type="button"
                      aria-label={`Add ${quantity} × ${label} for ${usd(quantity * p.price_cents)}`}
                      className={styles.add}
                      disabled={busy}
                      onClick={() => void add(p, quantity)}
                    >
                      Add · {usd(quantity * p.price_cents)}
                    </button>
                  </div>
                )
              )}
            </div>
          );
        })}
      {notice && (
        <div className={styles.notice} role="status">
          {notice}
        </div>
      )}
    </>
  );
}
function grocerySymbol(label: string) {
  const icons: Record<string, string> = {
    bread: "🍞",
    butter: "🧈",
    milk: "🥛",
    eggs: "🥚",
    egg: "🥚",
    rice: "🍚",
    apples: "🍎",
    bananas: "🍌",
    cheese: "🧀",
    tomatoes: "🍅",
    onions: "🧅",
  };
  return (
    label
      .toLowerCase()
      .split(" ")
      .map((w) => icons[w])
      .find((v) => typeof v === "string") ?? "🛒"
  );
}
export function ChatChoices({
  group,
  user,
  choices,
}: {
  group: number;
  user: number;
  choices?: PendingProductGroup[];
}) {
  return choices
    ?.filter((c) => c.groupId === group)
    .map((c) => (
      <section
        key={String(c.sourceMessageId) + "-" + c.itemIndex}
        className={styles.card}
      >
        <h3 className={styles.heading}>
          <span aria-hidden="true" className={styles.symbol}>
            {grocerySymbol(c.itemHint)}
          </span>
          {c.itemHint.charAt(0).toUpperCase() + c.itemHint.slice(1)}
          {c.shared && (
            <small>
              {c.memberIds ? c.memberIds.length + " people" : "Everyone"}
            </small>
          )}
        </h3>
        <div className={styles.rows}>
          <Products
            group={group}
            choice={c}
            products={c.products}
            quantity={c.quantity}
            readOnly={
              c.requestedByUserId !== user ||
              !c.sourceMessageId ||
              Date.parse(c.expiresAt ?? "") <= Date.now()
            }
          />
        </div>
      </section>
    ));
}
function Catalog({
  group,
  onAdded,
}: {
  group: number;
  onAdded: (state: ShoppingState) => void;
}) {
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<PendingProduct[]>([]);
  const [message, setMessage] = useState("");
  const [searched, setSearched] = useState("");
  async function search() {
    setMessage("Searching…");
    setItems([]);
    try {
      const results = await request<PendingProduct[]>(group, {
        kind: "search",
        query,
      });
      setItems(results);
      setSearched(query);
      setMessage(
        results.length ? "" : "No matches. Try a shorter product name.",
      );
    } catch {
      setMessage("Search unavailable. Try again.");
    }
  }
  return (
    <Stack gap="xs">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void search();
        }}
      >
        <Group gap="xs" wrap="nowrap">
          <TextInput
            flex={1}
            aria-label="Search groceries"
            placeholder="Milk, eggs, bread…"
            size="md"
            value={query}
            maxLength={160}
            onChange={(e) => setQuery(e.target.value)}
          />
          <Button
            type="submit"
            color={GREEN}
            h={44}
            disabled={!query.trim() || message === "Searching…"}
          >
            Search
          </Button>
        </Group>
      </form>
      {message && (
        <Text role="status" size="sm">
          {message}
        </Text>
      )}
      <Products
        key={searched}
        search={searched}
        products={items}
        quantity={1}
        group={group}
        onAdded={onAdded}
      />
    </Stack>
  );
}
export function Breakdown({
  basket,
  fee = 0,
}: {
  basket: Basket;
  fee?: number;
}) {
  const { total, shares } = split(basket, fee);
  return (
    <Paper bg="#EFF5F0" radius="md" p="md">
      <Stack gap={6}>
        {shares.map((s) => (
          <Group key={s.id} justify="space-between">
            <Text size="sm">{s.name}</Text>
            <Text size="sm">{usd(s.cents)}</Text>
          </Group>
        ))}
        <Divider />
        <Group justify="space-between">
          <Text fw={700}>Total</Text>
          <Text fw={700}>{usd(total)}</Text>
        </Group>
        {fee > 0 && (
          <Text size="xs">
            Includes {usd(fee)} in tax and fees, divided evenly among
            participants.
          </Text>
        )}
      </Stack>
    </Paper>
  );
}
type Run = (action: Action) => Promise<void>;
export function OrderCard({
  order: o,
  user,
  run,
  busy,
}: {
  order: Receipt;
  user: number;
  run: Run;
  busy: boolean;
}) {
  const [prices, setPrices] = useState(() =>
    o.basket.lines.map((l) => ((l.unit * l.quantity) / 100).toFixed(2)),
  );
  const editing =
    user === o.payer && o.status === "placed" && o.mode !== "stripe_test";
  const totals = prices.map((v) => Math.round(Number(v) * 100));
  const validPrices =
    prices.every(
      (v, i) => /^\d+(\.\d{1,2})?$/.test(v) && totals[i] <= 100000000,
    ) && totals.reduce((sum, v) => sum + v, 0) <= 2000000000;
  const preview =
    editing && validPrices
      ? {
          ...o.basket,
          lines: o.basket.lines.map((l, i) => ({
            ...l,
            actualCents: totals[i],
          })),
        }
      : o.basket;
  const [fees, setFees] = useState("");

  const fee = Math.round(Number(fees) * 100);
  const valid =
    validPrices &&
    totals.some((n) => n > 0) &&
    (!fees || (/^\d+(\.\d{1,2})?$/.test(fees) && fee <= 1000000));
  const payer = o.basket.members.find((m) => m.id === o.payer)!;
  const due = outstanding(o);
  return (
    <Paper withBorder p="md" radius="md">
      <Stack gap="sm">
        <Group justify="space-between">
          <Text fw={700}>Order #{o.id}</Text>
          <Badge
            color={
              o.status === "cancelled"
                ? "gray"
                : o.status === "placed"
                  ? "orange"
                  : "teal"
            }
          >
            {o.status}
          </Badge>
        </Group>
        <Text size="sm">
          {new Date(o.created).toLocaleDateString()} · Requested by{" "}
          {
            o.basket.members.find((m) => m.id === (o.orderedBy ?? o.payer))
              ?.name
          }{" "}
          · Payer {payer.name}
        </Text>
        {o.mode === "stripe_test" && (
          <Badge color="orange">Stripe test · No real charge</Badge>
        )}
        {o.mode === "stripe_test" &&
          o.status === "placed" &&
          user === o.payer && (
            <Text size="sm">
              Complete test payment in the private chat card.
            </Text>
          )}
        {editing && (
          <Text size="sm">
            Check each line total against your receipt. Enter 0 for items that
            were unavailable.
          </Text>
        )}
        {o.basket.lines.map((l, i) => (
          <div key={l.id} className={styles.receiptLine}>
            <Thumbnail id={l.productId} url={l.imageUrl} />
            <div>
              <Text size="sm">
                {l.quantity} × {l.name} ·{" "}
                {usd(l.actualCents ?? l.unit * l.quantity)}
              </Text>
              <Text size="xs" c="dimmed">
                {o.basket.members.find((m) => m.id === l.owner)?.name}
                {l.shared ? " · " + splitLabel(o.basket, l) : ""}
              </Text>
              {editing && (
                <TextInput
                  aria-label={l.name + " receipt total"}
                  inputMode="decimal"
                  leftSection="$"
                  value={prices[i]}
                  onChange={(e) =>
                    setPrices(
                      prices.map((v, j) => (i === j ? e.target.value : v)),
                    )
                  }
                />
              )}
            </div>
          </div>
        ))}
        {editing && (
          <TextInput
            label="Tax, tip and fees ($)"
            placeholder="0.00"
            inputMode="decimal"
            value={fees}
            onChange={(e) => setFees(e.target.value)}
            error={
              !valid &&
              "Enter valid totals and fees. At least one item must have a price."
            }
          />
        )}
        <Breakdown
          basket={preview}
          fee={o.status === "placed" && valid ? fee : o.fee}
        />
        {editing && (
          <>
            <Text size="sm">
              Buy these items separately. Confirm only if you paid this total.
              You’ll choose separately whether to add this to Expenses.
            </Text>
            <ConfirmButton
              disabled={busy || !valid}
              color={GREEN}
              heading="Record payment?"
              description={
                valid
                  ? `Confirm you paid ${usd(split(preview, fee).total)} for order #${o.id}. This records the payment only. Expenses will stay unchanged.`
                  : ""
              }
              confirmLabel="Record payment"
              onConfirm={() =>
                void run({ kind: "paid", order: o.id, fee, totals })
              }
            >
              I paid {valid ? usd(split(preview, fee).total) : ""}
            </ConfirmButton>
            <ConfirmButton
              disabled={busy}
              color="red"
              variant="subtle"
              heading={`Cancel order #${o.id}?`}
              description="This cancels the order in Nomi. The items will stay in your order history."
              confirmLabel="Cancel order"
              dismissLabel="Keep order"
              destructive
              onConfirm={() => void run({ kind: "cancel", order: o.id })}
            >
              Cancel order
            </ConfirmButton>
          </>
        )}
        {o.status === "paid" &&
          o.mode !== "stripe_test" &&
          (!o.expensePosted ? (
            <Stack gap="xs">
              <Text size="sm" fw={600}>
                Proposed split · Not in Expenses
              </Text>
              {o.payer === user ? (
                <>
                  <Text size="sm">
                    Add this split to Expenses for everyone listed above?
                  </Text>
                  <Button
                    color={GREEN}
                    disabled={busy}
                    onClick={() => run({ kind: "confirm_split", order: o.id })}
                  >
                    Add to Expenses
                  </Button>
                </>
              ) : (
                <Text size="sm">Only {payer.name} can approve this split.</Text>
              )}
            </Stack>
          ) : due.length ? (
            <>
              <Text fw={600} size="sm">
                Outstanding repayments
              </Text>
              {due.map((s) => (
                <Group key={s.id} justify="space-between">
                  <Text size="sm">
                    {s.name} owes {usd(s.cents)}
                  </Text>
                  {o.payer === user && (
                    <ConfirmButton
                      color={GREEN}
                      variant="light"
                      disabled={busy}
                      heading="Confirm repayment?"
                      description={`Confirm you received ${usd(s.cents)} from ${s.name} for order #${o.id}. This will mark their share as settled.`}
                      confirmLabel="Confirm receipt"
                      onConfirm={() =>
                        void run({ kind: "receive", order: o.id, member: s.id })
                      }
                    >
                      Received
                    </ConfirmButton>
                  )}
                </Group>
              ))}
            </>
          ) : (
            <Badge color="green">Settled</Badge>
          ))}
      </Stack>
    </Paper>
  );
}
export function Shopping({
  group,
  name,
  user,
  panel,
  close,
}: {
  group: number;
  name: string;
  user: number;
  panel: Exclude<Panel, "Expenses">;
  close: () => void;
}) {
  const [data, setData] = useState<ShoppingState>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const run = useCallback(
    async (action: Action) => {
      setBusy(true);
      setError("");
      try {
        const result = await request<ShoppingState>(group, action);
        setData(result);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Refresh and try again.");
      } finally {
        setBusy(false);
      }
    },
    [group],
  );
  // Pause background refresh during edits.
  useEffect(() => {
    if (busy || error) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        if (document.visibilityState === "visible") {
          const next = await request<ShoppingState>(group, { kind: "view" });
          if (!stopped) setData(next);
        }
      } catch (e) {
        if (!stopped)
          setError(e instanceof Error ? e.message : "Refresh and try again.");
      }
      if (!stopped) timer = setTimeout(refresh, 15000);
    }
    timer = setTimeout(refresh, data ? 15000 : 0);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [group, data, busy, error]);
  const b = data?.basket;
  const orders = data?.orders;
  const count = b?.lines.reduce((n, l) => n + l.quantity, 0) ?? 0;
  return (
    <section key={panel} className={styles.workspace} aria-label={panel}>
      <div className={styles.inner}>
        <div className={styles.hero}>
          <div>
            <small>{name}</small>
            <h1>{panel === "Cart" ? "Group cart" : "Orders"}</h1>
            {data && (
              <p>
                {panel === "Cart"
                  ? count + (count === 1 ? " item" : " items")
                  : data.orders.filter((o) => o.status === "placed").length +
                    " awaiting payment"}
              </p>
            )}
          </div>
          <Button
            variant="white"
            color={GREEN}
            radius="xl"
            disabled={busy}
            onClick={() => run({ kind: "view" })}
          >
            Refresh
          </Button>
        </div>
        {error && <Alert color="red">{error}</Alert>}
        {!data && !error && <Loader color={GREEN} />}
        {data && b && panel === "Cart" && (
          <div className={styles.grid}>
            <Stack gap="md">
              <div className={styles.tile}>
                <Catalog group={group} onAdded={setData} />
              </div>
              {!b.lines.length && (
                <div className={styles.tile}>
                  Your cart is empty. Search above or ask Nomi in chat.
                </div>
              )}
              {b.lines.map((l) => (
                <CartLine
                  key={l.id}
                  line={l}
                  user={user}
                  data={data}
                  busy={busy}
                  run={run}
                />
              ))}
            </Stack>
            <aside className={styles.summary}>
              <Stack gap="md">
                <Group justify="space-between">
                  <Text fw={600}>Subtotal</Text>
                  <Text fw={700} size="xl">
                    {usd(
                      b.lines.reduce((sum, l) => sum + l.unit * l.quantity, 0),
                    )}
                  </Text>
                </Group>
                {b.lines.length > 0 && (
                  <ConfirmButton
                    color="red"
                    variant="light"
                    h={46}
                    radius="xl"
                    disabled={busy}
                    key={data.version}
                    heading="Clear group cart?"
                    description={`This will remove ${count === 1 ? "the only item" : "all " + count + " items"} from the cart for ${name}. Everyone in the group will see an empty cart.`}
                    confirmLabel="Clear cart"
                    destructive
                    onConfirm={() =>
                      void run({ kind: "clear", version: data.version })
                    }
                  >
                    Clear Cart
                  </ConfirmButton>
                )}
                <Button color={GREEN} h={46} radius="xl" onClick={close}>
                  Back to chat
                </Button>
              </Stack>
            </aside>
          </div>
        )}
        <Stack gap="md">
          {panel !== "Cart" &&
            (orders?.length
              ? orders.map((o) => (
                  <OrderCard
                    key={o.id}
                    order={o}
                    user={user}
                    run={run}
                    busy={busy}
                  />
                ))
              : data && <Text c="dimmed">No orders yet.</Text>)}
        </Stack>
      </div>
    </section>
  );
}
type Line = Basket["lines"][number];
function splitLabel(b: Basket, l: Line) {
  if (!l.shared) return "Personal";
  return (
    l.memberIds
      ?.map((id) => b.members.find((m) => m.id === id)?.name ?? "Former member")
      .join(", ") ?? "Everyone"
  );
}
function CartLine({
  line: l,
  user,
  data,
  busy,
  run,
}: {
  line: Line;
  user: number;
  data: ShoppingState;
  busy: boolean;
  run: Run;
}) {
  const b = data.basket;
  const own = l.owner === user;
  const canRemove =
    own ||
    (l.shared && !l.memberIds) ||
    !b.members.some((m) => m.id === l.owner);
  const edit = (quantity: number) =>
    run({ kind: "edit", quantity, line: l.id, version: data.version });
  return (
    <div className={styles.tile}>
      <Stack gap="sm">
        <Group wrap="nowrap" gap="sm" align="flex-start">
          <Thumbnail id={l.productId} url={l.imageUrl} />
          <div className={styles.details}>
            <Text size="xs" c="dimmed">
              {l.quantity} × {usd(l.unit)}
            </Text>
            <Text fw={650} size="sm">
              {l.name}
            </Text>
          </div>
          <Text fw={700}>{usd(l.unit * l.quantity)}</Text>
        </Group>
        <Group justify="space-between">
          <QuantityStepper
            name={l.name}
            value={l.quantity}
            busy={busy}
            onChange={edit}
          />
          {canRemove && (
            <Button
              variant="subtle"
              color="red"
              disabled={busy}
              aria-label={"Remove " + l.name}
              onClick={() => edit(0)}
            >
              Remove
            </Button>
          )}
        </Group>
      </Stack>
    </div>
  );
}

export function CartPreview({
  basket,
  review = false,
}: {
  basket: Basket;
  review?: boolean;
}) {
  return (
    <section className={styles.cartPreview} aria-label="Group cart items">
      {basket.lines.map((l) => (
        <div key={l.id} className={styles.checkLine}>
          <Thumbnail id={l.productId} url={l.imageUrl} />
          <div className={styles.details}>
            <Text size="sm" fw={600}>
              {l.name}
            </Text>
            <Text size="xs" c="dimmed">
              {l.quantity} × {usd(l.unit)}
            </Text>
            {review && (
              <Text size="xs" c={GREEN}>
                {l.shared
                  ? splitLabel(basket, l)
                  : basket.members.find((m) => m.id === l.owner)?.name}
              </Text>
            )}
          </div>
          <Text size="sm" fw={700} style={{ whiteSpace: "nowrap" }}>
            {usd(l.unit * l.quantity)}
          </Text>
        </div>
      ))}
      {!review && (
        <Group
          justify="space-between"
          pt="sm"
          pb="sm"
          style={{ borderTop: "1px solid #e2e8df" }}
        >
          <Text fw={600}>Subtotal</Text>
          <Text fw={700}>
            {usd(basket.lines.reduce((sum, l) => sum + l.unit * l.quantity, 0))}
          </Text>
        </Group>
      )}
    </section>
  );
}

export function SharePreview({
  card,
  user,
  openOrders,
}: {
  card: import("@/src/services/share-card").ShareCard;
  user: number;
  openOrders: () => void;
}) {
  return (
    <Paper withBorder radius="lg" p="md" mt="sm">
      <Stack gap="xs">
        <Group justify="space-between">
          <Text size="sm" fw={700}>
            {card.kind === "estimate"
              ? "Cart estimate"
              : `Order #${card.order}`}
          </Text>
          <Text fw={700}>{usd(card.total)}</Text>
        </Group>
        {card.kind === "estimate" ? (
          <>
            {card.scope === "cart" && card.everyoneCount > 0 && (
              <Text size="sm" c="dimmed">
                {card.everyoneCount}{" "}
                {card.everyoneCount === 1 ? "item" : "items"} · Everyone
              </Text>
            )}
            {card.allocations.map((item, i) => (
              <Text key={i} size="sm" c="dimmed">
                {item.product} · {item.people.join(", ")}
              </Text>
            ))}
          </>
        ) : (
          <Text size="sm" c="dimmed">
            Paid by {card.payer.name} ·{" "}
            {card.kind === "proposal" ? "Proposed split" : "In Expenses"}
          </Text>
        )}
        <Divider />
        {card.shares.map((person) => (
          <Group key={person.id} justify="space-between" wrap="nowrap">
            <Text size="sm">{person.name}</Text>
            <Text size="sm" fw={600}>
              {usd(person.cents)}
            </Text>
          </Group>
        ))}
        {card.kind === "posted" && (
          <>
            <Divider />
            {card.outstanding.length ? (
              card.outstanding.map((person) => (
                <Text key={person.id} size="sm">
                  {person.name} → {card.payer.name} · {usd(person.cents)}
                </Text>
              ))
            ) : (
              <Badge color="teal">Settled</Badge>
            )}
          </>
        )}
        {card.kind === "proposal" && card.payer.id === user && (
          <Button color={GREEN} variant="light" onClick={openOrders}>
            Review in Orders
          </Button>
        )}
      </Stack>
    </Paper>
  );
}
