import { test } from "node:test";
import assert from "node:assert/strict";
import {
  apiOrigin,
  timeline,
  decodeStream,
  choicesFor,
  recipeActionId,
  canChoose,
  inviteToken,
  cents,
} from "../src/logic.ts";
import { choiceCaption } from "../src/shared/productChoices.ts";
import { split, outstanding, balances } from "../src/shared/expense.service.ts";
import {
  bearer,
  requestAllowed,
} from "../../nomi/src/lib/auth/client-session.ts";

const thread = "group_12";
const choice = {
  itemIndex: 0,
  groupId: 12,
  requestedByUserId: 1,
  sourceMessageId: 41,
  expiresAt: new Date(Date.now() + 3600000).toISOString(),
  itemHint: "bread",
  products: [{ id: 4, name: "Classic White Bread" }],
};
const reply = {
  role: "assistant",
  content: "Pick a loaf",
  id: 42,
  thread_id: thread,
  metadata: { reply_to_message_id: 41, suggestions: [choice] },
};
const chunk = {
  type: "chunk",
  threadId: thread,
  streamId: "stream-0",
  sequence: 1,
  content: "Hello",
};

test("a recipe button survives another member chatting but hides after a reply, expiry or account change", () => {
  const plan = {
    ...reply,
    id: "123",
    metadata: {
      recipeOffer: { userId: 1, expiresAt: 1234, groceries: ["pizza sauce"] },
    },
  };
  const other = { role: "user", sender_id: "2", content: "hey" };
  assert.equal(recipeActionId([plan, other], 1, 1233), plan.id);
  assert.equal(
    recipeActionId([plan, { ...other, sender_id: "1" }], 1, 1233),
    undefined,
  );
  assert.equal(recipeActionId([plan], 1, 1234), undefined);
  assert.equal(recipeActionId([plan], 2, 1233), undefined);
  assert.equal(
    recipeActionId(
      [{ ...plan, metadata: { ...plan.metadata, is_streaming: true } }],
      1,
      1233,
    ),
    undefined,
  );
});

