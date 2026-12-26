import { conversationContextStorage } from "../src/lib/memory/conversationContext";
import type { State } from "../src/lib/graph/state";
import { cartTools, resumeEdit } from "../src/lib/graph/nodes/CartEditNode";
import test from "node:test";
import assert from "node:assert/strict";
import { builder } from "../src/lib/graph/builder";
import { MemorySaver } from "@langchain/langgraph";
import { pool } from "../src/lib/db/pool";
import { llm } from "../src/lib/langchain/chat";

// Exercise POST, NDJSON, authenticated chat service, reply lookup and the real
// graph. Replace network services and framework request storage at the boundary.
test("mobile chat continues a recipe and resolves a full shared list reply", async (t) => {
  t.mock.method(globalThis, "fetch", async () => {
    throw Error("Network disabled in chat test");
  });
  t.mock.method(llm, "invoke", async () => ({ content: "" }));
  const graph = builder.compile({ checkpointer: new MemorySaver() });
  const rows: any[] = [];
  const searches: string[] = [];
  const messages: string[] = [];
  const stub = (name: string, exports: object) => {
    const key = require.resolve(name);
    const old = require.cache[key];
    require.cache[key] = { loaded: true, exports } as NodeModule;
    t.after(() => {
      if (old) require.cache[key] = old;
      else delete require.cache[key];
    });
  };
  stub("next/server", { after: () => {} });
  stub("../src/lib/auth/auth", { getCurrentUser: async () => ({ id: 7 }) });
  stub("../src/lib/auth/auth-request", { verifyRequestOrigin: () => true });
  stub("../src/lib/pusher/server", {
    pusherServer: { trigger: async () => {} },
  });
  stub("../src/lib/graph/graph", { getCompiledGraph: async () => graph });
  stub("../src/lib/memory/contextBuilder", {
    buildConversationContext: async ({ currentMessageId }: any) => ({
      currentUser: { id: 7, name: "Alex" },
      group: {
        id: 4,
        members: [
          { id: 7, name: "Alex" },
          { id: 9, name: "Sam" },
        ],
      },
      currentMessageId,
      userMemories: [],
      conversationHistory: rows.slice(0, -1).map((r) => ({
        ...r,
        senderId: "7",
        replyToId: r.metadata.reply_to_message_id,
        recipeOffer: r.metadata.recipeOffer,
      })),
    }),
  });
  const { POST } = require("../src/app/api/get-ai-response/route");
  t.mock.method(pool, "query", async (sql: string, args: any[]) => {
    if (sql.includes("INSERT INTO public.messages")) {
      const role = sql.includes("'user'") ? "user" : "assistant";
      const row = {
        id: rows.length + 1,
        role,
        content: args.at(-2),
        metadata: JSON.parse(args.at(-1)),
        author: role === "assistant" ? "Nomi" : "Alex",
      };
      rows.push(row);
      return { rows: [row] };
    }
    if (sql.includes("SELECT m.content"))
      return { rows: args[0] === "group_4" ? [rows[Number(args[1]) - 1]] : [] };
    if (sql.includes('AS "recipeOffer"'))
      return {
        rows: rows
          .filter(
            (r) =>
              r.metadata.recipeOffer && (!args[4] || String(r.id) === args[4]),
          )
          .reverse()
          .map((r) => ({ ...r, recipeOffer: r.metadata.recipeOffer })),
      };
    if (sql.includes("FROM public.products")) {
      searches.push(args[0]);
      return {
        rows: [1, 2].map((id) => ({ id, name: args[0], price_cents: 200 })),
      };
    }
    return { rows: [], rowCount: 1 };
  });
  t.mock.method(pool, "connect", async () => ({
    query: async (sql: string) => {
      if (sql.includes("UPDATE public.messages")) return { rowCount: 1 };
      if (sql.includes("household_group_members"))
        return { rows: [{ id: 7, name: "Alex" }], rowCount: 1 };
      return { rows: [], rowCount: 1 };
    },
    release() {},
  }));
  t.mock.method(llm, "withStructuredOutput", () => ({
    invoke: async (input: any) => {
      if (input[0].content.startsWith("Group this"))
        return { clauses: ["bread for me", "milk for everyone"] };
      messages.push(input[1].content);
      const revised = messages.length === 2;
      return {
        answer: revised
          ? "Layer it on the chicken."
          : "Chicken sandwich for two.",
        plan: {
          title: "Chicken sandwich",
          servings: "2",
          ingredients: (revised
            ? ["bread", "chicken", "American cheese"]
            : ["bread", "chicken"]
          ).map((grocery) => ({ grocery, amount: "2" })),
          steps: ["Assemble."],
        },
      };
    },
  }));
  t.mock.method(llm, "stream", async function* () {
    yield { content: "Which options would you like?" };
  });
  async function send(message: string, replyToId?: string) {
    const response = await POST({
      json: async () => ({ message, threadId: "group_4", replyToId }),
    });
    const events = (await response.text())
      .trim()
      .split("\n")
      .map((s: string) => JSON.parse(s));
    assert.equal(events.at(-1).type, "done", JSON.stringify(events.at(-1)));
    return rows.at(-1);
  }
  const first = await send(
    "I want to make chicken sandwich tonight can you help me with that?",
  );
  const revised = await send(
    "Can I put American cheese inside?",
    String(first.id),
  );
  assert.equal(revised.content, "Layer it on the chicken.");
  assert.equal(JSON.parse(messages[1]).previous.servings, "2");
  assert.equal(
    JSON.parse(messages[1]).turn.currentRequest.repliedTo.author,
    "Nomi",
  );
  await send("Perfect, add all ingredients.");
  assert.deepEqual(searches.splice(0), ["bread", "chicken", "american cheese"]);
  const list =
    "Want to add breads, milks, pasta, cheese, panner, onions, tomatoes, potatoes all in common";
  const original = await send(list);
  assert.equal(original.metadata.suggestions.length, 8);
  const reply = await send(
    "Add these.",
    String(original.metadata.reply_to_message_id),
  );
  assert.equal(reply.metadata.suggestions.length, 8);
  assert.ok(
    reply.metadata.suggestions.every(
      (c: any) => c.shared && c.requestedByUserId === 7 && c.groupId === 4,
    ),
  );
  assert.deepEqual(searches.slice(8), [
    "bread",
    "milk",
    "pasta",
    "cheese",
    "paneer",
    "onions",
    "tomatoes",
    "potatoes",
  ]);
  const mixed = await send("Add bread for me and milk for everyone");
  assert.deepEqual(
    mixed.metadata.suggestions.map((c: any) => [
      c.itemHint,
      c.shared,
      c.memberIds,
    ]),
    [
      ["bread", true, [7]],
      ["milk", true, undefined],
    ],
  );
  const lines = ["Fresh Slicing Tomatoes", "Cherry Tomatoes", "Whole Milk"].map(
    (name, id) => ({ name, id: id + 1, quantity: 1, owner: 7, shared: true }),
  );
  let version = 1;
  const edits: number[][] = [];
  t.mock.method(cartTools, "shopping", async (ctx: any, action?: any) => {
    assert.equal(ctx.groupId, 4);
    assert.equal(ctx.userId, 7);
    if (action) {
      assert.equal(action.kind, "edit");
      assert.equal(action.version, String(version++));
      lines[action.line - 1].quantity = action.quantity;
      edits.push([action.line, action.quantity]);
    }
    return { basket: { lines }, version: String(version) };
  });
  await send("make slicing tomatoes 3x");
  assert.deepEqual(edits, [[1, 3]]);
  await send("Perfect");
  await send("actually make it 2");
  assert.deepEqual(edits.at(-1), [1, 2]);
  await send("make tomatoes 5x");
  assert.equal(edits.length, 2);
  await send("the second one");
  assert.deepEqual(edits.at(-1), [2, 5]);
  await send("make slicng tomatoes 4");
  assert.equal(edits.length, 3);
  await send("yes please");
  assert.deepEqual(edits.at(-1), [1, 4]);
  await send("yes please");
  assert.equal(edits.length, 4);
  const proposal = await send("make whol milk 6");
  version++;
  await send("yes please", String(proposal.id));
  assert.equal(edits.length, 4);
  await send(
    "set that to 2",
    String(rows.find((r) => r.content === "make slicing tomatoes 3x").id),
  );
  assert.deepEqual(edits.at(-1), [1, 2]);
  assert.equal(edits.length, 5);
  await send("make tomatoes 7x");
  await send("cherry");
  assert.deepEqual(edits.at(-1), [2, 7]);
  const pending = await send("set whol milk to 3");
  await send("Perfect");
  await send("yes please", String(pending.id));
  assert.deepEqual(edits.at(-1), [3, 3]);
  await send("make whol milk 8");
  await send("no thanks");
  await send("yes please");
  assert.equal(edits.length, 7);
});

