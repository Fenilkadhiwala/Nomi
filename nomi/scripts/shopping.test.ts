import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import pg from "pg";
import {
  type Basket,
  type Receipt,
  split,
  balances,
  outstanding,
} from "../src/services/expense.service";
import {
  shopping,
  addRecipeProducts,
  actionSchema,
  fingerprint,
} from "../src/services/order.service";
import { productLinks } from "../src/services/product-links";
import { pool } from "../src/lib/db/pool";
import { builder } from "../src/lib/graph/builder";
import { getConversationHistory } from "../src/lib/memory/conversation/conversationMemory";
import { pushChat } from "../src/services/chat-push";
import { llm } from "../src/lib/langchain/chat";
import { MemoryAgent } from "../src/agents/memory/MemoryAgent";
import { searchProducts } from "../src/repositories/product.repository";
const b: Basket = {
  cartId: 1,
  members: [3, 1, 2].map((id) => ({ id, name: String(id) })),
  lines: [
    {
      id: 1,
      productId: 1,
      name: "Milk",
      unit: 250,
      quantity: 2,
      owner: 1,
      shared: false,
    },
    {
      id: 2,
      productId: 1,
      name: "Milk",
      unit: 250,
      quantity: 1,
      owner: 2,
      shared: false,
    },
    {
      id: 3,
      productId: 3,
      name: "Oil",
      unit: 100,
      quantity: 1,
      owner: 3,
      shared: true,
    },
  ],
};
const paid: Receipt = {
  id: 1,
  payer: 1,
  status: "paid",
  expensePosted: true,
  basket: b,
  fee: 5,
  created: "",
  received: [],
};
test("same product, distinct owners, shared remainder and fees", () => {
  assert.deepEqual(
    split(b, 5).shares.map((s) => s.cents),
    [536, 285, 34],
  );
  for (let i = 0; i < 500; i++) {
    const result = split(b, i);
    assert.equal(
      result.shares.reduce((n, s) => n + s.cents, 0),
      850 + i,
    );
  }
});
test("actual receipt replaces estimates and skips unavailable items", () => {
  const actual = {
    ...b,
    lines: b.lines.map((l, i) => ({ ...l, actualCents: [0, 315, 0][i] })),
  };
  assert.deepEqual(
    split(actual, 20).shares.map((s) => s.cents),
    [0, 335, 0],
  );
  assert.throws(() => split({ ...b, members: b.members.slice(1) }));
  assert.throws(() => split(b, -1));
  assert.throws(() => split(b, 0.1));
});
test("paid only, no self debt, repayments and reverse balances", () => {
  assert.deepEqual(outstanding({ ...paid, status: "cancelled" }), []);
  assert.deepEqual(outstanding({ ...paid, status: "placed" }), []);
  assert.deepEqual(
    outstanding({ ...paid, received: [2] }).map((s) => s.id),
    [3],
  );
  assert.equal(balances([paid], 2)[0].cents, -285);
  assert.equal(
    balances([paid, { ...paid, id: 2, payer: 2 }], 1).find((x) => x.id === 2)
      ?.cents,
    -251,
  );
});
test("cart revision covers group members, pricing and quantities", () => {
  for (const other of [
    { ...b, members: b.members.slice(1) },
    { ...b, lines: b.lines.map((l) => ({ ...l, unit: 300 })) },
    { ...b, lines: b.lines.map((l) => ({ ...l, quantity: 3 })) },
  ])
    assert.notEqual(fingerprint(b), fingerprint(other));
  assert.equal(actionSchema.safeParse({ kind: "checkout" }).success, false);
  assert.equal(
    actionSchema.safeParse({ kind: "paid", order: 1, fee: 0, totals: [-1] })
      .success,
    false,
  );
  assert.equal(
    actionSchema.safeParse({ kind: "add", unit: 20, quantity: 0, product: 1 })
      .success,
    false,
  );
});
test("retailer paths give search terms only", () => {
  assert.deepEqual(
    productLinks(
      "https://www.walmart.com/ip/Whole-Milk/123?track=a https://www.costco.com/olive-oil.product.132.html https://www.instacart.com/products/123-white-bread",
    ),
    ["Whole Milk", "olive oil", "white bread"],
  );
  assert.deepEqual(
    productLinks(
      "https://walmart.com.example.com/ip/tea https://example.com/products/beans",
    ),
    [],
  );
  assert.deepEqual(productLinks("https://walmart.com/ip/123"), [""]);
});

test("reply context preserves the complete original message for follow-ups", async (t) => {
  const original = "Add bread, milk, pasta, cheese, paneer, onions, tomatoes, potatoes all in common";
  t.mock.method(pool, "query", async (sql: string) => {
    if (sql.includes("SELECT m.content"))
      return { rows: [{ author: "Fenil", content: original, role: "user", metadata: {}, original: null }] };
    return { rows: [] };
  });
  const reference = await chatReference("group_4", 4, "Add these", "42");
  assert.equal(reference.metadata.quote?.content, original);
  assert.equal(reference.repeat?.items.length, 8);
  assert.equal(reference.repeat?.items[0]?.itemHint, "bread");
  assert.equal(reference.repeat?.shared, true);
});

