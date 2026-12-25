import { test } from "node:test";
import assert from "node:assert/strict";
import { foregroundBehavior, pushDestination } from "../src/push-policy.ts";

test("chat and expense alerts stay silent in the foreground", () => {
  assert.deepEqual(foregroundBehavior, {
    shouldShowBanner: false,
    shouldShowList: false,
    shouldPlaySound: false,
    shouldSetBadge: false,
  });
});

test("notification taps respect the account and route old chat and new expense payloads", () => {
  const data = { groupId: 2, userId: 7 };
  assert.deepEqual(pushDestination(data, 7), { groupId: 2, tab: "Chat" });
  assert.deepEqual(
    pushDestination({ ...data, type: "expense", orderId: 3 }, 7),
    { groupId: 2, tab: "Expenses" },
  );
  assert.equal(pushDestination(data, 9), undefined);
  assert.equal(pushDestination({ ...data, groupId: 0 }, 7), undefined);
  assert.equal(pushDestination(null, 7), undefined);
});

test("a price exception opens Cart for the addressed account only", () => {
  const data = { type: "decision", groupId: 5, userId: 3 };
  assert.deepEqual(pushDestination(data, 3), { groupId: 5, tab: "Cart" });
  assert.equal(pushDestination(data, 7), undefined);
});
