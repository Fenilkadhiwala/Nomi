import {
  split,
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
    changedLine ? l.id === changedLine : detailed || !!l.memberIds,
  );
  return {
    kind: "estimate" as const,
    total,
    shares,
    scope: changedLine ? ("item" as const) : ("cart" as const),
    everyoneCount: basket.lines.filter((l) => l.shared && !l.memberIds).length,
    allocations: lines.map((l) => ({
      product: detailed
        ? l.quantity +
          " × " +
          l.name +
          " · $" +
          ((l.quantity * l.unit) / 100).toFixed(2)
        : l.name,
      people: shares
        .filter((m) =>
          l.shared
            ? !l.memberIds || l.memberIds.includes(m.id)
            : m.id === l.owner,
        )
        .map((m) => m.name),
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