test("catalog search normalizes common typos and allows a matching word", async (t) => {
  let args: unknown[] = [];
  t.mock.method(pool, "query", async (_sql: string, queryArgs: unknown[]) => {
    args = queryArgs;
    return { rows: [{ id: 1, name: "Secret Schezwan Chutney", brand: "Ching's", category: "condiments", pack_size: "250 g bottle", price_cents: 449, image_url: null, keywords: ["schezwan", "chutney"], search_text: "ching's secret schezwan chutney", score: 0.1 }] };
  });
  const results = await searchProducts("sizwan chuteny");
  assert.equal(args[0], "schezwan chutney");
  assert.equal(results[0]?.name, "Secret Schezwan Chutney");
});
test("migration creates only shopping objects without requiring ownership or references on existing tables", async () => {
  const sql = await readFile("scripts/shopping.sql", "utf8");
  assert.doesNotMatch(sql, /(?:ALTER\s+TABLE|REFERENCES)\s+public\.(?!nomi_)/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public.nomi_shared_lines/i);
});
// Use a separate schema on the explicitly selected test database. Never touch application tables.
test(
  "Postgres checkout, authorization, payment, repayment and cancellation",
  { skip: !process.env.NOMI_TEST_DATABASE_URL },
  async (t) => {
    const db = new pg.Client({
      connectionString: process.env.NOMI_TEST_DATABASE_URL,
    });
    await db.connect();
    const schema = "test_" + randomUUID().replaceAll("-", "");
    const query = (sql: string, params?: unknown[]) =>
      db.query(sql.replaceAll("public.", schema + "."), params);
    try {
      await db.query("CREATE SCHEMA " + schema);
      await db.query("SET search_path TO " + schema);
      await db.query(`CREATE TABLE users(id serial primary key,name text);
 CREATE TABLE household_groups(id serial primary key,name text default 'Home');
 CREATE TABLE user_sessions(id serial primary key,user_id int,revoked_at timestamptz,expires_at timestamptz);
 CREATE TABLE messages(id serial primary key,thread_id text,sender_id text,content text,role text,metadata jsonb,created_at timestamptz default now());
 CREATE TABLE household_group_members(group_id int,user_id int);
 CREATE TABLE products(id serial primary key,brand text,name text,pack_size text,price_cents int,image_url text,keywords text[]);
 CREATE TABLE carts(id serial primary key,group_id int,status text,updated_at timestamptz);
 CREATE UNIQUE INDEX active ON carts(group_id) WHERE status='active';
 CREATE TABLE cart_items(id serial primary key,cart_id int,product_id int,added_by int,quantity int,updated_at timestamptz,unique(cart_id,product_id,added_by));
 INSERT INTO users VALUES(1,'A'),(2,'B');
 INSERT INTO household_groups VALUES(1);
 INSERT INTO household_group_members VALUES(1,1),(1,2);
 INSERT INTO products VALUES(1,'','Milk','',200,null);`);
      const migration = await readFile("scripts/shopping.sql", "utf8");
      await query(migration);
      await query(migration);
      await query(await readFile("scripts/consent.sql","utf8"));
      t.mock.method(pool, "connect", async () => ({ query, release() {} }));
      t.mock.method(pool, "query", query);
      await query(await readFile("scripts/migrations/chat-push.sql", "utf8"));
      await db.query(`INSERT INTO user_sessions VALUES
        (1,1,NULL,now()+interval '1 day'),(2,2,NULL,now()+interval '1 day'),
        (3,2,now(),now()+interval '1 day'),(4,2,NULL,now()-interval '1 day'),
        (5,87,NULL,now()+interval '1 day');
        INSERT INTO chat_push_devices SELECT id,'device-'||id FROM user_sessions;`);
      const pushes: {to: string; data: unknown; body: string}[] = [];
      t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
        const batch = JSON.parse(String(init.body));
        pushes.push(...batch);
        return Response.json({data: batch.map(() => ({status:"ok"}))});
      });
      const a = { groupId: 1, userId: 1 },
        other = { ...a, userId: 2 };
      await assert.rejects(shopping({ ...a, userId: 3 }), /denied/);
      const add = { kind: "add", product: 1, quantity: 1, unit: 200 } as const;
      const old = await shopping(other, add);
      const updated = await shopping(a, add);
      await assert.rejects(
        shopping(a, {
          kind: "edit",
          line: 1,
          quantity: 0,
          shared: false,
          version: updated.version,
        }),
        /own items/,
      );
      await assert.rejects(
        shopping(a, { kind: "review", version: old.version }),
        /changed/,
      );
      const edit = {
        kind: "edit",
        line: 1,
        quantity: 1,
        shared: true,
        version: updated.version,
      } as const;
      const shared = await shopping(other, edit);
      assert.deepEqual(
        shared.basket.lines.map((l) => l.shared),
        [true, false],
      );
      const personal = await shopping(other, {
        ...edit,
        version: shared.version,
        shared: false,
      });
      assert.deepEqual(
        personal.basket.lines.map((l) => l.shared),
        [false, false],
      );
      async function approval(version: string) {
        const opened = await shopping(other, { kind: "review", version });
        const token = opened.review!.token;
        await assert.rejects(
          shopping(a, { kind: "continue", version, token }),
          /Only/,
        );
        await shopping(other, { kind: "continue", version, token });
        const claimed = await shopping(a, { kind: "claim", version, token });
        const approval = {
          kind: "checkout",
          token: claimed.review!.token,
          version,
          method: "card",
          approved: true,
        } as const;
        await assert.rejects(shopping(other, approval), /Only/);
        return approval;
      }
      let capped=personal;
      for(const l of personal.basket.lines)capped=await shopping({...a,userId:l.owner},{kind:"terms",version:capped.version,line:l.id,cap:250,rule:"ask"});
      const checkout = await approval(capped.version);
      const placed = await shopping(a, checkout);
      assert.equal(placed.basket.lines.length, 0);
      assert.equal(placed.orders.length, 1);
      assert.equal(placed.orders[0].orderedBy, 2);
      assert.equal(placed.orders[0].payer, 1);
      await assert.rejects(
        shopping(other, { kind: "split", order: 1 }),
        /pending/,
      );
      await assert.rejects(shopping(a, checkout), /changed/);
      const payment = {
        kind: "paid",
        order: 1,
        fee: 11,
        totals: [222, 201],
      } as const;
      await assert.rejects(
        shopping(other, { ...payment, totals: [222, 201] }),
        /Only/,
      );
      const result = await shopping(a, { ...payment, totals: [222, 201] });
      const chat = async (
        id: number,
        message: string,
        currentMessageId?: number,
      ) =>
        conversationContextStorage.run(
          {
            currentMessageId,
            currentUser: { id },
            group: { id: 1 },
          } as ConversationContext,
          () =>
            checkoutNode({
              groupId: 1,
              senderId: String(id),
              message,
            } as State),
        );
      assert.equal(result.posted, false);
      assert.deepEqual(outstanding(result.orders[0]), []);
      assert.deepEqual(balances(result.orders, 2), []);
      const proposal = (
        await db.query("SELECT metadata FROM messages ORDER BY id DESC LIMIT 1")
      ).rows[0].metadata.shareCard;
      assert.equal(proposal.kind, "proposal");
      assert.equal(proposal.order, 1);
      assert.equal(proposal.payer.id, 1);
      assert.equal(proposal.total, 434);
      for (const prompt of [
        "add expense for last order",
        "show split for order #1",
        "calculate split for order #1",
      ])
        assert.deepEqual((await chat(1, prompt)).shareCard, proposal);
      assert.match(
        (await chat(2, "confirm split for order #1")).lastResponse!,
        /Only the payer/,
      );
      await assert.rejects(
        shopping(a, { kind: "receive", order: 1, member: 2 }),
        /outstanding/,
      );
      assert.equal(
        (await db.query("SELECT * FROM nomi_expense_shares")).rowCount,
        0,
      );
      assert.equal(pushes.length, 0);
      const posted = (await chat(1, "confirm split for order #1")).shareCard;
      assert.ok(posted?.kind === "posted" && posted.postedNow);
      const repeated = (await chat(1, "confirm split for order #1")).shareCard;
      assert.ok(repeated?.kind === "posted" && !repeated.postedNow);
      assert.deepEqual(pushes.map((p) => p.to), ["device-2"]);
      assert.deepEqual(pushes[0].data, { type: "expense", orderId: 1, groupId: 1, userId: 2 });
      assert.match(pushes[0].body, /Expense added for order #1/);
      await pushChat(1, {sender_id:"1", role:"user",content:"confirm split for order #1"});
      await pushChat(1, {sender_id:"assistant", role:"assistant",content:"Posted",metadata:{shareCard:posted}});
      assert.equal(pushes.length,1);
      await pushChat(1, {sender_id:"1",role:"user",content:"Milk?"});
      assert.deepEqual(pushes[1].data,{type:"chat",groupId:1,userId:2});
      assert.equal(outstanding((await shopping(a)).orders[0])[0].cents, 227);
      assert.equal(
        (await shopping(other, { kind: "split", order: 1 })).posted,
        false,
      );
      assert.equal(
        (await db.query("SELECT * FROM nomi_expense_shares")).rowCount,
        2,
      );
      await assert.rejects(
        shopping(a, { ...payment, totals: [222, 201] }),
        /closed/,
      );
      const report = await shopping(other, {
        kind: "report",
        payee: "A",
        cents: 227,
        order: 1,
      });
      assert.deepEqual(report.claims, []);
      assert.equal((await shopping(a)).claims[0].cents, 227);
      assert.equal(outstanding(report.orders[0]).length, 1);
      const received = { kind: "receive", order: 1, member: 2 } as const;
      await assert.rejects(shopping(other, received), /Only/);
      assert.deepEqual(
        outstanding((await shopping(a, received)).orders[0]),
        [],
      );
      await assert.rejects(shopping(a, received), /outstanding/);
      const next = await shopping(a, add);
      await shopping(a, await approval(next.version));
      assert.equal(
        (await shopping(a, { kind: "cancel", order: 2 })).orders[0].status,
        "cancelled",
      );
      const choice = { ...add, choice: { message: 8, index: 0 } };
      await db.query(
        "INSERT INTO messages(thread_id,role,metadata) VALUES ('group_1','assistant',$1)",
        [
          {
            reply_to_message_id: 8,
            suggestions: [
              {
                sourceMessageId: 8,
                itemIndex: 0,
                groupId: 1,
                requestedByUserId: 1,
                itemHint: "milk",
                quantity: 1,
                products: [{ id: 1, price_cents: 200 }],
                expiresAt: new Date(Date.now() + 60000).toISOString(),
                shared: true,
                memberIds: [2],
              },
            ],
          },
        ],
      );
      await assert.rejects(shopping(other, choice), /expired/);
      await assert.rejects(shopping(a, { ...choice, quantity: 1000 }));
      await assert.rejects(
        shopping(a, { ...choice, quantity: 3, unit: 100 }),
        /expired/,
      );
      const adjusted = await shopping(a, { ...choice, quantity: 3 });
      assert.equal(adjusted.basket.lines[0].quantity, 3);
      assert.deepEqual(adjusted.basket.lines[0].memberIds, [2]);
      const selected = await shopping(a, {
        kind: "edit",
        line: adjusted.basket.lines[0].id,
        version: adjusted.version,
        quantity: 1,
      });
      assert.deepEqual(selected.basket.lines[0].memberIds, [2]);
      assert.equal(selected.basket.lines[0].imageUrl, "/api/product-image/1");
      await assert.rejects(shopping(a, choice), /Already selected/);
      assert.equal((await shopping(a)).basket.lines[0].quantity, 1);
      const everyone = await shopping(a, {
        kind: "common",
        version: selected.version,
        shared: true,
      });
      assert.deepEqual(
        split(everyone.basket).shares.map((p) => p.cents),
        [100, 100],
      );
      assert.match((await chat(1, "place order")).lastResponse!, /Review the/);
      assert.match((await chat(1, "Looks good")).lastResponse!, /Who will pay/);
      assert.match(
        (await chat(2, "I will make payment")).lastResponse!,
        /private checkout/,
      );
      const draft = await shopping(other);
      await shopping(other, {
        kind: "checkout",
        version: draft.version,
        token: draft.review!.token,
        approved: true,
        method: "card",
        address: "Example Avenue",
      });
      const order = (await shopping(a)).orders[0];
      assert.equal(order.orderedBy, 1);
      assert.equal(order.payer, 2);
      assert.ok(!JSON.stringify(order).includes("Example Avenue"));
      // Simulate a hosted session without making network calls or using provider credentials.
      const {
        rows: [attempt],
      } = await db.query(
        "UPDATE nomi_orders SET payment_mode='stripe_test',stripe_session='cs_test_demo' WHERE id=$1 RETURNING payment_attempt",
        [order.id],
      );
      await assert.rejects(
        shopping(other, { kind: "paid", order: order.id, fee: 0 }),
        /Stripe/,
      );
      const event = {
        id: "cs_test_demo",
        livemode: false,
        currency: "usd",
        mode: "payment",
        payment_status: "paid",
        status: "complete",
        metadata: { attempt: attempt.payment_attempt },
        amount_total: 200,
      };
      await reconcile({ ...event, amount_total: 1 });
      assert.equal((await shopping(a)).orders[0].status, "placed");
      await reconcile(event);
      await reconcile(event);
      assert.equal((await shopping(a)).orders[0].status, "paid");
      assert.match(
        (await chat(1, "Nomi, please add split for order #" + order.id))
          .lastResponse!,
        /Test payments cannot create expenses/,
      );
      assert.equal(
        (
          await db.query(
            "SELECT * FROM nomi_expense_shares WHERE order_id=$1",
            [order.id],
          )
        ).rowCount,
        0,
      );
      const command = (message: string) =>
        conversationContextStorage.run(
          {
            currentUser: { id: 2 },
            group: { id: 1, members: people },
            userMemories: [],
          } as unknown as ConversationContext,
          () =>
            shoppingCommandNode({
              message,
              groupId: 1,
              senderId: "2",
            } as State),
        );
      const personalOnly = await shopping(a, add);
      const line = personalOnly.basket.lines[0].id;
      const remove = {
        kind: "edit",
        line,
        quantity: 0,
        shared: false,
      } as const;
      await assert.rejects(
        shopping(other, { ...remove, version: personalOnly.version }),
        /own items/,
      );
      const subset = await shopping(a, {
        ...remove,
        quantity: 1,
        shared: true,
        memberIds: [1],
        version: personalOnly.version,
      });
      await assert.rejects(
        shopping(other, { ...remove, version: subset.version }),
        /own items/,
      );
      const common = await shopping(a, {
        kind: "common",
        shared: true,
        version: subset.version,
      });
      await assert.rejects(
        shopping(other, { ...remove, quantity: 2, version: common.version }),
        /own items/,
      );
      await command("Nomi, remove common milk");
      assert.equal((await shopping(a)).basket.lines.length, 0);
      const first = await shopping(a, { ...add, shared: true });
      const both = await shopping(other, add);
      await assert.rejects(
        shopping(other, { kind: "clear", version: first.version }),
        /changed/,
      );
      await shopping(a, { kind: "review", version: both.version });
      assert.equal((await shopping(a)).basket.lines.length, 2);
      await command("Clear my whole cart");
      const cleared = await shopping(a);
      assert.equal(cleared.basket.lines.length, 0);
      assert.equal(cleared.review, undefined);
      assert.deepEqual(cleared.orders, both.orders);
      assert.equal(
        (
          await db.query("SELECT * FROM nomi_shared_lines WHERE cart_id=$1", [
            both.basket.cartId,
          ])
        ).rowCount,
        0,
      );
      await shopping(a, add);
      await command("Yes please clear everything from cart");
      assert.equal((await shopping(a)).basket.lines.length, 0);

      // A card click has no separate user chat turn. A follow-up must edit only
      // that member's picked line, even with another shopper in the cart.
      await db.query(`UPDATE users SET name='Nabhi Shah' WHERE id=1;
        UPDATE users SET name='Fenil Kadhiwala' WHERE id=2;
        INSERT INTO users VALUES(3,'Fenil 42');
        INSERT INTO household_group_members VALUES(1,3);
        INSERT INTO products(id,brand,name,pack_size,price_cents) VALUES(2,'Gits','Soan Papdi','8.8 oz box',349);
        ALTER SEQUENCE messages_id_seq RESTART WITH 1000; ALTER TABLE cart_items ALTER COLUMN updated_at SET DEFAULT now()`);
      await shopping(a, add);
      const {
        rows: [source],
      } = await db.query(
        "INSERT INTO messages(thread_id,sender_id,role,content) VALUES('group_1','1','user','Do you have Soan Papdi?') RETURNING id",
      );
      await db.query(
        "INSERT INTO messages(thread_id,role,metadata) VALUES ('group_1','assistant',$1)",
        [
          {
            reply_to_message_id: source.id,
            suggestions: [
              {
                sourceMessageId: source.id,
                itemIndex: 0,
                groupId: 1,
                requestedByUserId: 1,
                itemHint: "soan papdi",
                quantity: 4,
                products: [{ id: 2, price_cents: 349 }],
                expiresAt: new Date(Date.now() + 60000).toISOString(),
              },
            ],
          },
        ],
      );
      await shopping(a, {
        kind: "add",
        product: 2,
        unit: 349,
        quantity: 1,
        choice: { message: source.id, index: 0 },
      });
      await shopping(other, add);
      const request = "Remember to split this one for me and Fenil Kadhiwala";
      const changed = (await chat(1, request, source.id + 2)).shareCard;
      assert.ok(changed?.kind === "estimate");
      assert.match(changed.allocations[0].product, /Soan Papdi/);
      assert.deepEqual(changed.allocations[0].people, [
        "Nabhi Shah",
        "Fenil Kadhiwala",
      ]);
      const v = await shopping(a);
      const selectedLine = v.basket.lines.find((l) => l.productId === 2)!;
      assert.equal(selectedLine.quantity, 1);
      assert.equal(selectedLine.shared, true);
      assert.deepEqual(selectedLine.memberIds, [1, 2]);
      assert.ok(
        v.basket.lines.filter((l) => l.productId !== 2).every((l) => !l.shared),
      );
      assert.deepEqual(
        split({ ...v.basket, lines: [selectedLine] }).shares.map(
          (s) => s.cents,
        ),
        [175, 174, 0],
      );
      assert.match(
        (await chat(1, "Split Soan Papdi with Fenil")).lastResponse!,
        /full names/,
      );
      assert.equal(
        (await chat(2, "Split Soan Papdi with Nabhi Shah")).shareCard?.kind,
        "estimate",
      );
      await db.query(
        "INSERT INTO messages(thread_id,sender_id,role,content) VALUES('group_1','1','user','Another question')",
      );
      assert.match(
        (await chat(1, request, source.id + 4)).lastResponse!,
        /product name/,
      );
      assert.equal((await shopping(a)).version, v.version);
      assert.equal(
        (await chat(1, "This Soan Papdi is for me and Fenil 42")).shareCard
          ?.kind,
        "estimate",
      );
      assert.deepEqual(
        (await shopping(a)).basket.lines.find((l) => l.productId === 2)
          ?.memberIds,
        [1, 3],
      );
      await shopping(a, {
        kind: "clear",
        version: (await shopping(a)).version,
      });
      const groceries = [
        ["Paper Towels", 999, 1],
        ["Raw Sugar", 250, 2],
        ["Salt", 249, 2],
        ["Classic White Bread", 349, 2],
        ["Large Eggs", 429, 2],
        ["Bananas", 69, 10],
        ["Tomato Ketchup", 549, 1],
        ["Alphonso Mango Ice Cream", 729, 2],
      ] as const;
      for (const [i, [name, unit, quantity]] of groceries.entries()) {
        await db.query(
          "INSERT INTO products(id,name,price_cents,image_url) VALUES($1,$2,$3,$4)",
          [20 + i, name, unit, "/api/product-image/" + (20 + i)],
        );
        await shopping(i < 3 ? a : other, {
          kind: "add",
          product: 20 + i,
          unit,
          quantity,
          shared: i < 3,
        });
      }
      const listed = await chat(2, "Done, just list my cart");
      assert.equal(listed.cartSnapshot?.lines.length, 8);
      assert.ok(listed.cartSnapshot?.lines.every((l) => l.imageUrl));
      assert.equal(split(listed.cartSnapshot!).total, 6250);
      await db.query("UPDATE products SET name='Rye Bread' WHERE id=20");
      const beforeChoice = await shopping(a);
      const question = await chat(1, "bread for me");
      assert.ok(question.splitChoice);
      assert.match(question.lastResponse!, /Rye Bread/);
      assert.match(question.lastResponse!, /Classic White Bread/);
      assert.equal((await shopping(a)).version, beforeChoice.version);
      const followUp = await conversationContextStorage.run(
        { currentUser: { id: 1 }, group: { id: 1 } } as ConversationContext,
        () =>
          checkoutNode({
            groupId: 1,
            senderId: "1",
            message: "the second one",
            splitChoice: question.splitChoice,
          } as State),
      );
      assert.ok(followUp.shareCard?.kind === "estimate");
      assert.equal(
        followUp.shareCard.allocations[0].product,
        "Classic White Bread",
      );
      assert.deepEqual(
        (await shopping(a)).basket.lines[0],
        beforeChoice.basket.lines[0],
      );
      await db.query("UPDATE products SET name='Paper Towels' WHERE id=20");
      const partial = await chat(1, "Bread for me, eggs for me and @Fenil 42");
      assert.equal(partial.shareCard?.kind, "estimate");
      const preview = await shopping(a);
      assert.deepEqual(preview.basket.lines[3].memberIds, [1]);
      assert.deepEqual(preview.basket.lines[4].memberIds, [1, 3]);
      assert.deepEqual(preview.basket.lines[5], listed.cartSnapshot!.lines[5]);
      const currentEstimate = (
        await chat(1, "Show me expenese spliting so far for this order")
      ).shareCard;
      assert.ok(currentEstimate?.kind === "estimate");
      assert.equal(currentEstimate.allocations.length, 8);
      assert.equal(
        currentEstimate.shares.reduce((n, m) => n + m.cents, 0),
        6250,
      );
      assert.equal((await shopping(a)).version, preview.version);
      await chat(1, "Bread and eggs for everyone");
      await chat(
        2,
        "Okay Nomi, you can place the order. I will pay for this one",
      );
      const oldReview = (await shopping(other)).review!;
      assert.equal(oldReview.phase, "review");
      const fixed = await chat(
        2,
        "Nomi, only eggs are in between Nabhi and Fenil 42, everything else Is common Okay?",
      );
      assert.equal(fixed.shareCard?.kind, "estimate");
      const corrected = await shopping(other);
      assert.equal(corrected.review?.phase, "review");
      assert.notEqual(corrected.review?.token, oldReview.token);
      assert.deepEqual(
        split(corrected.basket).shares.map((s) => s.cents),
        [2227, 1797, 2226],
      );
      assert.deepEqual(corrected.basket.lines[4].memberIds, [1, 3]);
      assert.ok(
        corrected.basket.lines.every(
          (l) => l.shared && (l.productId === 24 || !l.memberIds),
        ),
      );
      await chat(
        2,
        "Nomi everything is for common, just eggs are for Nabhi and Fenil 42.",
      );
      assert.equal((await shopping(a)).version, corrected.version);
      for (const invalid of [
        "everything is common except eggs",
        "Everything is common except eggs for Fenil",
        "everything is common except oats for Nabhi",
      ]) {
        assert.match((await chat(2, invalid)).lastResponse!, /No cart change/);
        assert.equal((await shopping(a)).version, corrected.version);
      }
      const more = await shopping({...a,userId:corrected.basket.lines[4].owner}, {
        kind: "edit",
        line: corrected.basket.lines[4].id,
        quantity: 3,
        version: corrected.version,
      });
      assert.deepEqual(more.basket.lines[4].memberIds, [1, 3]);
      assert.equal(more.review, undefined);
      assert.equal(split(more.basket).total, 6679);
      await chat(
        2,
        "Everything is common except bread and eggs for Nabhi and Fenil 42",
      );
      assert.deepEqual((await shopping(a)).basket.lines[3].memberIds, [1, 3]);

      // Reproduce the phone conversation with three human members.
      await shopping(a, {
        kind: "clear",
        version: (await shopping(a)).version,
      });
      await db.query(`UPDATE users SET name='Jeet Dave' WHERE id=1;
        UPDATE users SET name='Aarav Patel' WHERE id=2;
        UPDATE users SET name='Riya Shah' WHERE id=3;`);
      for (const [product, name, unit, quantity] of [
        [30, "Chicken Thighs", 749, 2],
        [31, "Penne Pasta", 129, 3],
        [32, "Amul Butter", 1299, 3],
      ] as const) {
        await db.query(
          "INSERT INTO products(id,name,price_cents) VALUES($1,$2,$3)",
          [product, name, unit],
        );
        await shopping(a, { kind: "add", product, unit, quantity });
      }
      await chat(1, "Place the order");
      const original = (await shopping(a)).review!;
      for (const message of butterRequests) {
        const card = (await chat(1, message)).shareCard;
        assert.ok(card?.kind === "estimate", message);
        assert.deepEqual(card.allocations, [
          { product: "Amul Butter", people: ["Aarav Patel", "Riya Shah"] },
        ]);
        assert.deepEqual(
          card.shares.map((s) => s.cents),
          [1885, 1949, 1948],
        );
      }
      const beforeConflict = await shopping(a);
      await chat(1, "Nomi, split butter differently");
      assert.equal((await shopping(a)).version, beforeConflict.version);
      const conflict = await chat(
        1,
        "I won't have butter so it's for Jeet and Riya",
      );
      assert.match(conflict.lastResponse!, /No cart change/);
      assert.equal((await shopping(a)).version, beforeConflict.version);
      const revised = beforeConflict.review!;
      assert.equal(revised.phase, "review");
      assert.notEqual(revised.token, original.token);
      const allShared = (await chat(1, commonOrder)).shareCard;
      assert.deepEqual(
        allShared?.shares.map((s) => s.cents),
        [1928, 1927, 1927],
      );
      const reviewBeforeException = (await shopping(a)).review!;
      const estimate = (await chat(1, commonSplitRequest)).shareCard;
      assert.ok(estimate?.kind === "estimate");
      assert.equal(estimate.everyoneCount, 2);
      assert.deepEqual(estimate.allocations, [
        { product: "Amul Butter", people: ["Aarav Patel", "Riya Shah"] },
      ]);
      assert.deepEqual(
        estimate?.shares.map((s) => s.cents),
        [629, 2577, 2576],
      );
      const dinner = await shopping(a);
      assert.equal(dinner.review?.phase, "review");
      assert.notEqual(dinner.review?.token, reviewBeforeException.token);
      for (const invalid of [
        "Butter for Aarav and Unknown, everything else in common split",
        "Butter for Aarav and Riya, rest in common split except pasta",
        "Everything else in common split",
      ]) {
        assert.match((await chat(1, invalid)).lastResponse!, /No cart change/);
        assert.equal((await shopping(a)).version, dinner.version);
      }
      await chat(1, butterException);
      assert.equal((await shopping(a)).review?.token, dinner.review?.token);
      await chat(1, "Looks good");
      await chat(1, "I'll pay");
      const approved = await shopping(a);
      const placedDinner = await shopping(a, {
        kind: "checkout",
        version: dinner.version,
        token: approved.review!.token,
        method: "card",
        approved: true,
      });
      const paidDinner = await shopping(a, {
        kind: "paid",
        order: placedDinner.orders[0].id,
        fee: 0,
        totals: [1498, 387, 3897],
      });
      const dinnerCard = (
        await chat(1, "show split for order #" + paidDinner.orders[0].id)
      ).shareCard;
      assert.equal(dinnerCard?.kind, "proposal");
      assert.deepEqual(dinnerCard?.shares, estimate?.shares);
      assert.equal(dinnerCard?.total, 5782);
      const dinnerId = paidDinner.orders[0].id;
      const saved = (await chat(1, "confirm split for order #" + dinnerId))
        .shareCard;
      assert.equal(saved?.kind, "posted");
      const ledger = await db.query(
        "SELECT cents FROM nomi_expense_shares WHERE order_id=$1 ORDER BY member_id",
        [dinnerId],
      );
      assert.deepEqual(
        ledger.rows.map((r) => r.cents),
        [629, 2577, 2576],
      );

      // Simulate the mobile messages through the real graph, database and
      // review. Only the external caption writer is needed for these turns.
      for (const [product, name, unit, quantity] of [
        [40, "Wonder Classic White Bread 20 oz loaf", 349, 2],
        [41, "Silk Almond Milk Original 1/2 gal", 399, 4],
        [42, "Land O'Lakes Salted Butter 1 lb", 549, 2],
      ] as const) {
        await db.query(
          "INSERT INTO products(id,name,price_cents) VALUES($1,$2,$3)",
          [product, name, unit],
        );
        await shopping(a, { kind: "add", product, unit, quantity });
      }
      const graph = builder.compile();
      const memory = t.mock.method(MemoryAgent.prototype, "run", () =>
        assert.fail("unexpected preference extraction"),
      );
      t.mock.method(llm, "stream", async function* () {
        yield { content: "Here’s the updated split." };
      });
      const send = (message: string) =>
        conversationContextStorage.run(
          {
            currentUser: { id: 1 },
            group: { id: 1 },
            conversationHistory: [],
          } as unknown as ConversationContext,
          () =>
            graph.invoke({
              groupId: 1,
              senderId: "1",
              message,
              lastResponse: "",
            }),
        );
      await chat(1, "Place order");
      await chat(1, "Butter for Aarav and Riya, everything else common");
      const beforeListReview = (await shopping(a)).review!;
      const mixedResult = await send(mixedSplit);
      assert.equal(mixedResult.lastResponse, "Here’s the updated split.");
      assert.ok(mixedResult.shareCard?.kind === "estimate");
      assert.equal(mixedResult.shareCard.total, 3392);
      assert.equal(mixedResult.shareCard.everyoneCount, 1);
      assert.deepEqual(
        mixedResult.shareCard.allocations.map((a) => a.people),
        [["Jeet Dave"], ["Aarav Patel", "Riya Shah"]],
      );
      assert.deepEqual(
        mixedResult.shareCard.shares.map((s) => s.cents),
        [1230, 1081, 1081],
      );
      const reloaded = await shopping(a);
      assert.notEqual(reloaded.review!.token, beforeListReview.token);
      assert.deepEqual(
        reloaded.basket.lines.map((l) => l.memberIds ?? null),
        [[1], null, [2, 3]],
      );
      assert.deepEqual(
        (await send(mixedSplitTypo)).shareCard,
        mixedResult.shareCard,
      );
      assert.equal(memory.mock.callCount(), 0);
      assert.equal((await shopping(a)).review!.token, reloaded.review!.token);
      for (const unclear of [
        "Bread common and milk for Riya and butter for Aarav and Unknown",
        "Bread common, milk for me, bread for Riya",
        "Bread common, coffee for me",
        "Bread common, butter for Aarav and",
      ]) {
        assert.match((await chat(1, unclear)).lastResponse!, /No cart change/);
        assert.equal((await shopping(a)).version, reloaded.version);
      }
      await chat(1, "Bread common, milk for me");
      assert.deepEqual(
        (await shopping(a)).basket.lines.map((l) => l.memberIds ?? null),
        [null, [1], [2, 3]],
      );
      await send(mixedSplitTypo);
      assert.equal((await shopping(a)).version, reloaded.version);
      assert.equal((await shopping(a)).orders[0].id, dinnerId);
      assert.equal((await chat(1, "Ready for dinner")).lastResponse, "");
      await chat(1, "Looks good");
      await chat(1, "I'll pay");
      const mixedReview = await shopping(a);
      const mixedOrder = await shopping(a, {
        kind: "checkout",
        version: mixedReview.version,
        token: mixedReview.review!.token,
        method: "card",
        approved: true,
      });
      const orderId = mixedOrder.orders[0].id;
      await shopping(a, {
        kind: "paid",
        order: orderId,
        fee: 0,
        totals: [698, 1596, 1098],
      });
      const postedSplit = await chat(1, "Confirm split for order #" + orderId);
      assert.equal(postedSplit.shareCard?.kind, "posted");
      assert.deepEqual(
        postedSplit.shareCard?.shares,
        mixedResult.shareCard.shares,
      );
      const postedRows = await db.query(
        "SELECT member_id, cents FROM nomi_expense_shares WHERE order_id=$1 ORDER BY member_id",
        [orderId],
      );
      assert.deepEqual(
        postedRows.rows.map((r) => [r.member_id, r.cents]),
        [
          [1, 1230],
          [2, 1081],
          [3, 1081],
        ],
      );

      for (const [product, name, unit, quantity] of [
        [50, "Bread", 349, 2],
        [51, "Milk", 399, 2],
        [52, "Towels", 999, 1],
        [53, "Rice", 847, 1],
        [54, "Garlic", 498, 2],
      ] as const) {
        await db.query(
          "INSERT INTO products(id,name,price_cents) VALUES($1,$2,$3)",
          [product, name, unit],
        );
        await shopping(a, { kind: "add", product, unit, quantity });
      }
      for (const message of [
        "Okay so everything is in common, just Garlic is for Aarav and riya",
        "Everything is in common, Garlic is for Aarav and Riya only",
        "Sorry Nomi, make everything for common",
        "Sorry Nomi, make everything common",
      ]) {
        const card = (await send(message)).shareCard;
        assert.ok(card?.kind === "estimate", message);
        const reset = message.startsWith("Sorry");
        assert.equal(card.everyoneCount, reset ? 5 : 4);
        assert.deepEqual(
          card.allocations.map((x) => x.people),
          reset ? [] : [["Aarav Patel", "Riya Shah"]],
        );
        assert.deepEqual(
          card.shares.map((x) => x.cents),
          reset ? [1446, 1446, 1446] : [1114, 1612, 1612],
        );
      }
      assert.equal(memory.mock.callCount(), 0);
      assert.equal((await shopping(a)).basket.lines.length, 5);
      // Closing checkout must not turn a split correction into a new purchase.
      await send("Bread for me");
      const finalCart = await shopping(a);
      const closed = await shopping(a, await approval(finalCart.version));
      const number = closed.orders[0].id;
      const correction = "actually add bread in common not only in me";
      const changedOrder = await send(correction);
      assert.equal(changedOrder.shareCard?.kind, "estimate");
      assert.equal(changedOrder.shareCard?.total, 4338);
      const afterCorrection = await shopping(a);
      assert.equal(afterCorrection.basket.lines.length, 0);
      assert.equal(afterCorrection.orders[0].basket.lines[0].memberIds, null);
      assert.equal(afterCorrection.orders[0].status, "placed");
      assert.equal(afterCorrection.orders[0].expensePosted, false);
      await shopping(a, {
        kind: "paid",
        order: number,
        fee: 12,
        totals: [600, 798, 999, 847, 996],
      });
      const proposalEdit = await chat(2, "bread for me");
      assert.equal(proposalEdit.shareCard?.kind, "proposal");
      assert.equal(proposalEdit.shareCard?.total, 4252);
      assert.equal((await shopping(a)).orders[0].expensePosted, false);
      const alertCount = pushes.length;
      const confirmed = await shopping(a,{kind:"confirm_split",order:number});
      assert.equal(confirmed.posted,true);
      assert.equal(pushes.length,alertCount+1);
      assert.match((await chat(2, correction)).lastResponse!, /payer/);
      const amended = await send(correction);
      assert.equal(amended.shareCard?.kind, "posted");
      assert.equal(amended.shareCard?.total, 4252);
      const readShares = async () =>
        (
          await db.query(
            "SELECT cents FROM nomi_expense_shares WHERE order_id=$1 ORDER BY member_id",
            [number],
          )
        ).rows.map((r) => r.cents);
      assert.deepEqual(await readShares(), [1418, 1417, 1417]);
      await shopping(a, add);
      const untouched = (await shopping(a)).version;
      await chat(1, "Bread for me on order #" + number);
      assert.equal((await shopping(a)).version, untouched);
      assert.notDeepEqual(await readShares(), [1418, 1417, 1417]);
      await shopping(a, { kind: "receive", member: 2, order: number });
      const settled = await readShares();
      assert.match(
        (await chat(1, "Make bread common for order #" + number)).lastResponse!,
        /settled/,
      );
      assert.deepEqual(await readShares(), settled);
      assert.equal(pushes.length,alertCount+1);

      await t.test("ingredient batches roll back as a unit and only the original user can consume the offer",async()=>{
        const insert = await db.query(
          "INSERT INTO messages(thread_id,role,content,metadata) VALUES ('group_1','assistant','Recipe',$1) RETURNING id",
          [{recipeOffer:{userId:1,groceries:["milk","bread"],expiresAt:Date.now()+60000}}],
        );
        const id = insert.rows[0].id;
        const milk = {id:1,price_cents:200};
        const before = (await shopping(a)).version;
        await assert.rejects(addRecipeProducts(other,[milk],id),/expired/);
        await assert.rejects(addRecipeProducts(a,[milk,{id:2,price_cents:1}],id),/price changed/);
        assert.equal((await shopping(a)).version,before);
        await addRecipeProducts(a,[milk],id);
        const changed = (await shopping(a)).version;
        assert.notEqual(changed,before);
        await assert.rejects(addRecipeProducts(a,[milk],id),/already used/);
        assert.equal((await shopping(a)).version,changed);
      });

      await t.test("pizza night through history, typed yes, a simultaneous quoted tap, choices and unavailable ingredients",async(t)=>{
        t.mock.method(llm,"withStructuredOutput",()=>({invoke:async()=>({answer:"Pizza night",plan:{title:"Pizza",servings:"2",ingredients:["tandoori naan","pizza sauce","shredded mozzarella","green bell pepper","red onions"].map(grocery=>({amount:"1",grocery})),steps:["Bake."]}})}));
        t.mock.method(llm,"stream",async function*(messages:any[]){yield {content:JSON.parse(messages[1].content).result}});
        // This isolated schema only needs deterministic ordering for equally exact matches.
        await db.query(`
          ALTER TABLE products ADD COLUMN category text, ADD COLUMN search_text text;
          CREATE FUNCTION fake_match(text,text) RETURNS boolean LANGUAGE sql AS 'SELECT $1=$2';
          CREATE OPERATOR %> (FUNCTION = fake_match, LEFTARG = text, RIGHTARG = text);
          CREATE OPERATOR % (FUNCTION = fake_match, LEFTARG = text, RIGHTARG = text);
          CREATE FUNCTION similarity(text,text) RETURNS real LANGUAGE sql AS 'SELECT CASE WHEN $1=$2 THEN 1 ELSE 0 END::real';
          CREATE FUNCTION word_similarity(text,text) RETURNS real LANGUAGE sql AS 'SELECT 0::real';
          INSERT INTO products(id,name,price_cents) VALUES
          (501,'Tandoori Naan Garlic',399),(502,'Tandoori Naan Regular',499),
          (503,'Pizza Sauce',400),(504,'Shredded Mozzarella',450),(505,'Bell Pepper Green',99);
          UPDATE products SET name='Apples' WHERE lower(name) LIKE '%red onions%';
        `);
        const turn = (message:string, history:ConversationContext["conversationHistory"], user=1, quote?:string) =>
          conversationContextStorage.run({
            currentUser:{id:user}, group:{id:1,members:people}, currentMessageId:9876,
            currentQuote: quote ? {id:quote,author:"Nomi",content:"recipe"}:undefined,
            conversationHistory:history,
          } as unknown as ConversationContext,()=>graph.invoke({
            groupId:1,senderId:String(user),message,lastResponse:"",
          }));
        const plan = await turn("Plan pizza night",[]);
        const saved = await db.query(
          "INSERT INTO messages(thread_id,role,content,metadata) VALUES ('group_1','assistant',$1,$2) RETURNING id",
          [plan.lastResponse,{recipeOffer:plan.recipeOffer}],
        );
        const id = saved.rows[0].id;
        const history = await getConversationHistory({threadId:"group_1",groupId:1,userId:1,beforeMessageId:id+1,limit:1});
        assert.deepEqual(history[0].recipeOffer,plan.recipeOffer);
        const before = (await shopping(a)).version;
        assert.equal((await turn("Perfect!",history)).lastResponse,"");
        assert.equal((await turn("No thanks",history)).lastResponse,"");
        assert.equal((await turn("yes but skip cheese",history)).pendingOptions.length,0);
        assert.equal((await turn("Add the ingredients",history,2)).pendingOptions.length,0);
        assert.equal((await turn("Add the ingredients",history,1,String(id-1))).pendingOptions.length,0);
        assert.equal((await turn("Add the ingredients",[{...history[0],recipeOffer:{...plan.recipeOffer!,expiresAt:0}}])).pendingOptions.length,0);
        assert.equal((await shopping(a)).version,before);

        // Distinct connections exercise the same advisory lock used by production.
        const connections = t.mock.method(pool,"connect",async()=>{
          const client = new pg.Client({connectionString:process.env.NOMI_TEST_DATABASE_URL});
          await client.connect();
          return {
            query:(sql:string,values?:unknown[])=>client.query(sql.replaceAll("public.",schema+"."),values),
            release:()=>void client.end(),
          };
        });
        const reply = await Promise.all([
          turn("Yes please",history),
          turn("Add the ingredients",history,1,String(id)),
        ]);
        connections.mock.restore();
        assert.equal(reply.filter(r=>/already used/.test(r.lastResponse)).length,1);
        const completed = reply.find(r=>r.pendingOptions.length)!;
        assert.match(completed.lastResponse,/Pizza Sauce/);
        assert.match(completed.lastResponse,/red onions/);
        assert.equal(completed.pendingOptions[0].sourceMessageId,9876);
        assert.equal(completed.pendingOptions[0].products.length,2);
        assert.equal(completed.pendingOptions[0].requestedByUserId,1);
        const purchases = async()=> (await shopping(a)).basket.lines.filter(l=>l.productId>500).map(l=>[l.productId,l.quantity]);
        assert.deepEqual(await purchases(),[[503,1],[504,1],[505,1]]);
        const direct = await turn("Nomi plan pizza night and add everything",[]);
        assert.equal(direct.recipeOffer,null);
        assert.equal(direct.pendingOptions.length,1);
        assert.deepEqual(await purchases(),[[503,2],[504,2],[505,2]]);
      });
      await t.test("frozen cart, owner-only changes, weighted delivery and repayment protection",async()=>{
        const clear=await shopping(a,{kind:"clear",version:(await shopping(a)).version});
        const prefs={awayUntil:0,guestUntil:0,guests:0,exclude:[],vegan:false,halal:false,rates:{1:50}};
        await shopping(other,{kind:"usage",version:clear.version,preferences:prefs});
        const added=await shopping(other,{...add,quantity:2,shared:true,limits:{cap:250,rule:"lactose-free"}});
        const line=added.basket.lines[0].id;
        assert.deepEqual(split(added.basket).shares.map(x=>x.cents),[160,80,160]);
        await assert.rejects(shopping(a,{kind:"terms",version:added.version,line,cap:300,rule:"any"}),/owner/);
        const later=await shopping(a,{kind:"deadline",version:added.version,minutes:60});
        await assert.rejects(shopping(a,{kind:"review",version:later.version}),/deadline/);
        const frozen=await shopping(a,{kind:"deadline",version:later.version,minutes:0});
        const version=frozen.version;
        await assert.rejects(shopping(a,add),/frozen/);
        await assert.rejects(addRecipeProducts(a,[{id:1,price_cents:200}]),/frozen/);
        await assert.rejects(shopping(other,{kind:"edit",version,line,quantity:5}),/frozen/);
        await assert.rejects(shopping(a,{kind:"quote",line,version,name:"Regular",unit:200}),/lactose/);
        const n=pushes.length;
        const pending=await shopping(a,{kind:"quote",line,version,name:"Lactose-free milk",unit:300});
        await shopping(other);
        assert.deepEqual(pushes.slice(n).map(p=>p.to),["device-2"]);
        assert.ok(pending.basket.lines[0].pending);
        const decision={kind:"decision",line,version:pending.version,accept:true} as const;
        await assert.rejects(shopping(a,decision),/owner/);
        await assert.rejects(shopping(a,{kind:"review",version:pending.version}),/approve/);
        const accepted=await shopping(other,decision);
        await assert.rejects(shopping(other,decision),/changed/);
        const placed=await shopping(a,await approval(accepted.version));
        const order=placed.orders[0].id;
        await assert.rejects(shopping(a,{kind:"paid",order,fee:0,totals:[601]}),/limit/);
        const paid=await shopping(a,{kind:"paid",order,fee:0,totals:[620],reportExcess:true});
        assert.equal(paid.orders[0].basket.lines[0].delivery?.charged,620);
        assert.equal(paid.orders[0].basket.lines[0].actualCents,600);
        const posted=await shopping(a,{kind:"confirm_split",order});
        const d={kind:"delivery",order,revision:posted.orders[0].revision!,items:[{line,quantity:1,wrong:"",charged:620,refunded:0,filed:false}]} as const;
        const delivery={...d,items:[...d.items]};
        await assert.rejects(shopping(other,delivery),/payer/);
        const result=await shopping(a,delivery);
        assert.equal(result.orders[0].basket.lines[0].actualCents,300);
        assert.deepEqual((await db.query("SELECT cents FROM nomi_expense_shares WHERE order_id=$1 ORDER BY member_id",[order])).rows.map(s=>s.cents),[120,60,120]);
        await assert.rejects(shopping(a,delivery),/changed/);
        await shopping(a,{kind:"receive",order,member:2});
        const latest=(await shopping(a)).orders[0];
        await assert.rejects(shopping(a,{...delivery,revision:latest.revision!,items:[{...d.items[0],wrong:"cream"}]}),/settled/);
        const fresh=await shopping(other,add);
        await db.query("UPDATE products SET price_cents=400 WHERE id=1");
        const jump=await shopping(a);
        assert.equal(jump.basket.lines[0].pending,true);
        const locked=await shopping(a,{kind:"deadline",minutes:0,version:jump.version});
        const removed=await shopping(other,{kind:"decision",version:locked.version,line:fresh.basket.lines[0].id,accept:false});
        assert.equal(removed.basket.lines.length,0);
        assert.equal(removed.basket.deadline,undefined);
        assert.equal((await shopping(a,{...add,unit:400})).basket.lines.length,1);
      });
    } finally {
      await db.query("ROLLBACK");
      await db.query("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
      await db.end();
    }
  },
);

