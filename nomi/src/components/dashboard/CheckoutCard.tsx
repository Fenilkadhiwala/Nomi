"use client";
import { useEffect, useState } from "react";
import {
  Badge,
  Button,
  Group,
  Stack,
  Text,
  TextInput,
  Alert,
  NativeSelect,
  Modal,
} from "@mantine/core";
import { LockSimpleIcon, ReceiptIcon } from "@phosphor-icons/react";
import { GREEN } from "@/src/utils/constants";
import { request, OrderCard, Breakdown, CartPreview } from "../Shopping";
import type { Action, ShoppingState } from "@/src/services/order.service";
import { split, usd } from "@/src/services/expense.service";
import styles from "./ShoppingChat.module.css";

type Props = {
  group: number;
  user: number;
  revision?: string;
  send: (s: string) => void;
  disabled: boolean;
  scroll: () => void;
  openCart: () => void;
};
export function CheckoutCard({
  group,
  user,
  revision,
  send,
  disabled,
  scroll,
  openCart,
}: Props) {
  const [state, setState] = useState<ShoppingState>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState<number>();
  useEffect(() => {
    if (busy) return;
    let active = true;
    async function refresh() {
      if (document.hidden) return;
      try {
        const view = await request<ShoppingState>(group, { kind: "view" });
        if (active) setState(view);
      } catch {
        /* Normal chat stays available when checkout is offline. */
      }
    }
    void refresh();
    const timer = setInterval(refresh, 15000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [revision, busy, group]);
  const review = state?.review;
  const pending =
    state?.orders.filter((o) => o.payer === user && o.status === "placed") ??
    [];
  const selected = state?.orders.find(
    (o) =>
      o.id === receipt &&
      o.payer === user &&
      (o.status === "placed" || (o.status === "paid" && !o.expensePosted)),
  );
  const phase = review?.phase;
  useEffect(() => {
    const frame = requestAnimationFrame(scroll);
    return () => cancelAnimationFrame(frame);
  }, [scroll, phase, pending.length, error, state?.claims.length]);
  async function pay(order: number) {
    const res = await fetch("/api/shopping/stripe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ group, order }),
    });
    const body = await res.json();
    if (!res.ok) throw Error(body.error || "Try opening payment again.");
    if (body.url) window.location.assign(body.url);
  }
  async function run(action: Action | { kind: "stripe"; order: number }) {
    setBusy(true);
    setError("");
    try {
      if (action.kind === "stripe") await pay(action.order);
      else {
        const next = await request<ShoppingState>(group, action);
        setState(next);
        if (action.kind === "confirm_split" || action.kind === "cancel")
          setReceipt(undefined);
        if (action.kind === "checkout" && action.method === "stripe_test") {
          const order = next.orders.find(
            (o) => o.basket.cartId === state?.basket.cartId,
          );
          if (order) await pay(order.id);
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Refresh to check the order.");
    } finally {
      setBusy(false);
    }
  }
  if (
    !state ||
    (!review && !selected && !pending.length && !state.claims.length && !error)
  )
    return null;
  const { basket } = state;
  const name = (id: number) => basket.members.find((m) => m.id === id)?.name;
  const stop = busy || disabled;
  return (
    <Stack gap="sm" className={styles.checkout}>
      {error && !selected && (
        <Alert color="red" withCloseButton onClose={() => setError("")}>
          {error}
        </Alert>
      )}
      {review && (
        <section className={styles.tile}>
          <Stack gap="md">
            <Group justify="space-between">
              <Badge variant="light" color={GREEN}>
                {phase === "review"
                  ? "1 · Review"
                  : phase === "payer"
                    ? "2 · Choose payer"
                    : "3 · Approval"}
              </Badge>
              <Text size="sm" c="dimmed">
                Requested by {name(review.initiator)}
              </Text>
            </Group>
            <Group justify="space-between">
              <Text fw={700} size="lg">
                Group order
              </Text>
              <Text fw={700} size="lg">
                {usd(split(basket).total)}
              </Text>
            </Group>
            <details open={phase === "review"}>
              <summary>Items and estimated shares</summary>
              <CartPreview basket={basket} review />
              <Breakdown basket={basket} />
            </details>
            {phase === "review" && (
              <Group grow>
                <Button color={GREEN} variant="light" onClick={openCart}>
                  Edit cart
                </Button>
                {review.initiator === user && (
                  <Button
                    color={GREEN}
                    disabled={stop}
                    onClick={() => send("Looks good")}
                  >
                    Continue
                  </Button>
                )}
              </Group>
            )}
            {phase === "payer" && (
              <Button
                color={GREEN}
                disabled={stop}
                onClick={() => send("I’ll pay")}
              >
                I’ll pay the full amount
              </Button>
            )}
            {phase === "approval" &&
              (review.payer === user ? (
                <PrivateApproval
                  key={review.token}
                  state={state}
                  disabled={stop}
                  run={run}
                  release={() => send("Let someone else pay")}
                />
              ) : (
                <Text size="sm">
                  Waiting for {name(review.payer!)} to approve.
                </Text>
              ))}
            {review.initiator === user && (
              <Button
                color="gray"
                variant="subtle"
                disabled={stop}
                onClick={() => send("Cancel checkout")}
              >
                Cancel checkout
              </Button>
            )}
          </Stack>
        </section>
      )}
      {state.claims.map((c) => (
        <section className={styles.tile} key={c.order + "-" + c.member}>
          <Stack gap="sm">
            <Badge color={GREEN} variant="light">
              Private · Repayment
            </Badge>
            <Text>
              Did you receive <strong>{usd(c.cents)}</strong> from {c.name} for
              order #{c.order}?
            </Text>
            <Group>
              <Button
                disabled={stop}
                color={GREEN}
                onClick={() =>
                  run({ kind: "receive", order: c.order, member: c.member })
                }
              >
                Yes, received
              </Button>
              <Button
                disabled={stop}
                color="gray"
                variant="light"
                onClick={() =>
                  run({ kind: "decline", order: c.order, member: c.member })
                }
              >
                Not received
              </Button>
            </Group>
          </Stack>
        </section>
      ))}
      {pending.map((o) => (
        <section className={styles.tile} key={o.id}>
          <Stack gap="sm">
            <Group gap="xs">
              <LockSimpleIcon />
              <Text size="xs" fw={650}>
                Only visible to you
              </Text>
            </Group>
            <Text fw={700}>
              Order #{o.id} · {usd(split(o.basket).total)}
            </Text>
            {o.mode === "stripe_test" ? (
              <Button
                color={GREEN}
                disabled={stop}
                onClick={() => run({ kind: "stripe", order: o.id })}
              >
                Resume Stripe test payment
              </Button>
            ) : (
              <Button
                color={GREEN}
                leftSection={<ReceiptIcon />}
                disabled={stop}
                onClick={() => setReceipt(o.id)}
              >
                Review and record receipt
              </Button>
            )}
          </Stack>
        </section>
      ))}
      <Modal
        opened={!!selected}
        onClose={() => setReceipt(undefined)}
        title={
          selected?.status === "paid" ? "Review expense" : "Private receipt"
        }
        centered
      >
        {error && <Alert color="red">{error}</Alert>}
        {selected && (
          <OrderCard
            key={selected.id}
            order={selected}
            user={user}
            run={run}
            busy={busy}
          />
        )}
        {selected?.status === "paid" && (
          <Button
            fullWidth
            variant="subtle"
            color={GREEN}
            disabled={busy}
            onClick={() => setReceipt(undefined)}
          >
            Not now
          </Button>
        )}
      </Modal>
    </Stack>
  );
}

type Approval = Extract<Action, { kind: "checkout" }>;
function PrivateApproval({
  state,
  disabled,
  run,
  release,
}: {
  state: ShoppingState;
  disabled: boolean;
  run: (a: Approval) => Promise<void>;
  release: () => void;
}) {
  const [method, setMethod] = useState<Approval["method"]>(
    state.stripeEnabled ? "stripe_test" : "card",
  );
  const [delivery, setDelivery] = useState(false);
  const [address, setAddress] = useState("");
  const review = state.review!;
  const { total, shares } = split(state.basket);
  const own = shares.find((s) => s.id === review.payer)!.cents;
  return (
    <Stack gap="sm" className={styles.privatePay}>
      <Group gap="xs">
        <LockSimpleIcon size={18} />
        <Text fw={700} size="sm">
          Private approval · Only you
        </Text>
      </Group>
      <Text size="sm">
        Your share is <b>{usd(own)}</b>. Others will owe you{" "}
        <b>{usd(total - own)}</b> at these prices.
      </Text>
      <NativeSelect
        label="Payment method"
        value={method}
        onChange={(e) => setMethod(e.currentTarget.value as Approval["method"])}
        data={[
          ...(state.stripeEnabled
            ? [{ value: "stripe_test", label: "Stripe test card" }]
            : []),
          { value: "card", label: "Card at retailer" },
          { value: "cash", label: "Cash at retailer" },
          { value: "other", label: "Other external payment" },
        ]}
      />
      <NativeSelect
        label="Fulfillment"
        data={["Pickup", "Delivery"]}
        value={delivery ? "Delivery" : "Pickup"}
        onChange={(e) => setDelivery(e.currentTarget.value === "Delivery")}
      />
      {delivery && (
        <TextInput
          label="Delivery address"
          autoComplete="street-address"
          value={address}
          maxLength={250}
          onChange={(e) => setAddress(e.currentTarget.value)}
        />
      )}
      <Text size="xs">
        This creates an internal Nomi order. No order or address goes to a
        retailer.{" "}
        {method === "stripe_test"
          ? "Use test details only. Stripe will collect the test card."
          : "Pay separately and confirm your receipt here afterward."}
      </Text>
      <Button
        color={GREEN}
        h={46}
        disabled={disabled || (delivery && address.trim().length < 5)}
        onClick={() =>
          run({
            kind: "checkout",
            version: state.version,
            token: review.token,
            approved: true,
            method,
            address: delivery ? address.trim() : undefined,
          })
        }
      >
        {method === "stripe_test"
          ? "Approve & open test payment"
          : "Approve order"}{" "}
        · {usd(total)}
      </Button>
      <Button
        variant="subtle"
        color={GREEN}
        disabled={disabled}
        onClick={release}
      >
        Let someone else pay
      </Button>
    </Stack>
  );
}
