import {
  split,
  lineWeight,
  outstanding,
  type Basket,
  type Receipt,
} from "./expense.service";

export function cartShares(
  basket: Basket,
  changedLine?: number,
  detailed = false,
) {
  const { total, shares } = split(basket);
  const lines = basket.lines.filter((l) =>
    changedLine
      ? l.id === changedLine
      : detailed || !!l.memberIds || !!l.weights,
  );
  return {
    kind: "estimate" as const,
    total,
    shares,
    scope: changedLine ? ("item" as const) : ("cart" as const),
    everyoneCount: basket.lines.filter(
      (l) =>
        l.shared &&
        !l.memberIds &&
        basket.members.every((m) => lineWeight(l, m.id) > 0),
    ).length,
    allocations: lines.map((l) => ({
      product: detailed
        ? l.quantity +
          " × " +
          l.name +
          " · $" +
          ((l.quantity * l.unit) / 100).toFixed(2)
        : l.name,
      people: shares.filter((m) => lineWeight(l, m.id) > 0).map((m) => m.name),
    })),
  };
}

export function orderShares(order: Receipt, postedNow = false) {
  const { total, shares } = split(order.basket, order.fee);
  return {
    kind: order.expensePosted ? ("posted" as const) : ("proposal" as const),
    order: order.id,
    payer: shares.find((s) => s.id === order.payer)!,
    total,
    shares: shares.filter((s) => s.cents > 0),
    postedNow,
    outstanding: order.expensePosted ? outstanding(order) : [],
  };
}
export type ShareCard =
  ReturnType<typeof cartShares> | ReturnType<typeof orderShares>;