import { choiceCaption, standaloneTerm } from "../src/lib/graph/productChoices";
import { formatVerifiedGroceryResponse } from "../src/agents/grocery/utils/formatVerifiedGroceryResponse";
import { formatCatalogResponse } from "../src/agents/grocery/utils/formatCatalogResponse";
import { catalogTermNode } from "../src/lib/graph/nodes/CatalogTermNode";
import { conversationContextStorage } from "../src/lib/memory/conversationContext";
import type { ConversationContext } from "../src/lib/memory/types";
import type { State } from "../src/lib/graph/state";

test("card-only display for bread and butter retains unrelated messages and text fallback", () => {
  const groups = ["bread", "butter"].map((itemHint, itemIndex) => ({
    itemHint,
    itemIndex,
    quantity: 1,
    products: [{ id: itemIndex + 1, name: itemHint, price_cents: 349 }],
  }));
  const raw = formatVerifiedGroceryResponse(
    groups.map((g) => ({ ...g, status: "awaiting_selection" as const })),
  );
  assert.equal(choiceCaption(raw, groups), "");
  assert.equal(choiceCaption(raw, []), raw);
  const mixed = raw + "\n\nAdded milk.";
  assert.equal(choiceCaption(mixed, groups), "Added milk.");
  assert.match(choiceCaption(mixed, [groups[0]]), /Which butter/);
  const catalog = formatCatalogResponse(
    groups.map((g) => ({ ...g, status: "success" as const })),
  );
  assert.equal(choiceCaption(catalog, groups), "");
});
test("standalone bread returns choices scoped to the requester without cart writes", async (t) => {
  for (const text of [
    "hi",
    "the first one",
    "second",
    "guys should we buy bread?",
    "checkout",
    "remove bread",
  ])
    assert.equal(standaloneTerm(text), null);
  const search = t.mock.method(
    pool,
    "query",
    async (sql: string, args: string[]) => {
      assert.match(sql, /SELECT .* FROM public.products/);
      assert.deepEqual(args, ["bread"]);
      return {
        rows: [{ id: 1, name: "Classic White Bread", price_cents: 349 }],
      };
    },
  );
  const result = await conversationContextStorage.run(
    { currentMessageId: 51 } as ConversationContext,
    () =>
      catalogTermNode({
        message: " Bread! ",
        senderId: "2",
        groupId: 4,
      } as State),
  );
  assert.equal(search.mock.callCount(), 1);
  assert.equal(result.pendingOptions?.[0].requestedByUserId, 2);
  assert.equal(result.pendingOptions?.[0].groupId, 4);
  assert.equal(result.pendingOptions?.[0].sourceMessageId, 51);
  assert.equal(choiceCaption(result.lastResponse!, result.pendingOptions), "");
});

