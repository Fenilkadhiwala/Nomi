import { shopping } from "../../services/order.service";
import { balances, usd, outstanding } from "../../services/expense.service";
import type { AgentContext } from "../../types/agentContext";
export class ExpenseAgent {
  async run(ctx: AgentContext) {
    const { orders } = await shopping(ctx);
    const net = balances(orders, ctx.userId).map((b) =>
      b.cents > 0
        ? `${b.name} owes you ${usd(b.cents)}.`
        : `You owe ${b.name} ${usd(-b.cents)}.`,
    );
    const lines = orders
      .filter((o) => o.mode !== "stripe_test")
      .flatMap((o) =>
        outstanding(o).map(
          (s) =>
            `- #${o.id} · ${s.name} owes ${o.basket.members.find((m) => m.id === o.payer)?.name} ${usd(s.cents)}`,
        ),
      );
    return [
      net.join(" ") || "Your net balance is zero.",
      ...lines.slice(0, 10),
      lines.length
        ? "See Expenses for all receipts. The payer can confirm repayments there."
        : "There are no outstanding expenses for paid orders.",
    ].join("\n\n");
  }
}
