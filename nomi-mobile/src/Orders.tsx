import { useTheme } from "./ThemeProvider";
import { DeliveryPanel } from "./Planning";
import { useState } from "react";
import {
  View,
  ScrollView,
  ActivityIndicator,
  RefreshControl,
  Linking,
} from "react-native";
import {
  ReceiptText,
  LockKeyhole,
  ChevronDown,
  ChevronUp,
  Download,
} from "lucide-react-native";
import {
  T,
  Tag,
  Hint,
  Title,
  Btn,
  Entry,
  Sheet,
  Pick,
  Field,
  Empty,
  Tool,
} from "./ui";
import { BasketPreview, type Controls } from "./Shopping";
import type { Tab, Action, Method } from "./models";
import {
  outstanding,
  recordCharge,
  usd,
  split,
  type Receipt,
} from "./shared/expense.service";
import { cents } from "./logic";
import { api, origin } from "./api";

type Props = { shop: Controls; go: (tab: Tab) => void };
export function Checkout({ shop, go }: Props) {
  const { c, s } = useTheme();

  const { state, user, busy, run } = shop;
  const [expanded, toggle] = useState(false);
  if (!state?.review) return null;
  const { review: r, version, basket } = state;
  const act = (kind: "claim" | "continue" | "release" | "dismiss") =>
    run({ kind, version, token: r.token });
  const name = (id: number | null) =>
    basket.members.find((m) => m.id === id)?.name;
  const first = r.phase === "review";
  return (
    <View style={s.card}>
      <Tag>
        {first
          ? "1 / Review"
          : r.phase === "payer"
            ? "2 / Choose payer"
            : "3 / Approval"}
      </Tag>
      <View style={s.between}>
        <View style={s.fill}>
          <T display size={23}>
            Group order
          </T>
          <Hint>Started by {name(r.initiator)}</Hint>
        </View>
        {!first && (
          <Tool
            icon={expanded ? ChevronUp : ChevronDown}
            label="Items and shares"
            onPress={() => toggle(!expanded)}
            bg={c.tint}
          />
        )}
      </View>
      {first || expanded ? (
        <BasketPreview review basket={basket} />
      ) : (
        <T bold>
          {usd(basket.lines.reduce((a, l) => a + l.unit * l.quantity, 0))}
        </T>
      )}
      {first && (
        <View style={s.wrap}>
          <Btn style={s.fill} tone="soft" onPress={() => go("Cart")}>
            Edit cart
          </Btn>
          {user === r.initiator && (
            <Btn style={s.fill} disabled={busy} onPress={() => act("continue")}>
              Continue
            </Btn>
          )}
        </View>
      )}
      {r.phase === "payer" && (
        <Btn disabled={busy} onPress={() => act("claim")}>
          I’ll pay for the order
        </Btn>
      )}
      {r.phase === "approval" &&
        (r.payer === user ? (
          <Approval key={r.token} shop={shop} />
        ) : (
          <Hint>Waiting for {name(r.payer)} to approve.</Hint>
        ))}
      {r.initiator === user && (
        <Btn small disabled={busy} tone="plain" onPress={() => act("dismiss")}>
          Cancel checkout
        </Btn>
      )}
    </View>
  );
}
function Approval({ shop: { state, user, busy, run } }: { shop: Controls }) {
  const { c, s } = useTheme();

  const [method, choose] = useState<Method>(
      state?.stripeEnabled ? "stripe_test" : "card",
    ),
    [delivery, set] = useState(false),
    [address, input] = useState("");
  if (!state?.review) return null;
  const { total, shares } = split(state.basket);
  const own = shares.find((m) => m.id === user)!.cents;
  const methods = {
    card: "Card",
    cash: "Cash",
    other: "Other",
    stripe_test: "Stripe test",
  };
  const test = method === "stripe_test";
  return (
    <>
      <View style={s.row}>
        <LockKeyhole size={16} color={c.blue} />
        <Tag>Private approval</Tag>
      </View>
      <T>
        Your share is {usd(own)}. The remaining {usd(total - own)} is split
        among the others.
      </T>
      <T bold>How will you pay?</T>
      <View style={s.wrap}>
        {(Object.keys(methods) as Method[])
          .filter((k) => k !== "stripe_test" || state.stripeEnabled)
          .map((k) => (
            <Pick
              key={k}
              active={method === k}
              onPress={() => choose(k)}
              label={methods[k]}
            />
          ))}
      </View>
      <View style={s.wrap}>
        <Pick active={!delivery} onPress={() => set(false)} label="Pickup" />
        <Pick active={delivery} onPress={() => set(true)} label="Delivery" />
      </View>
      {delivery && (
        <Field
          label="Delivery address"
          value={address}
          maxLength={250}
          autoComplete="street-address"
          onChangeText={input}
        />
      )}
      <Hint>
        This creates an internal Nomi order. No order or address goes to a
        store.{" "}
        {test
          ? "Use only test card details in Stripe."
          : "Pay the store separately, then record your receipt."}
      </Hint>
      <Btn
        busy={busy}
        disabled={delivery && address.trim().length < 5}
        onPress={() =>
          run({
            kind: "checkout",
            token: state.review!.token,
            version: state.version,
            approved: true,
            method,
            address: delivery ? address.trim() : undefined,
          })
        }
      >
        {(test ? "Approve & test payment · " : "Approve order · ") + usd(total)}
      </Btn>
      <Btn
        small
        disabled={busy}
        tone="soft"
        onPress={() =>
          run({
            kind: "release",
            version: state.version,
            token: state.review!.token,
          })
        }
      >
        Let someone else pay
      </Btn>
    </>
  );
}
export function Claims({ shop: { state, busy, run } }: { shop: Controls }) {
  const { s } = useTheme();

  return (
    <>
      {state?.claims.map(({ order, member, cents, name }) => (
        <View key={order + "-" + member} style={s.card}>
          <Tag>Private · Order #{order}</Tag>
          <T>
            Did you receive {usd(cents)} from {name}?
          </T>
          <View style={s.wrap}>
            <Btn
              small
              disabled={busy}
              onPress={() => run({ kind: "receive", order, member })}
            >
              Yes, received
            </Btn>
            <Btn
              small
              tone="soft"
              disabled={busy}
              onPress={() => run({ kind: "decline", order, member })}
            >
              Not received
            </Btn>
          </View>
        </View>
      ))}
    </>
  );
}
export function Pending({ shop, go }: Props) {
  const { s } = useTheme();

  return (
    <>
      {shop.state?.orders
        .filter((o) => o.payer === shop.user && o.status === "placed")
        .map((o) => (
          <View key={o.id} style={s.card}>
            <Tag>Private · Order #{o.id}</Tag>
            <T bold>Payment pending · {usd(split(o.basket).total)}</T>
            <Btn
              small
              disabled={shop.busy}
              onPress={() =>
                o.mode === "stripe_test"
                  ? shop.run({ kind: "stripe", order: o.id })
                  : go("Orders")
              }
            >
              {o.mode === "stripe_test"
                ? "Resume test payment"
                : "Review receipt in Orders"}
            </Btn>
          </View>
        ))}
    </>
  );
}
type Confirm = { title: string; copy: string; label: string; action: Action };
export function Order({
  order: o,
  shop,
  open = false,
  after,
}: {
  order: Receipt;
  shop: Controls;
  open?: boolean;
  after?: () => void;
}) {
  const { c, s } = useTheme();

  const { busy, user, run } = shop;
  const [expanded, expand] = useState(open),
    [dialog, ask] = useState<Confirm>(),
    [reported, report] = useState(false),
    [downloading, setDownloading] = useState(false),
    [downloadError, setDownloadError] = useState("");
  const [prices, change] = useState(() =>
      o.basket.lines.map((l) => ((l.quantity * l.unit) / 100).toFixed(2)),
    ),
    [extra, setExtra] = useState("");
  const payer = o.basket.members.find((m) => m.id === o.payer)!,
    mine = user === o.payer;
  const test = o.mode === "stripe_test",
    editing = mine && o.status === "placed" && !test;
  const totals = prices.map((v) => cents(v)),
    fee = cents(extra || "0", 1000000),
    sum = totals.reduce((a, b) => a + b, 0);
  const valid = sum > 0 && sum <= 2000000000 && Number.isFinite(fee);
  const preview =
    editing && valid
      ? {
          ...o.basket,
          lines: o.basket.lines.map((l, i) => recordCharge(l, totals[i])),
        }
      : o.basket;
  const excess =
    editing && valid
      ? sum - preview.lines.reduce((n, l) => n + (l.actualCents ?? 0), 0)
      : 0;
  const total = split(o.basket, o.fee).total,
    order = o.id,
    due = outstanding(o);
  return (
    <View style={s.card}>
      <View style={s.between}>
        <Tag>
          {test ? "Test · " : ""}
          {o.expensePosted
            ? "In Expenses"
            : o.status === "placed"
              ? "Awaiting payment"
              : o.status}
        </Tag>
        <Hint>{new Date(o.created).toLocaleDateString()}</Hint>
      </View>
      <Entry
        label={"Order #" + order + " · " + usd(total)}
        caption={"Payer · " + payer.name}
        onPress={() => expand(!expanded)}
        end={
          <T color={c.blue} bold>
            {expanded ? "Hide" : "Details"}
          </T>
        }
      />
      <Btn
        tone="soft"
        icon={Download}
        busy={downloading}
        disabled={downloading}
        onPress={async () => {
          setDownloadError("");
          setDownloading(true);
          try {
            const result = await api<{ url: string }>(
              `orders/${order}/receipt`,
              {},
            );
            await Linking.openURL(origin + result.url);
          } catch (error) {
            setDownloadError(
              error instanceof Error
                ? error.message
                : "Couldn’t download this receipt.",
            );
          } finally {
            setDownloading(false);
          }
        }}
      >
        Download receipt PDF
      </Btn>
      {!!downloadError && <T color={c.red}>{downloadError}</T>}
      {expanded && (
        <>
          {editing && (
            <>
              <Hint>
                Enter each line total from your receipt in dollars. Use zero for
                items you skipped.
              </Hint>
              {o.basket.lines.map((l, i) => (
                <Field
                  key={l.id}
                  label={l.quantity + " × " + l.name}
                  value={prices[i]}
                  onChangeText={(v) =>
                    change(prices.map((p, j) => (i === j ? v : p)))
                  }
                  keyboardType="decimal-pad"
                />
              ))}
              <Field
                label="Fees and taxes"
                placeholder="0.00"
                value={extra}
                onChangeText={setExtra}
                keyboardType="decimal-pad"
              />
              {!valid && (
                <T color={c.red}>
                  Check the receipt amounts and enter a positive subtotal.
                </T>
              )}
            </>
          )}
          {(!editing || valid) && (
            <BasketPreview
              review
              basket={preview}
              fee={editing ? fee : o.fee}
            />
          )}
          {editing && (
            <>
              {!!excess && (
                <T color={c.red}>
                  {usd(excess)} over the limit. Only record this if already
                  charged. Claim it from the store.
                </T>
              )}
              <Btn
                disabled={!valid || busy}
                onPress={() =>
                  ask({
                    title: "Record payment?",
                    copy:
                      "Confirm that you paid " +
                      usd(sum + fee) +
                      " for order #" +
                      order +
                      (excess
                        ? ". " +
                          usd(excess) +
                          " exceeds agreed limits and will be listed for refund, excluded from the split."
                        : ". You can decide whether to add it to Expenses afterward."),
                    label: "Confirm payment",
                    action: {
                      kind: "paid",
                      order,
                      totals,
                      fee,
                      reportExcess: excess ? true : undefined,
                    },
                  })
                }
              >
                Record payment
              </Btn>
              <Btn
                tone="danger"
                disabled={busy}
                onPress={() =>
                  ask({
                    title: "Cancel order?",
                    copy:
                      "Order #" +
                      order +
                      " will stay in your history as cancelled.",
                    label: "Cancel order",
                    action: { kind: "cancel", order },
                  })
                }
              >
                Cancel order
              </Btn>
            </>
          )}
          {test && mine && o.status === "placed" && (
            <Btn disabled={busy} onPress={() => run({ kind: "stripe", order })}>
              Resume Stripe test payment
            </Btn>
          )}
          {o.status === "paid" && !test && o.revision && (
            <DeliveryPanel key={o.revision} o={o} shop={shop} />
          )}
          {o.status === "paid" &&
            !test &&
            (!o.expensePosted ? (
              <>
                <Hint>
                  Proposed split · Only {payer.name} can add this to Expenses.
                </Hint>
                {mine && (
                  <Btn
                    disabled={busy}
                    onPress={() =>
                      ask({
                        title: "Add to Expenses?",
                        copy:
                          "Record the shares above for order #" +
                          order +
                          " across the group.",
                        label: "Add to Expenses",
                        action: { kind: "confirm_split", order },
                      })
                    }
                  >
                    Add to Expenses
                  </Btn>
                )}
              </>
            ) : !due.length ? (
              <Hint>All settled</Hint>
            ) : (
              due.map((m) => (
                <View style={s.stack} key={m.id}>
                  <T>
                    {m.name} owes {payer.name} {usd(m.cents)}
                  </T>
                  {mine && (
                    <Btn
                      small
                      disabled={busy}
                      tone="soft"
                      onPress={() =>
                        ask({
                          title: "Confirm repayment?",
                          copy:
                            "Have you received " +
                            usd(m.cents) +
                            " from " +
                            m.name +
                            " for order #" +
                            order +
                            "?",
                          label: "Yes, received",
                          action: { kind: "receive", order, member: m.id },
                        })
                      }
                    >
                      Mark received
                    </Btn>
                  )}
                  {m.id === user &&
                    (reported ? (
                      <Hint>Waiting for {payer.name} to confirm.</Hint>
                    ) : (
                      <Btn
                        small
                        tone="soft"
                        disabled={busy}
                        onPress={() =>
                          ask({
                            title: "Report repayment?",
                            copy:
                              "Confirm you already sent " +
                              usd(m.cents) +
                              " to " +
                              payer.name +
                              ". They’ll be asked to verify it.",
                            label: "I sent it",
                            action: {
                              kind: "report",
                              order,
                              cents: m.cents,
                              payee: payer.name,
                            },
                          })
                        }
                      >
                        I paid my share
                      </Btn>
                    ))}
                </View>
              ))
            ))}
        </>
      )}
      {dialog && (
        <Sheet
          title={dialog.title}
          close={() => {
            if (!busy) ask(undefined);
          }}
        >
          <T>{dialog.copy}</T>
          <Btn
            tone={dialog.action.kind === "cancel" ? "danger" : "main"}
            busy={busy}
            onPress={async () => {
              if (await run(dialog.action)) {
                if (dialog.action.kind === "report") report(true);
                after?.();
              }
              ask(undefined);
            }}
          >
            {dialog.label}
          </Btn>
          <Btn disabled={busy} tone="plain" onPress={() => ask(undefined)}>
            Go back
          </Btn>
        </Sheet>
      )}
    </View>
  );
}
export function Orders({ shop, go }: Props) {
  const { s } = useTheme();

  return (
    <ScrollView
      refreshControl={
        <RefreshControl refreshing={false} onRefresh={shop.refresh} />
      }
      contentContainerStyle={s.page}
      keyboardShouldPersistTaps="handled"
    >
      <Title>Orders</Title>
      <Checkout shop={shop} go={go} />
      <Claims shop={shop} />
      {!shop.state ? (
        <ActivityIndicator />
      ) : !shop.state.orders.length ? (
        <Empty
          icon={ReceiptText}
          title="No orders yet"
          copy="Your group’s orders and receipts will appear here."
        />
      ) : (
        shop.state.orders.map((o) => (
          <Order
            key={o.id}
            order={o}
            shop={shop}
            open={
              o.payer === shop.user &&
              (o.status === "placed" ||
                (o.status === "paid" &&
                  !o.expensePosted &&
                  o.mode !== "stripe_test"))
            }
          />
        ))
      )}
    </ScrollView>
  );
}