import {
  parseAdd,
  learnedPick,
  clearCartRequest,
  cookingQuestion,
  recipeQuestion,
  wantsRecipeIngredients,
  placeOrder,
} from "../src/services/shopping-intent";
import { shoppingCommandNode } from "../src/lib/graph/nodes/ShoppingCommandNode";
const people = ["Fenil Shah", "Jainam", "Priya", "Amar"].map((name, i) => ({
  id: i + 1,
  name,
}));
test("Common, personal and selected people parse independently of the payer", () => {
  for (const message of [
    "add milk as common",
    "common milk",
    "Nomi, add common milk.",
    "add milk for everyone",
  ]) {
    assert.equal(parseAdd(message, people, 3)?.shared, true);
  }
  assert.deepEqual(parseAdd("add two eggs for Fenil and Jainam", people, 3), {
    items: [{ itemHint: "eggs", quantity: 2 }],
    memberIds: [1, 2],
    shared: true,
  });
  assert.equal(parseAdd("add milk", people, 1)?.shared, undefined);
  assert.ok(
    parseAdd(
      "add eggs for Fenil",
      people.concat({ id: 6, name: "Fenil Kumar" }),
      1,
    )?.error,
  );
  assert.ok(parseAdd("add eggs for Unknown", people, 1)?.error);
});
test("four members, two eat eggs, everyone shares milk, payer owes only their own portion", () => {
  const basket = {
    cartId: 1,
    members: people,
    lines: [
      {
        ...b.lines[0],
        owner: 3,
        quantity: 1,
        shared: true,
        unit: 401,
        memberIds: [2, 1],
      },
      { ...b.lines[0], owner: 3, shared: true, unit: 400, quantity: 1 },
    ],
  };
  assert.deepEqual(
    split(basket).shares.map((s) => s.cents),
    [301, 300, 100, 100],
  );
  assert.equal(
    split(basket, 17).shares.reduce((n, s) => n + s.cents, 0),
    818,
  );
  for (const memberIds of [[1, 9], [1, 1], []])
    assert.throws(() =>
      split({ ...basket, lines: [{ ...basket.lines[0], memberIds }] }),
    );
});
test("personal repeat, group consensus and explicit disagreement", () => {
  const a = { user_id: 1, product_id: 6 },
    other = { user_id: 2, product_id: 6 },
    alt = { user_id: 3, product_id: 8 };
  assert.equal(learnedPick([a], 1), undefined);
  assert.equal(learnedPick([a, a], 1), 6);
  assert.equal(learnedPick([a, a, a], 2), undefined);
  assert.equal(learnedPick([a, other, a], 3), 6);
  assert.equal(learnedPick([a, other, a, alt], 3), undefined);
  assert.equal(learnedPick([a, other, a, alt, alt], 3), 8);
  assert.equal(learnedPick([a, other, a, alt, alt], 3, true), 6);
});
test("only an explicit order command authorizes placement", () => {
  for (const command of [
    "place order",
    "Nomi, place the order!",
    "please place our order now",
    "confirm order",
  ])
    assert.ok(placeOrder(command));
  for (const text of [
    "don't place order",
    "place order?",
    "if ready place order",
    "can I place order",
    "add milk and place order",
    "pay",
    "we should place order",
  ])
    assert.equal(placeOrder(text), false);
});
test("add milk discards stale options and returns only the new milk cards with photos", async (t) => {
  t.mock.method(pool, "query", async (sql: string, values: unknown[]) => {
    if (sql.includes("nomi_product_picks")) return { rows: [] };
    assert.equal(values[0], "milk");
    return {
      rows: [1, 2].map((id) => ({
        id,
        name: "Milk " + id,
        price_cents: 300,
        image_url: "/api/product-image/" + id,
      })),
    };
  });
  const result = await conversationContextStorage.run(
    {
      currentUser: { id: 1 },
      currentMessageId: 92,
      group: { id: 4, members: people },
      userMemories: [],
    } as unknown as ConversationContext,
    () =>
      shoppingCommandNode({
        message: "add milk",
        groupId: 4,
        senderId: "1",
        pendingOptions: [{ itemHint: "fresh cream" }],
      } as State),
  );
  assert.deepEqual(
    result.pendingOptions?.map((o) => o.itemHint),
    ["milk"],
  );
  assert.equal(result.pendingOptions?.[0].sourceMessageId, 92);
  assert.equal(
    result.pendingOptions?.[0].products[0].image_url,
    "/api/product-image/1",
  );
  assert.doesNotMatch(result.lastResponse!, /cream|rice|dahi/);
});
import { browseTerm } from "../src/services/shopping-intent";
test("browse overrides learning without intercepting cart or order questions", () => {
  assert.equal(browseTerm("show milk options"), "milk");
  assert.equal(browseTerm("Nomi, browse whole milk"), "whole milk");
  assert.equal(browseTerm("show my cart"), null);
  assert.equal(browseTerm("show orders"), null);
});
test("photo manifest has distinct catalog keys and HTTPS links", async () => {
  const photos = JSON.parse(await readFile("data/product-photos.json", "utf8"));
  const keys = new Set();
  for (const photo of photos) {
    assert.equal(new URL(photo.image_url).protocol, "https:");
    keys.add(JSON.stringify([photo.brand, photo.name, photo.pack_size]));
  }
  assert.ok(keys.size > 40);
  assert.equal(keys.size, photos.length);
});
test("replayed product choice fails before writing another cart line", async (t) => {
  const statements: string[] = [];
  t.mock.method(pool, "connect", async () => ({
    release() {},
    async query(sql: string) {
      statements.push(sql);
      if (sql.includes("JOIN public.users")) return { rows: people };
      if (sql.includes("FROM public.messages"))
        return {
          rows: [
            {
              suggestions: [
                {
                  itemIndex: 0,
                  sourceMessageId: 9,
                  groupId: 4,
                  requestedByUserId: 1,
                  itemHint: "milk",
                  quantity: 1,
                  expiresAt: new Date(Date.now() + 30000).toISOString(),
                  products: [{ id: 1, price_cents: 250 }],
                },
              ],
            },
          ],
        };
      if (sql.includes("FROM public.products"))
        return { rowCount: 1, rows: [{ name: "Milk" }] };
      if (sql.includes("INSERT INTO public.nomi_product_picks"))
        return { rowCount: 0 };
      return { rows: [] };
    },
  }));
  await assert.rejects(
    shopping(
      { groupId: 4, userId: 1 },
      {
        kind: "add",
        product: 1,
        unit: 250,
        quantity: 1,
        choice: { message: 9, index: 0 },
      },
    ),
    /Already selected/,
  );
  assert.ok(
    !statements.some((sql) => sql.includes("INSERT INTO public.cart_items")),
  );
  assert.equal(statements.at(-1), "ROLLBACK");
});

