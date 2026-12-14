export type Member = { id: number; name: string };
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
};
export type Basket = {
  cartId: number | null;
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
};
export const usd = (cents: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    cents / 100,
  );

export function split(basket: Basket, fee = 0) {
  const members = [...basket.members].sort((a, b) => a.id - b.id);
  const shares = members.map((m) => ({ ...m, cents: 0 }));
  const byId = new Map(shares.map((s) => [s.id, s]));
  const pools = new Map<string, { amount: number; people: typeof shares }>();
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
    const key = people.map((p) => p.id).join(",");
    const allocation = pools.get(key) ?? { amount: 0, people };
    allocation.amount += cents;
    pools.set(key, allocation);
  }
  if (!Number.isSafeInteger(total + fee) || total + fee > 2147483647)
    throw Error("Invalid order total");
  // Pool common items before rounding. Stable member IDs break penny ties.
  function distribute(amount: number, people: typeof shares) {
    if (amount && !people.length) throw Error("No participants");
    people.forEach(
      (p, i) =>
        (p.cents +=
          Math.floor(amount / people.length) +
          Number(i < amount % people.length)),
    );
  }
  for (const { amount, people } of pools.values()) distribute(amount, people);
  distribute(
    fee,
    shares.filter((s) => s.cents > 0),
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