test("Realtime and HTTP chunks merge once and in sequence, even after fetching history", () => {
  const feed = timeline(thread);
  feed.event({ ...chunk, sequence: 2, content: " there" });
  assert.equal(feed.list().length, 0);
  feed.event(chunk);
  feed.event(chunk);
  assert.deepEqual(
    feed.list().map((m) => m.content),
    ["Hello there"],
  );
  const final = {
    ...reply,
    content: "Hello there!",
    metadata: { stream_id: chunk.streamId },
  };
  feed.event({ type: "message", message: final });
  feed.put(final);
  feed.event(chunk);
  assert.deepEqual(
    feed.list().map((m) => m.content),
    ["Hello there!"],
  );
  assert.equal(feed.list()[0].id, "42");
});
test("Other households and silent turns do not add a response", () => {
  const feed = timeline(thread);
  feed.event({ ...chunk, threadId: "group_123" });
  feed.put({ ...reply, thread_id: "group_2" });
  feed.event({ type: "silent" });
  assert.deepEqual(feed.list(), []);
});
test("Errors and abandoned streams clear the live bubble without discarding saved replies", () => {
  const feed = timeline(thread);
  feed.put(reply);
  feed.event(chunk);
  assert.equal(feed.prune(), false);
  assert.equal(feed.prune(Date.now() + 121000), true);
  feed.event(chunk);
  feed.event({ ...chunk, streamId: "other" });
  feed.event({ ...chunk, streamId: "other", type: "error" });
  assert.deepEqual(
    feed.list().map((m) => m.content),
    [reply.content],
  );
});
test("NDJSON parsing handles partial lines and detects interrupted and failed responses", () => {
  const seen = [];
  const decoder = decodeStream((e) => seen.push(e.type));
  decoder.push('{"type":"acc');
  decoder.push('epted"}\n{"type":"silent"}\n{"type":"done"}');
  decoder.finish();
  assert.deepEqual(seen, ["accepted", "silent", "done"]);
  assert.throws(() => decodeStream(() => {}).finish(), /interrupted/);
  assert.throws(
    () =>
      decodeStream(() => {}).push(
        '{"type":"request_error","message":"offline"}\n',
      ),
    /offline/,
  );
});
test("Only the correct message, group and requester can act on an unexpired suggestion", () => {
  assert.deepEqual(choicesFor(reply, 12), [choice]);
  assert.deepEqual(choicesFor(reply, 99), []);
  assert.deepEqual(
    choicesFor(
      { ...reply, metadata: { ...reply.metadata, reply_to_message_id: 22 } },
      12,
    ),
    [],
  );
  assert.equal(canChoose(choice, 1), true);
  assert.equal(canChoose(choice, 2), false);
  assert.equal(canChoose({ ...choice, expiresAt: undefined }, 1), false);
  assert.equal(
    canChoose({ ...choice, expiresAt: "2000-01-01T00:00:00Z" }, 1),
    false,
  );
  assert.equal(
    choiceCaption(
      "Which bread would you like?\n1. Classic White Bread\nRequested quantity: 1",
      [choice],
    ),
    "",
  );
});
test("Reloading an older reply cannot reopen a completed product choice", () => {
  const feed = timeline(thread);
  feed.put({
    ...reply,
    metadata: {
      ...reply.metadata,
      suggestions: [{ ...choice, selectedProductId: 4 }],
    },
  });
  feed.put(reply);
  const [pick] = choicesFor(feed.list()[0], 12);
  assert.equal(pick.selectedProductId, 4);
  assert.equal(canChoose(pick, 1), false);
});
test("Invite links accept Nomi web and app links and reject another domain", () => {
  const token = "ba".repeat(32);
  for (const start of [
    "nomi://invite/",
    "https://shopwithnomi.com/invite/",
    "https://www.shopwithnomi.com/invite/",
    "",
  ])
    assert.equal(inviteToken(start + token), token);
  assert.equal(
    inviteToken("https://shopwithnomi.com.example/invite/" + token),
    undefined,
  );
  assert.equal(inviteToken("nomi://invite/" + token.slice(2)), undefined);
});
test("Receipt amounts stay in integer cents", () => {
  assert.equal(cents("0.01"), 1);
  assert.equal(cents("5,2"), 520);
  assert.equal(cents("62.50"), 6250);
  for (const invalid of ["1.999", "-1", "1e3", "", "12.34abc", "100.01"])
    assert.ok(Number.isNaN(cents(invalid, 10000)));
});
const basket = {
  members: [
    { id: 3, name: "Fenil 42" },
    { id: 1, name: "Nabhi Shah" },
    { id: 2, name: "Fenil Kadhiwala" },
  ],
  lines: [
    ...[999, 500, 498, 698, 690, 549, 1458].map((unit, i) => ({
      id: i + 1,
      owner: 2,
      unit,
      quantity: 1,
      shared: true,
    })),
    {
      id: 8,
      name: "Eggs",
      owner: 2,
      unit: 429,
      quantity: 2,
      shared: true,
      memberIds: [1, 3],
    },
  ],
};
test("Everything common except eggs between Nabhi and Fenil 42 totals exactly $62.50", () => {
  const { total, shares } = split(basket);
  assert.equal(total, 6250);
  assert.deepEqual(
    shares.map((s) => [s.id, s.cents]),
    [
      [1, 2227],
      [2, 1797],
      [3, 2226],
    ],
  );
  assert.throws(
    () =>
      split({
        ...basket,
        lines: [{ ...basket.lines.at(-1), memberIds: [1, 99] }],
      }),
    /participants/,
  );
});
test("Payments create no debt until posting, and settlements and test orders stay out of debts", () => {
  const order = {
    id: 6,
    basket,
    status: "paid",
    payer: 2,
    fee: 0,
    received: [],
  };
  assert.deepEqual(outstanding(order), []);
  const posted = { ...order, expensePosted: true };
  assert.equal(balances([posted], 1)[0].cents, -2227);
  assert.deepEqual(
    outstanding({ ...posted, received: [1] }).map((s) => s.id),
    [3],
  );
  assert.deepEqual(balances([{ ...posted, mode: "stripe_test" }], 2), []);
});
test("API base URLs must be bare origins and production requires HTTPS", () => {
  assert.equal(
    apiOrigin("https://shopwithnomi.com/", false),
    "https://shopwithnomi.com",
  );
  assert.equal(apiOrigin("http://10.0.2.2:3000", true), "http://10.0.2.2:3000");
  for (const value of [
    "http://local.test",
    "https://example.org/api",
    "https://username@example.org",
    "https://example.org?foo",
  ])
    assert.throws(() => apiOrigin(value, false));
});
test("Native transport never accepts browser cookies or cross-site requests", () => {
  const expected = "https://shopwithnomi.com";
  const native = { "x-nomi-client": "native" };
  const allow = (h) => requestAllowed(new Headers(h), expected);
  assert.equal(allow({ origin: expected }), true);
  assert.equal(allow({}), false);
  assert.equal(allow({ origin: expected + ".example" }), false);
  assert.equal(allow(native), true);
  assert.equal(allow({ ...native, origin: "https://unrelated.test" }), false);
  assert.equal(allow({ ...native, cookie: "session=abc" }), false);
  assert.equal(allow({ ...native, "sec-fetch-site": "same-origin" }), false);
  assert.equal(bearer(new Headers({ authorization: "Bearer a.b.c" })), "a.b.c");
  assert.equal(bearer(new Headers({ authorization: "Basic abc" })), undefined);
});