import { orderShares } from "../src/services/share-card";
import { transition } from "../src/agents/payment/PaymentAgent";
import { checkoutNode } from "../src/lib/graph/nodes/CheckoutNode";
import { cartMatches } from "../src/services/matching";
import { chatReference } from "../src/services/chat-reference";

test("short labels, complete labels, typos and ambiguous household names", () => {
  const group = [
    { id: 1, name: "Jay Patel" },
    { id: 2, name: "Riya Shah" },
    { id: 3, name: "Fenil Kadhiwala" },
  ];
  const lines = [
    "Sara Lee Artesano Bread 20 oz loaf",
    "Silk Almond Milk Original 1/2 gal",
    "Wonder Bread",
  ].map((name, id) => ({
    id,
    productId: id,
    name,
    owner: 3,
    unit: 399,
    quantity: 1,
    shared: false,
  }));
  assert.equal(cartMatches(lines, "bread").length, 2);
  assert.deepEqual(cartMatches(lines, "Sara Lee Artesano Bread"), [lines[0]]);
  assert.deepEqual(cartMatches(lines, "also silk almond milk"), [lines[1]]);
  assert.deepEqual(cartMatches(lines, "Silk almond milk original 1/2 gal"), [
    lines[1],
  ]);
  assert.deepEqual(resolveSplitMembers("me and Riyah", group, 1), [1, 2]);
  assert.deepEqual(
    resolveSplitMembers("these 2 @Riya Shah and Fenli", group, 1),
    [2, 3],
  );
  assert.equal(
    resolveSplitMembers("Riya", group.concat({ id: 4, name: "Riya Patel" }), 1),
    undefined,
  );
  assert.equal(
    resolveSplitMembers("Ria", group.concat({ id: 4, name: "Rina Patel" }), 1),
    undefined,
  );
  for (const text of [
    "bread for me milk for riya",
    "Nomi split bread for me and milk for Jay",
  ])
    assert.equal(checkoutCommand(text)?.kind, "cart_split");
});
test("quotes are scoped to the thread and repeat only a selected grocery", async (t) => {
  t.mock.method(pool, "query", async (sql: string, args: unknown[]) => {
    if (sql.includes("household_group_members"))
      return { rows: [{ id: 7, name: "Riya Shah" }] };
    if (sql.includes("nomi_product_picks"))
      return {
        rows: [{ id: 18, name: "Amul Butter 100 g", price_cents: 499 }],
      };
    assert.match(sql, /m.thread_id=\$1 AND m.id=\$2/);
    return {
      rows:
        args[0] === "group_1"
          ? [
              {
                author: "Jay",
                role: "user",
                content: "Add two of Amul Butter 100 g",
              },
            ]
          : [],
    };
  });
  const repeated = await chatReference("group_1", 1, "Nomi add this", "22");
  assert.equal(repeated.repeat?.items[0].quantity, 2);
  assert.equal(repeated.metadata.quote?.author, "Jay");
  const tagged = await chatReference(
    "group_1",
    1,
    "@Riya Shah are you home?",
    "22",
  );
  assert.deepEqual(tagged.metadata.mentions, [7]);
  assert.equal(tagged.repeat, undefined);
  const split = await chatReference(
    "group_1",
    1,
    "split this for me and Riya",
    "22",
  );
  assert.ok("quotedTerm" in split && split.quotedTerm === "Amul Butter 100 g");
  await assert.rejects(
    chatReference("group_2", 2, "Nomi add this", "22"),
    /unavailable/,
  );
});
import {
  reconcile,
  signedPayload,
  matchesSession,
} from "../src/agents/payment/stripe";
import { createHmac } from "node:crypto";
import {
  checkoutCommand,
  resolveSplitMembers,
} from "../src/services/shopping-intent";
test("human language routes review, explicit payer consent, and expense replay", () => {
  for (const message of [
    "Nomi, place the order",
    "place order",
    "confirm order",
  ])
    assert.equal(checkoutCommand(message)?.kind, "review");
  for (const message of [
    "I'll pay",
    "I will make payment",
    "I’ll make the payment",
  ])
    assert.equal(checkoutCommand(message)?.kind, "claim");
  for (const message of [
    "Jainam will pay",
    "I'll pay if I can",
    "should I pay?",
    "don't place order",
    "please charge my card",
  ])
    assert.equal(checkoutCommand(message), null);
  assert.deepEqual(
    checkoutCommand("Nomi, please add split for the order #1042"),
    { kind: "split", order: 1042 },
  );
  assert.equal(checkoutCommand("add expense for last order")?.kind, "split");
});
test("review, payer and approval are distinct, stale versions and replays rejected", () => {
  const review = transition(undefined, "review", 1, "v")!;
  assert.throws(() => transition(review, "continue", 2, "v", review.token));
  assert.throws(() => transition(review, "checkout", 1, "v", review.token));
  const waiting = transition(review, "continue", 1, "v", review.token)!;
  const ready = transition(waiting, "claim", 2, "v", waiting.token)!;
  assert.equal(ready.initiator, 1);
  assert.equal(ready.payer, 2);
  assert.throws(() => transition(ready, "claim", 3, "v", ready.token));
  assert.throws(() => transition(ready, "checkout", 1, "v", ready.token));
  assert.throws(() => transition(ready, "checkout", 2, "v2", ready.token));
  assert.throws(() => transition(ready, "checkout", 2, "v", waiting.token));
  assert.equal(
    transition(ready, "release", 2, "v", ready.token)?.phase,
    "payer",
  );
  assert.equal(transition(ready, "checkout", 2, "v", ready.token), undefined);
  assert.throws(() => transition(undefined, "checkout", 2, "v", ready.token));
  assert.equal(
    actionSchema.safeParse({ kind: "checkout", version: fingerprint(b) })
      .success,
    false,
  );
});
test("Jainam pays 59.99 with 40 common and 19.99 personal", () => {
  const basket = {
    cartId: 5,
    members: ["Fenil", "Jainam", "Rahul", "Meet"].map((name, i) => ({
      name,
      id: i + 1,
    })),
    lines: [
      { ...b.lines[0], quantity: 1, unit: 4000, shared: true, owner: 1 },
      { ...b.lines[0], quantity: 1, unit: 1999, shared: false, owner: 3 },
    ],
  };
  const order = {
    ...paid,
    basket,
    fee: 0,
    payer: 2,
    orderedBy: 1,
    received: [],
  };
  assert.deepEqual(
    outstanding(order).map((m) => m.cents),
    [1000, 2999, 1000],
  );
  assert.equal(
    balances([order], 2).reduce((n, m) => n + m.cents, 0),
    4999,
  );
  const card = orderShares(order);
  assert.equal(card.payer.name, "Jainam");
  assert.equal(card.outstanding.find((m) => m.name === "Rahul")?.cents, 2999);
  assert.equal(
    card.outstanding.some((m) => m.name === "Jainam"),
    false,
  );
});
test("Stripe test events require a fresh signature and matching order amount and identity", () => {
  const body = '{"type":"checkout.session.completed"}';
  const signature = createHmac("sha256", "secret")
    .update("123." + body)
    .digest("hex");
  const header = "t=123,v1=" + signature;
  assert.ok(signedPayload(body, header, "secret", 123000));
  assert.ok(!signedPayload(body + " ", header, "secret", 123000));
  assert.ok(!signedPayload(body, header, "secret", 425000));
  const o = {
    ...paid,
    group_id: 1,
    payment_attempt: "token",
    stripe_session: "cs_test_123",
    mode: "stripe_test" as const,
  };
  const s = {
    id: "cs_test_123",
    livemode: false,
    currency: "usd",
    status: "complete",
    payment_status: "paid",
    mode: "payment",
    metadata: { attempt: "token" },
    amount_total: split(o.basket, o.fee).total,
  } as const;
  assert.ok(matchesSession(o, s));
  assert.ok(!matchesSession(o, { ...s, amount_total: 0 }));
  assert.ok(!matchesSession(o, { ...s, id: "cs_test_other" }));
});
test("repayment reports never imply confirmation and split edits are scoped", () => {
  assert.deepEqual(checkoutCommand("I paid Jainam $10.45 for order #123"), {
    kind: "report",
    payee: "jainam",
    cents: 1045,
    order: 123,
  });
  assert.deepEqual(checkoutCommand("I sent Fenil $10"), {
    kind: "report",
    payee: "fenil",
    cents: 1000,
    order: undefined,
  });
  assert.deepEqual(checkoutCommand("Make bread personal"), {
    kind: "sharing",
    term: "bread",
    shared: false,
  });
  assert.equal(checkoutCommand("yes"), null);
});

