export type Member = { id: number; name: string };
export type Usage = {
  awayUntil: number;
  guests: number;
  guestUntil: number;
  vegan: boolean;
  halal: boolean;
  exclude: string[];
  rates: Record<string, number>;
};
export type Consent = {
  cap: number;
  original: string;
  rule: "ask" | "skip" | "any" | "lactose-free";
  quote?: {
    name: string;
    unit: number;
    substitute: boolean;
    accepted: boolean;
    catalog: number;
  };
};
export type Delivery = {
  quantity: number;
  wrong: string;
  charged: number;
  refunded: number;
  filed: boolean;
};
export type Line = {
  id: number;
  productId: number;
  name: string;
  unit: number;
  quantity: number;
  owner: number;
  shared: boolean;
  memberIds?: number[] | null;
  imageUrl?: string | null;
  actualCents?: number;
  consent?: Consent;
  pending?: boolean;
  weights?: Record<number, number>;
  delivery?: Delivery;
  perishable?: boolean;
};
export type Basket = {
  cartId: number | null;
  feeOwner?: number;
  deadline?: { setter: number; cutoff: number };
  members: Member[];
  lines: Line[];
};
export type Receipt = {
  id: number;
  payer: number;
  orderedBy?: number;
  mode?: "external" | "stripe_test";
  status: "placed" | "paid" | "cancelled";
  basket: Basket;
  fee: number;
  created: string;
  expensePosted?: boolean;
  received: number[];
  revision?: string;
};
export const usd = (cents: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    cents / 100,
  );

export function lineWeight(line: Line, id: number) {
  if (!line.shared) return Number(id === line.owner);
  if (line.memberIds && !line.memberIds.includes(id)) return 0;
  return line.weights?.[id] ?? 100;
}
export function blocked(b: Basket) {
  return b.lines.some(
    (l) =>
      (l.actualCents ?? l.unit * l.quantity) > 0 &&
      !b.members.some((m) => lineWeight(l, m.id) > 0),
  );
}
export function usageWeight(l: Line, p: Usage, at: number) {
  const name = l.name.toLowerCase().replace(/[^a-z0-9]+/g, " ");
  const meat =
    /\b(beef|pork|ham|bacon|chicken|meat|turkey|lamb|goat|fish|salmon|tuna|shrimp|prawns?|sausage|pepperoni|mutton|seafood)\b/.test(
      name,
    );
  const fresh =
    l.perishable ??
    (meat ||
      /\b(milk|eggs?|yogurt|bread|cheese|butter|fruit|vegetables?|paneer|spinach|onions?|tomato(?:es)?|bananas?|apples?)\b/.test(
        name,
      ));
  if (fresh && p.awayUntil > at) return 0;
  if (
    p.vegan &&
    !/\bvegan\b/.test(name) &&
    (meat ||
      /\b(eggs?|cheese|ghee|paneer|honey|yogurt|cream|mozzarella)\b/.test(
        name,
      ) ||
      (/\b(milk|butter)\b/.test(name) &&
        !/\b(almond|oat|soy|coconut|peanut|cashew)\b/.test(name)))
  )
    return 0;
  if (
    p.halal &&
    (/\b(pork|bacon|ham|alcohol|wine|beer)\b/.test(name) ||
      (meat && (!/\bhalal\b/.test(name) || /non halal/.test(name))))
  )
    return 0;
  if (
    p.exclude.some((word) =>
      name.includes(word.toLowerCase().replace(/[^a-z0-9]+/g, " ")),
    )
  )
    return 0;
  return (
    (p.rates[l.productId] ?? 100) * (1 + (p.guestUntil > at ? p.guests : 0))
  );
}
export function capFor(l: Line) {
  const q = l.consent?.quote;
  return q?.accepted ? q.unit : (l.consent?.cap ?? l.unit);
}

