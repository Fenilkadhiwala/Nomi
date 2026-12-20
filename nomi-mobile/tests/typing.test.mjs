import { test } from "node:test";
import assert from "node:assert/strict";
import { typingRoster, typingLabel } from "../src/typing.ts";

test("typing is grouped by person, excluding self and other rooms", () => {
  const room = typingRoster(1),
    other = typingRoster(1);
  for (const [userId, session] of [
    [1, "a"],
    [2, "b"],
    [3, "c"],
    [2, "d"],
  ])
    room.receive({ userId, session, sequence: 1, typing: true }, 0);
  assert.deepEqual(room.active(1), [2, 3]);
  assert.deepEqual(other.active(1), []);
  room.sent(2);
  assert.deepEqual(room.active(2), [3]);
  assert.equal(
    typingLabel(["Jay", "Riya", "Jeet"]),
    "Jay, Riya and Jeet are typing…",
  );
  assert.equal(typingLabel(["Jay", "Riya"]), "Jay and Riya are typing…");
  assert.equal(typingLabel(["Jay"]), "Jay is typing…");
  assert.equal(typingLabel([]), "");
});
test("stale starts cannot revive a stopped session and lost stops expire", () => {
  const room = typingRoster(1);
  const start = { userId: 2, session: "b", sequence: 1, typing: true };
  room.receive({ ...start, sequence: 2, typing: false }, 10);
  room.receive(start, 20);
  assert.deepEqual(room.active(30), []);
  room.receive({ ...start, sequence: 3 }, 40);
  assert.deepEqual(room.active(5000), [2]);
  assert.deepEqual(room.active(5600), []);
});