test("test checkout cannot create a real household balance", () => {
  assert.deepEqual(balances([{ ...paid, mode: "stripe_test" }], 2), []);
});

import {
  expenseOverview,
  groupExpenses,
  summarizeExpenses,
} from "../src/services/expense-overview";

test("People nets opposite obligations across groups, retains settled members and includes no items", () => {
  const members = [
    { id: 1, name: "Fenil" },
    { id: 2, name: "Jainam" },
    { id: 3, name: "Jainam" },
  ];
  const receipt = {
    id: 1,
    payer: 1,
    fee: 0,
    received: [],
    shares: [{ id: 2, cents: 1200 }],
  };
  const summary = summarizeExpenses(
    [
      {
        id: 1,
        name: "Home",
        members,
        expenses: [receipt, { ...receipt, id: 2, received: [2] }],
      },
      {
        id: 2,
        name: "BirthdayParty",
        members: members.slice(0, 2),
        expenses: [
          { ...receipt, id: 3, payer: 2, shares: [{ id: 1, cents: 500 }] },
        ],
      },
    ],
    1,
  );
  assert.deepEqual(
    summary.people.map((p) => [p.id, p.cents]),
    [
      [2, 700],
      [3, 0],
    ],
  );
  assert.deepEqual(
    summary.people[0].groups.map((g) => g.cents),
    [1200, -500],
  );
  assert.equal(summary.groups[0].total, 2400);
  assert.doesNotMatch(JSON.stringify(summary), /basket|lines|shares|products/);
});