// A payer can report an actual store overcharge without authorizing it
// against the household. The original gross charge remains on the checklist.
export function recordCharge(l: Line, charged: number): Line {
  const limit = capFor(l) * l.quantity;
  if (!l.consent || charged <= limit) return { ...l, actualCents: charged };
  return {
    ...l,
    actualCents: limit,
    delivery: {
      quantity: l.quantity,
      charged,
      wrong: "",
      filed: false,
      refunded: 0,
    },
  };
}
export function discrepancy(l: Line, d: Delivery) {
  const planned = l.quantity * l.unit;
  const accepted = d.wrong ? 0 : d.quantity;
  const eligible = Math.min(
    accepted * (accepted === l.quantity ? capFor(l) : l.unit),
    d.charged,
  );
  const claim = Math.max(0, d.charged - eligible - d.refunded);
  return {
    planned,
    delta: d.charged - planned,
    claim,
    net: Math.min(eligible, d.charged - d.refunded),
  };
}

export function split(basket: Basket, fee = 0) {
  const members = [...basket.members].sort((a, b) => a.id - b.id);
  const shares = members.map((m) => ({ ...m, cents: 0 }));
  const byId = new Map(shares.map((s) => [s.id, s]));
  const pools = new Map<
    string,
    { amount: number; people: typeof shares; weights: number[] }
  >();
  let total = 0;
  if (
    !Number.isSafeInteger(fee) ||
    fee < 0 ||
    !members.length ||
    byId.size !== members.length
  )
    throw Error("Invalid split");
  for (const line of basket.lines) {
    const owner = byId.get(line.owner);
    if (
      !owner ||
      !Number.isSafeInteger(line.unit) ||
      line.unit < 0 ||
      !Number.isSafeInteger(line.quantity) ||
      line.quantity < 1
    )
      throw Error("Invalid cart item");
    const cents = line.actualCents ?? line.unit * line.quantity;
    if (!Number.isSafeInteger(cents) || cents < 0)
      throw Error("Invalid receipt amount");
    total += cents;
    if (!line.shared) {
      owner.cents += cents;
      continue;
    }
    const ids = line.memberIds ?? members.map((m) => m.id);
    const people = shares.filter((s) => ids.includes(s.id));
    if (!ids.length || ids.length !== people.length)
      throw Error("Invalid split participants");
    const weights = people.map((p) => lineWeight(line, p.id));
    if (!weights.some(Boolean)) {
      if (!cents) continue;
      throw Error("No eligible participants");
    }
    const key = people.map((p, i) => p.id + "=" + weights[i]).join(",");
    const allocation = pools.get(key) ?? { amount: 0, people, weights };
    allocation.amount += cents;
    pools.set(key, allocation);
  }
  if (!Number.isSafeInteger(total + fee) || total + fee > 2147483647)
    throw Error("Invalid order total");
  // Pool common items before rounding. Stable member IDs break penny ties.
  function distribute(
    amount: number,
    people: typeof shares,
    weights = people.map(() => 1),
  ) {
    if (!amount) return;
    const sum = weights.reduce((a, b) => a + b, 0);
    if (!sum) throw Error("No participants");
    let left = amount;
    const fractions = people
      .map((p, i) => {
        const scaled = weights[i] * amount;
        const base = Math.floor(scaled / sum);
        p.cents += base;
        left -= base;
        return { p, rest: scaled % sum };
      })
      .sort((a, b) => b.rest - a.rest || a.p.id - b.p.id);
    for (const { p } of fractions.slice(0, left)) p.cents++;
  }
  for (const { amount, people, weights } of pools.values())
    distribute(amount, people, weights);
  distribute(
    fee,
    shares.filter((s) => s.cents > 0 || (!total && s.id === basket.feeOwner)),
  );
  return { total: total + fee, shares };
}
export function outstanding(order: Receipt) {
  if (
    order.status !== "paid" ||
    !order.expensePosted ||
    order.mode === "stripe_test"
  )
    return [];
  return split(order.basket, order.fee).shares.filter(
    (s) =>
      s.cents > 0 && s.id !== order.payer && !order.received.includes(s.id),
  );
}
export function balances(orders: Receipt[], user: number) {
  const result = new Map<number, Member & { cents: number }>();
  for (const o of orders.filter((order) => order.mode !== "stripe_test"))
    for (const share of outstanding(o)) {
      if (o.payer !== user && share.id !== user) continue;
      const other =
        o.payer === user
          ? share
          : o.basket.members.find((m) => m.id === o.payer)!;
      const cents =
        (result.get(other.id)?.cents ?? 0) +
        (o.payer === user ? share.cents : -share.cents);
      result.set(other.id, { id: other.id, name: other.name, cents });
    }
  return [...result.values()].filter((x) => x.cents);
}
