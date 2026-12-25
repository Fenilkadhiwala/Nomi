import { useState } from "react";
import { View } from "react-native";
import { Btn, Field, Hint, Tag, T, Toggle, c, s } from "./ui";
import type { Controls } from "./Shopping";
import { cents } from "./logic";
import {
  blocked,
  discrepancy,
  lineWeight,
  split,
  usd,
  type Usage,
  type Line,
  type Receipt,
  type Consent,
} from "./shared/expense.service";

const day = 86400000;
const money = (n: number) => (n / 100).toFixed(2);
const defaults: Usage = {
  awayUntil: 0,
  guestUntil: 0,
  guests: 0,
  vegan: false,
  halal: false,
  exclude: [],
  rates: {},
};
const rules: Record<Consent["rule"], string> = {
  ask: "Ask before replacing",
  skip: "Skip if unavailable",
  any: "Any brand within budget",
  "lactose-free": "Only lactose-free",
};
function expiry(time: number) {
  return time > Date.now() ? new Date(time).toLocaleString() : "Off";
}
export function PlanPanel({ shop }: { shop: Controls }) {
  const { basket: b, version, preferences = defaults } = shop.state!;
  const [open, set] = useState(false),
    [minutes, change] = useState("60");
  const deadline = b.deadline;
  const frozen = !!deadline && deadline.cutoff <= Date.now();
  let amounts;
  try {
    if (!blocked(b)) amounts = split(b).shares;
  } catch {
    amounts = undefined;
  }
  return (
    <View style={s.card}>
      <Tag>
        {frozen
          ? "Cart frozen"
          : deadline
            ? "Closes " + expiry(deadline.cutoff)
            : "Before checkout"}
      </Tag>
      {amounts ? (
        amounts.map((m) => (
          <View style={s.between} key={m.id}>
            <T>{m.name}</T>
            <T bold>{usd(m.cents)}</T>
          </View>
        ))
      ) : (
        <T color={c.red}>
          An item has nobody to share it. Check usage and participants.
        </T>
      )}
      {!frozen && (
        <Btn small tone="soft" onPress={() => set(!open)}>
          {open ? "Close settings" : "My usage & cart deadline"}
        </Btn>
      )}
      {open && !frozen && (
        <>
          <Profile
            key={JSON.stringify(preferences)}
            p={preferences}
            shop={shop}
          />
          {!!b.lines.length &&
            (!deadline ||
              deadline.setter === shop.user ||
              !b.members.some((m) => m.id === deadline.setter)) && (
              <>
                <T bold>Group deadline</T>
                <Hint>
                  After the cutoff only price and replacement decisions are
                  open. Without a timer, checkout locks the cart when you place
                  the order.
                </Hint>
                <Field
                  label="Minutes from now · 0 freezes immediately"
                  value={minutes}
                  keyboardType="number-pad"
                  onChangeText={change}
                />
                <Btn
                  disabled={
                    shop.busy ||
                    !/^\d+$/.test(minutes) ||
                    Number(minutes) > 10080
                  }
                  tone="soft"
                  small
                  onPress={() =>
                    void shop.run({
                      kind: "deadline",
                      version,
                      minutes: Number(minutes),
                    })
                  }
                >
                  {Number(minutes) === 0 ? "Freeze cart now" : "Set deadline"}
                </Btn>
              </>
            )}
        </>
      )}
    </View>
  );
}
function Profile({ p, shop }: { p: Usage; shop: Controls }) {
  const [v, set] = useState(p),
    [words, edit] = useState(p.exclude.join(", "));
  const update = (changes: Partial<Usage>) => set({ ...v, ...changes });
  return (
    <>
      <T bold>My shared groceries</T>
      <Hint>
        Saved for this group. Personal items stay personal. Food filters use
        product labels and can miss ingredients. Always verify allergies and
        certification.
      </Hint>
      <Toggle
        label="Vegan"
        value={v.vegan}
        onChange={(vegan) => update({ vegan })}
      />
      <Toggle
        label="Halal only"
        value={v.halal}
        onChange={(halal) => update({ halal })}
      />
      <Field
        label="Exclude names or allergens, comma separated"
        placeholder="coffee, peanuts"
        value={words}
        onChangeText={edit}
      />
      <Toggle
        label="Away for 7 days · skip perishables"
        value={v.awayUntil > Date.now()}
        onChange={(yes) =>
          update({ awayUntil: yes ? Date.now() + 7 * day : 0 })
        }
      />
      {v.awayUntil > Date.now() && <Hint>Until {expiry(v.awayUntil)}</Hint>}
      <Field
        label="Guests I cover for 7 days · 0–12"
        keyboardType="number-pad"
        value={String(v.guests)}
        onChangeText={(t) => {
          if (/^\d{0,2}$/.test(t) && Number(t) <= 12)
            update({ guests: Number(t), guestUntil: Date.now() + 7 * day });
        }}
      />
      {v.guests > 0 && (
        <Hint>Guest weighting until {expiry(v.guestUntil)}</Hint>
      )}
      <Btn
        small
        disabled={shop.busy}
        onPress={() =>
          void shop.run({
            kind: "usage",
            version: shop.state!.version,
            preferences: {
              ...v,
              exclude: words
                .split(",")
                .map((w) => w.trim())
                .filter(Boolean),
            },
          })
        }
      >
        Save my settings
      </Btn>
    </>
  );
}
export function ItemPlan({ shop, line: l }: { shop: Controls; line: Line }) {
  const { basket: b, version, preferences = defaults, orders } = shop.state!;
  const [open, set] = useState(false);
  const t = l.consent!;
  const [cap, limit] = useState(money(t.cap)),
    [rule, select] = useState(t.rule),
    [price, edit] = useState(money(l.unit)),
    [name, replace] = useState("");
  const mine = shop.user === l.owner;
  const owner =
    b.members.find((m) => m.id === l.owner)?.name ?? "Former member";
  const frozen = b.deadline && b.deadline.cutoff <= Date.now();
  const weights = b.members.map((m) => ({ ...m, w: lineWeight(l, m.id) }));
  const sum = weights.reduce((a, m) => a + m.w, 0);
  const rate = preferences.rates[l.productId] ?? 100;
  const past = orders
    .filter(
      (o) =>
        o.status === "paid" &&
        o.mode !== "stripe_test" &&
        o.basket.members.some((m) => m.id === shop.user),
    )
    .flatMap((o) =>
      o.basket.lines.filter(
        (x) =>
          x.shared && x.productId === l.productId && (x.actualCents ?? 1) > 0,
      ),
    )
    .slice(0, 10);
  const learned =
    past.length >= 3
      ? Math.round(
          (100 * past.filter((x) => lineWeight(x, shop.user) > 0).length) /
            past.length,
        )
      : undefined;
  const useRate = (n: number) =>
    void shop.run({
      kind: "usage",
      version,
      preferences: {
        ...preferences,
        rates: { ...preferences.rates, [l.productId]: n },
      },
    });
  return (
    <View style={s.stack}>
      <Hint>
        {owner} · {l.shared ? "Shared" : "Personal"} · Limit {usd(t.cap)} each ·{" "}
        {rules[t.rule]}
      </Hint>
      {l.shared && (
        <T size={13} color={sum ? c.blue : c.red}>
          {sum
            ? weights
                .filter((m) => m.w)
                .map((m) => m.name + " " + Math.round((m.w * 100) / sum) + "%")
                .join(" · ")
            : "No eligible participants"}
        </T>
      )}
      {t.quote && (
        <Hint>
          Requested {t.original} · {t.quote.accepted ? "Accepted" : "Proposed"}{" "}
          {t.quote.name} at {usd(t.quote.unit)}
        </Hint>
      )}
      {l.pending && (
        <>
          <T bold color={c.red}>
            {owner} must approve {l.quantity} × {l.name} at {usd(l.unit)} each
          </T>
          {mine && (
            <View style={s.row}>
              {[true, false].map((accept) => (
                <Btn
                  key={String(accept)}
                  small
                  tone={accept ? "main" : "danger"}
                  disabled={shop.busy}
                  onPress={() =>
                    void shop.run({
                      kind: "decision",
                      version,
                      line: l.id,
                      accept,
                    })
                  }
                >
                  {accept ? "Approve" : "Reject & skip"}
                </Btn>
              ))}
            </View>
          )}
        </>
      )}
      <Btn small tone="plain" onPress={() => set(!open)}>
        {open ? "Done" : "Usage, limits & replacements"}
      </Btn>
      {open && (
        <>
          {!frozen && (
            <>
              <T bold>My usual portion · {rate}%</T>
              <Hint>
                100% is one standard portion. 50% counts half as much as a
                standard portion. These settings apply to shared purchases of
                this product.
              </Hint>
              <View style={{ ...s.row, flexWrap: "wrap" }}>
                {[0, 50, 100, 200].map((n) => (
                  <Btn
                    small
                    key={n}
                    disabled={shop.busy}
                    tone={rate === n ? "main" : "soft"}
                    onPress={() => useRate(n)}
                  >
                    {n + "%"}
                  </Btn>
                ))}
              </View>
              {learned !== undefined && (
                <Btn
                  small
                  disabled={shop.busy}
                  tone="soft"
                  onPress={() => useRate(learned)}
                >
                  {"Use past participation · " +
                    learned +
                    "% of " +
                    past.length +
                    " purchases"}
                </Btn>
              )}
              {mine && !t.quote && (
                <>
                  <Field
                    label="My maximum per unit ($)"
                    keyboardType="decimal-pad"
                    value={cap}
                    onChangeText={limit}
                  />
                  {Object.entries(rules).map(([key, title]) => (
                    <Btn
                      small
                      tone={key === rule ? "main" : "soft"}
                      key={key}
                      onPress={() => select(key as Consent["rule"])}
                    >
                      {title}
                    </Btn>
                  ))}
                  <Btn
                    small
                    disabled={shop.busy || !Number.isFinite(cents(cap))}
                    onPress={() =>
                      void shop.run({
                        kind: "terms",
                        version,
                        line: l.id,
                        cap: cents(cap),
                        rule,
                      })
                    }
                  >
                    Save limit and rule
                  </Btn>
                </>
              )}
            </>
          )}
          {(mine ||
            t.rule === "skip" ||
            !b.members.some((m) => m.id === l.owner)) && (
            <Btn
              small
              tone="danger"
              disabled={shop.busy}
              onPress={() =>
                void shop.run({ kind: "unavailable", line: l.id, version })
              }
            >
              Unavailable · skip item
            </Btn>
          )}
          {(!l.pending || !t.quote) && (
            <>
              <T bold>Store update</T>
              {t.rule !== "skip" && (
                <Field
                  label="Replacement product · leave blank for original"
                  value={name}
                  onChangeText={replace}
                />
              )}
              <Field
                label="New unit price ($)"
                value={price}
                keyboardType="decimal-pad"
                onChangeText={edit}
              />
              <Btn
                small
                tone="soft"
                disabled={shop.busy || !Number.isFinite(cents(price))}
                onPress={() =>
                  void shop.run({
                    kind: "quote",
                    line: l.id,
                    version,
                    unit: cents(price),
                    name: name.trim() || undefined,
                  })
                }
              >
                Submit store update
              </Btn>
            </>
          )}
        </>
      )}
    </View>
  );
}

export function DeliveryPanel({ o, shop }: { o: Receipt; shop: Controls }) {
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