test(
  "Postgres expense overview and itemized group access follow current memberships",
  { skip: !process.env.NOMI_TEST_DATABASE_URL },
  async (t) => {
    const db = new pg.Client({
      connectionString: process.env.NOMI_TEST_DATABASE_URL,
    });
    await db.connect();
    const schema = "expenses_" + randomUUID().replaceAll("-", "");
    const query = (sql: string, params?: unknown[]) =>
      db.query(sql.replaceAll("public.", schema + "."), params);
    try {
      await db.query("CREATE SCHEMA " + schema);
      await db.query("SET search_path TO " + schema);
      await db.query(`CREATE TABLE users(id integer PRIMARY KEY,name text);
 CREATE TABLE household_groups(id integer PRIMARY KEY,name text,is_default boolean);
 CREATE TABLE household_group_members(group_id integer,user_id integer);
 CREATE TABLE products(id integer PRIMARY KEY,image_url text);
 INSERT INTO users VALUES (1,'Fenil'),(2,'Jainam'),(3,'Meet'),(4,'Outside');
 INSERT INTO household_groups VALUES(1,'Home',true),(2,'BirthdayParty',false),(3,'Other',false),(4,'Empty',false);
 INSERT INTO household_group_members VALUES(1,1),(1,2),(1,3),(2,1),(2,2),(3,2),(3,4),(4,1);`);
      await query(await readFile("scripts/shopping.sql", "utf8"));
      t.mock.method(pool, "query", query);
      const add = async (
        id: number,
        group: number,
        payer: number,
        owner: number,
        amount: number,
        status = "paid",
        mode = "external",
      ) => {
        const basket = {
          cartId: id,
          members: [
            { id: 1, name: "Fenil" },
            { id: 2, name: "Jainam" },
          ],
          lines: [
            {
              id,
              productId: id,
              name: "Secret product " + id,
              owner,
              quantity: 1,
              unit: 9999,
              actualCents: amount,
              shared: false,
            },
          ],
        };
        await db.query(
          "INSERT INTO nomi_orders(id,group_id,payer_id,cart_id,basket,receipt,status,payment_mode) VALUES($1,$2,$3,$1,$4,$4,$5,$6)",
          [id, group, payer, basket, status, mode],
        );
      };
      await add(1, 1, 1, 2, 1200);
      await add(2, 2, 2, 1, 500);
      await add(7, 2, 2, 1, 9000); // Payment without approval
      await add(3, 3, 2, 4, 1500);
      await add(4, 2, 2, 1, 9900, "cancelled");
      await add(5, 2, 2, 1, 9900, "placed");
      await add(6, 2, 2, 1, 9900, "paid", "stripe_test");
      await db.query(
        "INSERT INTO nomi_expense_shares VALUES (1,1,0),(1,2,1200),(2,1,500),(2,2,0)",
      );
      const summary = await expenseOverview(1);
      assert.deepEqual(
        summary.groups.map((g) => [g.name, g.count, g.total]),
        [
          ["Home", 1, 1200],
          ["BirthdayParty", 1, 500],
          ["Empty", 0, 0],
        ],
      );
      assert.deepEqual(
        summary.people.map((p) => [p.name, p.cents]),
        [
          ["Jainam", 700],
          ["Meet", 0],
        ],
      );
      assert.doesNotMatch(
        JSON.stringify(summary),
        /Secret product|Outside|Other/,
      );
      assert.equal(await groupExpenses(1, 3), null);
      const party = await groupExpenses(1, 2);
      assert.equal(party?.orders.length, 1);
      assert.equal(party?.orders[0].basket.lines[0].name, "Secret product 2");
      await db.query(
        "INSERT INTO nomi_repayments(order_id,member_id,cents) VALUES(1,2,1200)",
      );
      assert.equal((await expenseOverview(1)).people[0].cents, -500);
      await db.query(
        "DELETE FROM household_group_members WHERE user_id=1 AND group_id=2",
      );
      assert.equal(await groupExpenses(1, 2), null);
      assert.equal((await expenseOverview(1)).people[0].cents, 0);
    } finally {
      await db.query("ROLLBACK");
      await db.query("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
      await db.end();
    }
  },
);

test("multiline Common list keeps quantities and shares every product choice", async (t) => {
  const message = `Common:

Pure Irish Butter Kerrygold,
2 of Mahatma Jasmine Rice
Ghirardelli Milk Chocolate Squares
Til Ladoo
Deep ginger garlic paste`;
  t.mock.method(pool, "query", async (sql: string) => ({
    rows: sql.includes("nomi_product_picks") ? [] : [{ id: 1 }, { id: 2 }],
  }));
  const result = await conversationContextStorage.run(
    {
      currentMessageId: 1,
      currentUser: { id: 1 },
      group: { id: 1, members: people },
      userMemories: [],
    } as unknown as ConversationContext,
    () => shoppingCommandNode({ message, groupId: 1, senderId: "1" } as State),
  );
  assert.deepEqual(
    result.pendingOptions?.map((o) => [o.itemHint, o.quantity, o.shared]),
    [
      ["pure irish butter kerrygold", 1, true],
      ["mahatma jasmine rice", 2, true],
      ["ghirardelli milk chocolate squares", 1, true],
      ["til ladoo", 1, true],
      ["deep ginger garlic paste", 1, true],
    ],
  );
  assert.deepEqual(
    parseAdd("Nomi, Common:\n- milk\n• eggs", people, 1)?.items,
    [
      { itemHint: "milk", quantity: 1 },
      { itemHint: "eggs", quantity: 1 },
    ],
  );
});
test("only explicit whole-cart requests authorize bulk removal", () => {
  for (const text of [
    "Clear my whole cart",
    "Yes please clear everything from cart",
    "Nomi, empty the group cart",
    "remove all items from our cart",
  ])
    assert.ok(clearCartRequest(text));
  for (const text of [
    "yes",
    "don't clear my cart",
    "should we clear our cart?",
    "clear my cart except milk",
    "remove my items",
    "clear cart if ready",
  ])
    assert.equal(clearCartRequest(text), false);
});
test("recipe requests do not become catalog searches", () => {
  assert.ok(cookingQuestion("Show me a paneer recipe"));
  assert.ok(recipeQuestion("Give me the receipe of making white sauce pasta"));
  assert.ok(
    wantsRecipeIngredients(
      "I want to make pizza, give me receipe and get all the ingridents",
    ),
  );
  assert.equal(browseTerm("Show me a paneer recipe"), null);
  assert.equal(cookingQuestion("Add milk to the cart for this recipe"), false);
});

test("recipient-only follow-ups never become a cart item named only", () => {
  assert.equal(checkoutCommand("Only for me"), null);
  assert.equal(checkoutCommand("Just for myself"), null);
});

test("follow-up splits stay distinct from orders, additions and questions", () => {
  assert.deepEqual(
    checkoutCommand("Nomi, can you split it with Fenil Kadhiwala?"),
    {
      kind: "item_split",
      term: "it",
      names: "fenil kadhiwala",
      includeSender: true,
    },
  );
  for (const message of [
    "Don't split this one with Fenil",
    "Is this for me and Fenil?",
    "Add eggs for me and Fenil",
    "Split the bill with Fenil",
    "Split this order with Fenil",
  ]) {
    assert.notEqual(checkoutCommand(message)?.kind, "item_split");
  }
});

test("grocery lists with a trailing split carry the right recipients on each option", async (t) => {
  t.mock.method(pool, "query", async (_sql: string, args: string[]) => ({
    rows: [{ id: 1, name: args[0], price_cents: 349 }],
  }));
  const ctx = {
    currentMessageId: 51,
    currentUser: { id: 2 },
    group: {
      id: 4,
      members: [
        { id: 1, name: "Nabhi Shah" },
        { id: 2, name: "Fenil Kadhiwala" },
        { id: 3, name: "Fenil 42" },
      ],
    },
  } as unknown as ConversationContext;
  for (const [message, expected] of [
    ["Nutella ice cream, ketchup", ["nutella ice cream", "ketchup"]],
    [
      "Bread\n2 eggs\nEverything in the common split except eggs for Nabhi and Fenil 42",
      ["bread", "eggs"],
    ],
    [
      "Bread\n2 eggs\nEverything is common except eggs for Nabhi and Fenil 42",
      ["bread", "eggs"],
    ],
  ] as const) {
    const result = await conversationContextStorage.run(ctx, () =>
      catalogTermNode({ message, senderId: "2", groupId: 4 } as State),
    );
    const cards = result.pendingOptions!;
    assert.deepEqual(
      cards.map((c) => c.itemHint),
      expected,
    );
    if (expected[1] === "eggs") {
      assert.equal(cards[1].quantity, 2);
      assert.ok(cards.every((c) => c.shared));
      assert.equal(cards[0].memberIds, undefined);
      assert.deepEqual(cards[1].memberIds, [1, 3]);
    }
  }
});
test("whole cart split instructions handle either word order without treating questions as updates", () => {
  for (const input of [
    "Everything is common except eggs for Nabhi and Fenil 42",
    "Only eggs are in between Nabhi and Fenil 42, everything else is common okay?",
    "Nomi everything is for common, just eggs are for Nabhi and Fenil 42.",
  ]) {
    assert.deepEqual(checkoutCommand(input), {
      kind: "cart_split",
      exceptions: [{ terms: ["eggs"], names: "nabhi and fenil 42" }],
    });
  }
  for (const t of [
    "Is everything common?",
    "Don't make everything common",
    "What if everything is common except eggs?",
  ])
    assert.notEqual(checkoutCommand(t)?.kind, "cart_split");
});

const butterRequests = [
  "And nomi, I will not have butter so that’s for Riya and aarav okay",
  "Butter will be in aarav and riya share okay nomi??",
  "Put butter on Aarav’s and Riya’s share",
  "Riya and Aarav will share the butter",
];
const butterException =
  "Nomi, not everything’s is in common, butter is in aarav and riya share, everything is else common";
const commonOrder = "Nomi this order is common, so split accordingly";
const commonSplitRequest =
  "Nomi the butter is for Aarav and Riya, everything else in common split";
const mixedSplit = "Bread for me\nMilk common and butter for aarav and riya";
const mixedSplitTypo =
  "Nomi bread for me\nMilk common and butter for aarav ad riya";

test("mixed allocations use the current cart with or without a wake word", () => {
  for (const message of [
    mixedSplit,
    mixedSplitTypo,
    "Bread is for me, milk is common, butter for Aarav and Riya",
    "Bread mine; milk shared; butter for Aarav & Riya only",
  ]) {
    const cmd = checkoutCommand(message);
    assert.ok(
      cmd?.kind === "cart_split" && "exceptions" in cmd && "onlyListed" in cmd,
      message,
    );
    assert.deepEqual(
      cmd.exceptions.map((e) => e.terms),
      [["bread"], ["milk"], ["butter"]],
    );
    const group = ["Jeet Dave", "Aarav Patel", "Riya Shah"].map((name, i) => ({
      name,
      id: i + 1,
    }));
    assert.deepEqual(
      cmd.exceptions.map((e) =>
        e.names === "everyone" ? null : resolveSplitMembers(e.names, group, 1),
      ),
      [[1], null, [2, 3]],
    );
    assert.equal(
      resolveSplitMembers(
        cmd.exceptions[2].names,
        [...group, { id: 4, name: "Aarav Shah" }],
        1,
      ),
      undefined,
    );
  }
  for (const text of [
    "Bread for me",
    "Milk common",
    "butter for Aarav and Riya",
  ])
    assert.equal(checkoutCommand(text)?.kind, "item_split");
  for (const text of [
    "Guys, bread for me?",
    "I prefer almond milk",
    "Add milk for me",
    "What about butter for Riya?",
    "Thanks for your help",
    "Don't make bread common",
  ])
    assert.equal(checkoutCommand(text), null, text);
});

test("the common split can precede or follow named exceptions", () => {
  for (const message of [
    commonSplitRequest,
    "Butter for Aarav and Riya, everything else is in the common split",
    "Only the butter for Aarav and Riya and split the rest equally",
    "Everything in the common split except butter for Aarav and Riya",
    "Butter for Aarav and Riya. The rest shared by everyone.",
    "Split butter between Aarav and Riya, put everything else in the common split",
    "Butter for Aarav and Riya, split everything else among everyone",
    "Butter for Aarav and Riya, split the rest between all of us",
    "Butter for Aarav and Riya, everything else should be split evenly among all of us",
    "Butter for Aarav and Riya, all other items in common split",
    "Butter for Aarav and Riya, the rest of the items go in the common split",
  ]) {
    assert.deepEqual(
      checkoutCommand(message),
      {
        kind: "cart_split",
        exceptions: [{ terms: ["butter"], names: "aarav and riya" }],
      },
      message,
    );
  }
  assert.deepEqual(
    checkoutCommand(
      "Pasta for me; milk for Riya and Jeet; the rest in common split",
    ),
    {
      kind: "cart_split",
      exceptions: [
        { terms: ["pasta"], names: "me" },
        { terms: ["milk"], names: "riya and jeet" },
      ],
    },
  );
  for (const question of [
    "Is everything else in the common split?",
    "Don't put everything in the common split",
    "What if we split the rest equally?",
  ])
    assert.equal(checkoutCommand(question), null);
});

test("conversational allocations distinguish the speaker from named recipients", () => {
  for (const message of butterRequests) {
    const cmd = checkoutCommand(message);
    assert.ok(cmd?.kind === "item_split", message);
    assert.equal(cmd.term, "butter");
    assert.equal(cmd.includeSender, false);
    assert.deepEqual(cmd.names.split(" and ").sort(), ["aarav", "riya"]);
  }
  const unclear = checkoutCommand("Nomi, split butter differently");
  assert.ok(unclear?.kind === "cart_split" && "error" in unclear);
  assert.deepEqual(checkoutCommand(commonOrder), {
    kind: "cart_split",
    exceptions: [],
  });
  for (const message of [
    butterException,
    "This order is common except butter for Aarav and Riya",
  ]) {
    assert.deepEqual(checkoutCommand(message), {
      kind: "cart_split",
      exceptions: [{ terms: ["butter"], names: "aarav and riya" }],
    });
  }
  for (const message of [
    "I will not have butter",
    "Is butter in Aarav and Riya’s share?",
    "Don't split the order evenly",
    "Is this order common?",
    "Recipe for pasta",
  ]) {
    assert.equal(checkoutCommand(message), null, message);
  }
});

test("comma-free additions preserve quantities, multiword products and recipients", () => {
  const order = parseAdd(
    "Please add milk onions tomatoes and ginger garlic paste for me",
    people,
    3,
  );
  assert.deepEqual(order?.memberIds, [3]);
  assert.deepEqual(
    order?.items?.map((i) => i.itemHint),
    ["milk", "onions", "tomatoes", "ginger garlic paste"],
  );
  assert.deepEqual(
    parseAdd("Also add milk, onions and tomatoes.", people, 3)?.items,
    order?.items?.slice(0, 3),
  );
  assert.deepEqual(
    parseAdd("add two almond milk 3 onions bread", people, 3)?.items,
    [
      { itemHint: "almond milk", quantity: 2 },
      { itemHint: "onions", quantity: 3 },
      { itemHint: "bread", quantity: 1 },
    ],
  );
  assert.equal(parseAdd("add Sara Lee bread", people, 3)?.items?.length, 1);
});

test("equal sharing covers the current cart without inventing exceptions", () => {
  for (const request of [
    "Nomi split everything in common equally",
    "All items in cart are shared",
    "Split all items in the cart evenly",
    "Share everything equally among all of us",
  ]) {
    assert.deepEqual(checkoutCommand(request), {
      kind: "cart_split",
      exceptions: [],
    });
  }
  for (const request of [
    "Split everything in common equally except milk",
    "Should we split everything in common equally?",
    "Don't split everything in common equally",
  ]) {
    assert.notDeepEqual(checkoutCommand(request), {
      kind: "cart_split",
      exceptions: [],
    });
  }
});

import {usageWeight, discrepancy} from "../src/services/expense.service";
import {consentRequest} from "../src/services/shopping-intent";
test("chat caps do not mix quantity with unit limits",()=>{
 assert.deepEqual(consentRequest("Nomi add 2 milk any brand under $4"),{text:"add 2 milk",terms:{cap:399,rule:"any"}});
 assert.equal(consentRequest("add bread skip if out")?.terms.rule,"skip");
 assert.equal(consentRequest("Add 2 milk only lactose-free up to $4.50")?.terms.cap,450);
});
test("diet, absence, guest windows and weighted rounding",()=>{
 const rules={vegan:true,halal:true,awayUntil:100,guests:1,guestUntil:200,rates:{1:50},exclude:["coffee","peanut"]};
 const l={...b.lines[0],shared:true};
 for(const name of ["Coffee","Peanut oil","Beef","Milk","Apples"])assert.equal(usageWeight({...l,name},rules,50),0,name);
 assert.equal(usageWeight({...l,name:"Rice"},rules,50),100);
 assert.equal(usageWeight({...l,name:"Rice"},rules,201),50);
 assert.equal(usageWeight({...l,name:"Chicken"},{...rules,vegan:false},201),0);
 for(let i=1;i<=500;i++){
 const result=split({...b,lines:[{...l,quantity:1,unit:i,weights:{1:0,2:i,3:50}}]},3);
 assert.equal(result.shares[0].cents,0);
 assert.equal(result.shares.reduce((s,m)=>s+m.cents,0),i+3);
 }
});
test("wrong replacements, partial credits and missing items are not double-counted",()=>{
 const line={...b.lines[0],unit:250,quantity:2};
 const d={quantity:1,charged:550,wrong:"",refunded:100,filed:false};
 assert.deepEqual(discrepancy(line,d),{planned:500,delta:50,claim:200,net:250});
 assert.equal(discrepancy(line,{...d,wrong:"Other"}).net,0);
 assert.equal(discrepancy(line,{...d,refunded:300}).claim,0);
 assert.equal(discrepancy(line,{...d,quantity:0,refunded:550}).claim,0);
});
