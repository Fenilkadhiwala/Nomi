import { useTheme } from "./ThemeProvider";
import { useState } from "react";
import { ChevronDown } from "lucide-react-native";
import { View, Pressable } from "react-native";
import { Btn, Field, Hint, Tag, T, Toggle } from "./ui";
import type { Controls } from "./Shopping";
import { cents } from "./logic";
import {
  blocked,
  discrepancy,
  split,
  usd,
  type Line,
  type Receipt,
} from "./shared/expense.service";

const money = (n: number) => (n / 100).toFixed(2);
export function PlanPanel({ shop }: { shop: Controls }) {
  const { c, s } = useTheme();
  const { basket: b } = shop.state!;
  let amounts;
  try {
    if (!blocked(b)) amounts = split(b).shares;
  } catch {
    amounts = undefined;
  }
  return (
    <View style={s.card}>
      <Tag>Before checkout</Tag>
      <T bold>Estimated split</T>
      {amounts ? (
        amounts.map((m) => (
          <View style={s.between} key={m.id}>
            <T>{m.name}</T>
            <T bold>{usd(m.cents)}</T>
          </View>
        ))
      ) : (
        <T color={c.red}>
          An item has nobody to share it. Check the owners above.
        </T>
      )}
    </View>
  );
}
export function Owners({
  shop,
  line,
  disabled,
}: {
  shop: Controls;
  line: Line;
  disabled: boolean;
}) {
  const {
    basket: { members },
    version,
  } = shop.state!;
  const { s, c } = useTheme();
  const [open, setOpen] = useState(false);
  const ids = members.map((m) => m.id);
  const selected = line.shared ? (line.memberIds ?? ids) : [line.owner];
  const [draft, setDraft] = useState(selected);
  const names = members
    .filter((m) => selected.includes(m.id))
    .map((m) => m.name);
  const all = draft.length === ids.length;
  return (
    <View style={{ gap: 6 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open, disabled }}
        disabled={disabled}
        onPress={() => {
          setDraft(selected);
          setOpen(!open);
        }}
        style={[
          s.row,
          { backgroundColor: c.muted, borderRadius: 14, padding: 12 },
        ]}
      >
        <Hint>Owners</Hint>
        <T size={14} bold style={{ flex: 1, textAlign: "right" }}>
          {line.shared && !line.memberIds
            ? "Everyone"
            : names.join(", ") || "Choose"}
        </T>
        <ChevronDown
          size={18}
          color={c.sub}
          style={{ transform: [{ rotate: open ? "180deg" : "0deg" }] }}
        />
      </Pressable>
      {open && (
        <View style={{ gap: 4 }} pointerEvents={disabled ? "none" : "auto"}>
          <Toggle
            label="Everyone"
            value={all}
            onChange={(on) => setDraft(on ? ids : [])}
          />
          {members.map((m) => (
            <Toggle
              key={m.id}
              label={m.name}
              value={draft.includes(m.id)}
              onChange={(on) =>
                setDraft((prev) =>
                  on ? [...prev, m.id] : prev.filter((id) => id !== m.id),
                )
              }
            />
          ))}
          <Btn
            small
            disabled={disabled || !draft.length}
            onPress={async () => {
              if (
                await shop.run({
                  kind: "cart_split",
                  version,
                  onlyLines: [line.id],
                  exceptions: all
                    ? []
                    : [
                        {
                          line: line.id,
                          memberIds: [...draft].sort((a, b) => a - b),
                        },
                      ],
                })
              )
                setOpen(false);
            }}
          >
            Save owners
          </Btn>
        </View>
      )}
    </View>
  );
}
export function DeliveryPanel({ o, shop }: { o: Receipt; shop: Controls }) {
  const { c, s } = useTheme();

  const [open, set] = useState(false);
  const [rows, update] = useState(() =>
    o.basket.lines.map((l) => ({
      quantity: String(
        l.delivery?.quantity ?? (l.actualCents === 0 ? 0 : l.quantity),
      ),
      wrong: l.delivery?.wrong ?? "",
      charged: money(
        l.delivery?.charged ?? l.actualCents ?? l.unit * l.quantity,
      ),
      refunded: money(l.delivery?.refunded ?? 0),
      filed: l.delivery?.filed ?? false,
    })),
  );
  const items = rows.map((r, i) => ({
    ...r,
    line: o.basket.lines[i].id,
    charged: cents(r.charged),
    refunded: cents(r.refunded),
    quantity: Number(r.quantity),
  }));
  const valid = (i: number) => {
    const d = items[i];
    return (
      /^\d+$/.test(rows[i].quantity) &&
      d.quantity <= o.basket.lines[i].quantity &&
      d.refunded <= d.charged
    );
  };
  const payer = o.payer === shop.user;
  const remaining = items.reduce(
    (a, d, i) => a + (valid(i) ? discrepancy(o.basket.lines[i], d).claim : 0),
    0,
  );
  return (
    <View style={s.card}>
      <Tag>Delivery check</Tag>
      <T bold>
        {remaining
          ? usd(remaining) + " in potential refunds"
          : o.basket.lines.some((l) => l.delivery)
            ? "Delivery reviewed"
            : "Compare with your receipt"}
      </T>
      <Btn small tone="soft" onPress={() => set(!open)}>
        {open ? "Close delivery check" : "Review items & refunds"}
      </Btn>
      {open && (
        <>
          <Hint>
            Enter the original charges before refunds. Use 0 for missing units.
            A wrong replacement excludes the entire line. File claims with the
            store separately. If nothing arrived, the payer keeps any remaining
            fees.
          </Hint>
          {o.basket.lines.map((l, i) => {
            const r = rows[i],
              d = items[i],
              diff = discrepancy(l, d);
            const setRow = (patch: Partial<typeof r>) =>
              update(rows.map((x, j) => (i === j ? { ...x, ...patch } : x)));
            return (
              <View key={l.id} style={s.stack}>
                <View style={s.rule} />
                <T bold>{l.name}</T>
                <Hint>
                  Agreed {l.quantity} × {usd(l.unit)} · {usd(diff.planned)}
                </Hint>
                <Field
                  editable={payer}
                  label="Units delivered"
                  value={r.quantity}
                  keyboardType="number-pad"
                  onChangeText={(quantity) => setRow({ quantity })}
                />
                <Field
                  editable={payer}
                  label="Wrong replacement · leave blank if correct"
                  value={r.wrong}
                  onChangeText={(wrong) => setRow({ wrong })}
                />
                <Field
                  editable={payer}
                  label="Line charged ($)"
                  value={r.charged}
                  keyboardType="decimal-pad"
                  onChangeText={(charged) => setRow({ charged })}
                />
                <Field
                  editable={payer}
                  label="Refund received ($)"
                  value={r.refunded}
                  keyboardType="decimal-pad"
                  onChangeText={(refunded) => setRow({ refunded })}
                />
                {valid(i) ? (
                  <>
                    <T>
                      {l.quantity - d.quantity} missing · Change{" "}
                      {usd(diff.delta)} · Split {usd(diff.net)}
                    </T>
                    {!!diff.claim && (
                      <T bold color={c.red}>
                        Claim {usd(diff.claim)} for{" "}
                        {d.wrong
                          ? "wrong replacement"
                          : d.quantity < l.quantity
                            ? "missing units"
                            : "price increase"}
                      </T>
                    )}
                    {payer && !!diff.claim ? (
                      <Toggle
                        label="Claim filed with store"
                        value={d.filed}
                        onChange={(filed) => setRow({ filed })}
                      />
                    ) : (
                      !!diff.claim && (
                        <Hint>{d.filed ? "Filed" : "To file"}</Hint>
                      )
                    )}
                  </>
                ) : (
                  <T color={c.red}>Check units, charges and refunds.</T>
                )}
              </View>
            );
          })}
          {payer && (
            <Btn
              disabled={shop.busy || !items.every((_, i) => valid(i))}
              onPress={() =>
                void shop.run({
                  kind: "delivery",
                  order: o.id,
                  revision: o.revision!,
                  items,
                })
              }
            >
              Save delivery & recalculate
            </Btn>
          )}
        </>
      )}
    </View>
  );
}
