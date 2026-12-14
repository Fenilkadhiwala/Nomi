import { pool } from "../lib/db/pool";
import { type Receipt, type Member } from "./expense.service";

type Entry = {
  id: number;
  payer: number;
  fee: number;
  received: number[];
  shares: { id: number; cents: number }[];
};
type GroupRow = {
  id: number;
  name: string;
  members: Member[];
  expenses: Entry[];
};

export function summarizeExpenses(rows: GroupRow[], user: number) {
  const people = new Map<
    number,
    Member & {
      cents: number;
      groups: { id: number; name: string; cents: number }[];
    }
  >();
  for (const g of rows) {
    for (const member of g.members) {
      if (member.id === user) continue;
      if (!people.has(member.id))
        people.set(member.id, { ...member, cents: 0, groups: [] });
    }
  }
  const groups = rows.map((g) => {
    const net = new Map<number, number>();
    let total = 0;
    for (const order of g.expenses) {
      for (const share of order.shares) {
        total += share.cents;
        if (share.id === order.payer || order.received.includes(share.id))
          continue;
        if (user !== order.payer && user !== share.id) continue;
        const other = user === order.payer ? share.id : order.payer;
        const amount = user === order.payer ? share.cents : -share.cents;
        net.set(other, (net.get(other) ?? 0) + amount);
      }
    }
    for (const member of g.members) {
      const person = people.get(member.id);
      if (!person) continue;
      const cents = net.get(member.id) ?? 0;
      person.cents += cents;
      person.groups.push({ id: g.id, name: g.name, cents });
    }
    return {
      id: g.id,
      name: g.name,
      count: g.expenses.length,
      total,
      members: g.members.length,
    };
  });
  const list = [...people.values()].sort(
    (a, b) =>
      Math.abs(b.cents) - Math.abs(a.cents) ||
      a.name.localeCompare(b.name) ||
      a.id - b.id,
  );
  return { people: list, groups };
}

// Each query checks current membership using the authenticated account.
// Group chat and agent prompts must never receive the cross-group summary.
const scope = `FROM public.household_groups g
 JOIN public.household_group_members mine ON mine.group_id=g.id AND mine.user_id=$1`;
const posted = `o.group_id=g.id AND o.status='paid' AND o.payment_mode<>'stripe_test'
 AND EXISTS (SELECT 1 FROM public.nomi_expense_shares WHERE order_id=o.id)`;
const received = `ARRAY(SELECT member_id FROM public.nomi_repayments WHERE order_id=o.id)`;

export async function expenseOverview(user: number) {
  const { rows } = await pool.query<GroupRow>(
    `
 SELECT g.id,g.name,
 (SELECT jsonb_agg(jsonb_build_object('id',u.id,'name',u.name) ORDER BY u.id)
 FROM public.household_group_members gm JOIN public.users u ON u.id=gm.user_id
 WHERE gm.group_id=g.id) AS members,
 COALESCE((SELECT jsonb_agg(jsonb_build_object('id',o.id,'payer',o.payer_id,'received',${received},'fee',o.fee_cents,
 'shares',s.shares))
 FROM public.nomi_orders o
 LEFT JOIN LATERAL (SELECT jsonb_agg(jsonb_build_object('id',member_id,'cents',cents)) AS shares
 FROM public.nomi_expense_shares WHERE order_id=o.id) s ON true
 WHERE ${posted}),'[]'::jsonb) AS expenses
 ${scope}
 ORDER BY g.is_default DESC,lower(g.name),g.id`,
    [user],
  );
  return summarizeExpenses(rows, user);
}
export type Overview = Awaited<ReturnType<typeof expenseOverview>>;

export async function groupExpenses(user: number, group: number) {
  const { rows } = await pool.query<{
    id: number;
    name: string;
    orders: Receipt[];
  }>(
    `
 SELECT g.id,g.name,COALESCE((SELECT jsonb_agg(jsonb_build_object(
 'id',o.id,'payer',o.payer_id,'orderedBy',o.ordered_by,'mode',o.payment_mode,
 'basket',coalesce(o.receipt,o.basket),'status',o.status,'fee',o.fee_cents,
 'expensePosted',true,'created',o.created_at,'received',${received}) ORDER BY o.paid_at DESC,o.id DESC)
 FROM public.nomi_orders o WHERE ${posted}),'[]'::jsonb) AS orders
 ${scope} WHERE g.id=$2`,
    [user, group],
  );
  return rows[0] ?? null;
}