test(
  "reset links expire, are single-use and revoke sessions",
  { skip: !process.env.NOMI_TEST_DATABASE_URL },
  async (t) => {
    const { Pool } = await import("pg");
    const schema = "reset_" + crypto.randomUUID().replaceAll("-", "");
    const db = new Pool({
      connectionString: process.env.NOMI_TEST_DATABASE_URL,
    });
    await db.query("CREATE SCHEMA " + schema);
    t.after(async () => {
      await db.query("DROP SCHEMA " + schema + " CASCADE");
      await db.end();
    });
    const query = (sql: string, args?: any[]) =>
      db.query(sql.replaceAll("public.", schema + "."), args);
    await query(`CREATE TABLE public.users(id bigint PRIMARY KEY,email text,password_hash text);
 CREATE TABLE public.user_sessions(user_id bigint,revoked_at timestamptz);
 INSERT INTO public.users VALUES(1,'alex@example.org','old');
 INSERT INTO public.user_sessions VALUES(1,null);`);
    const { readFileSync } = await import("node:fs");
    await query(readFileSync("scripts/migrations/password-reset.sql", "utf8"));
    t.mock.method(pool, "query", query);
    for (const key of [
      "SMTP_HOST",
      "SMTP_USER",
      "SMTP_PASSWORD",
      "SMTP_FROM",
    ]) {
      const prior = process.env[key];
      process.env[key] = "mock";
      t.after(() => {
        if (prior === undefined) delete process.env[key];
        else process.env[key] = prior;
      });
    }
    let work: () => Promise<void>;
    let code = "";
    const stub = (name: string, exports: object) => {
      const key = require.resolve(name);
      const old = require.cache[key];
      require.cache[key] = { loaded: true, exports } as NodeModule;
      t.after(() => {
        if (old) require.cache[key] = old;
        else delete require.cache[key];
      });
    };

    stub("next/server", {
      after: (fn: typeof work) => {
        work = fn;
      },
    });
    stub("../src/lib/auth/auth-request", { verifyRequestOrigin: () => true });
    stub("../src/lib/auth/auth-rate-limit", {
      checkAuthRateLimit: async () => true,
    });
    stub("../src/lib/auth/auth", { hashPassword: async () => "changed" });
    stub("../src/lib/email/mailer", {
      sendResetLink: async (_: string, value: string) => {
        code = value;
      },
    });
    const { POST } = require("../src/app/api/password-reset/route");
    const send = (email = "alex@example.org", value?: string) =>
      POST({
        headers: new Headers(),
        json: async () => ({
          ...(value
            ? { token: value, password: "a-long-new-password" }
            : { email }),
        }),
      });
    assert.equal((await send("missing@example.org")).status, 200);
    await work!();
    assert.equal(code, "");
    await send();
    await work!();
    assert.match(code, /^[A-Za-z0-9_-]{43}$/);
    const old = code;
    assert.notEqual(
      (await query("SELECT digest FROM public.nomi_password_resets")).rows[0]
        .digest,
      code,
    );
    await send();
    await work!();
    assert.notEqual(code, old);
    assert.equal((await send(undefined, old)).status, 400);
    assert.equal((await send(undefined, "00000000")).status, 400);
    await query("UPDATE public.nomi_password_resets SET expires_at=now()");
    assert.equal((await send(undefined, code)).status, 400);
    await send();
    await work!();
    const results = await Promise.all([
      send(undefined, code),
      send(undefined, code),
    ]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 400]);
    assert.equal(
      (await query("SELECT password_hash FROM public.users")).rows[0]
        .password_hash,
      "changed",
    );
    assert.ok(
      (await query("SELECT revoked_at FROM public.user_sessions")).rows[0]
        .revoked_at,
    );
  },
);

test("cart confirmations require the same member, group, source turn and lifetime", () => {
  const state = {
    message: "yes please",
    senderId: "7",
    groupId: 4,
    cartMemory: {
      user: 7,
      group: 4,
      pending: true,
      expires: Date.now() + 60000,
      turn: 18,
      version: "a",
      targets: [{ id: 42, name: "Flour", quantity: 3 }],
    },
  } as State;
  const resolve = (id: number, user: number, source: number) =>
    conversationContextStorage.run(
      {
        group: { id },
        currentUser: { id: user },
        conversationHistory: [{ role: "assistant", replyToId: source }],
      } as import("../src/lib/memory/types").ConversationContext,
      () => resumeEdit(state),
    );
  assert.deepEqual(resolve(4, 7, 18), { index: 0 });
  assert.equal(resolve(5, 7, 18), null);
  assert.equal(resolve(4, 8, 18), null);
  assert.equal(resolve(4, 7, 19), null);
  state.cartMemory!.expires = 0;
  assert.equal(resolve(4, 7, 18), null);
});
