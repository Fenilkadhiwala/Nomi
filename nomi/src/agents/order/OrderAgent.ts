import { shopping } from "../../services/order.service";
import { split, usd } from "../../services/expense.service";
import type { AgentContext } from "../../types/agentContext";
export class OrderAgent {
  async run(ctx: AgentContext) {
    const { basket, orders } = await shopping(ctx);
    const recent = orders
      .slice(0, 5)
      .map(
        (o) =>
          `- #${o.id} · ${o.status} · ${usd(split(o.basket, o.fee).total)} · ${o.basket.members.find((m) => m.id === o.payer)?.name}`,
      );
    const cart = basket.lines.length
      ? `The group cart has ${basket.lines.reduce((n, l) => n + l.quantity, 0)} items. Say “place order” to review the items and estimated shares in chat.`
      : "The group cart is empty.";
    return [
      cart,
      ...recent,
      "Open Orders to record a purchase or cancel your pending order. Nomi orders are internal. Use the private payment card in chat.",
    ].join("\n\n");
  }
}
