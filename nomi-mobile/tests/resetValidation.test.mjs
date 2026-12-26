import test from "node:test";
import assert from "node:assert/strict";
import { resetPasswordError } from "../src/resetValidation.ts";

test("password reset distinguishes missing, short, long and mismatched input", () => {
  const valid = "Strong pass1";
  assert.match(resetPasswordError("", ""), /Enter/);
  assert.match(resetPasswordError(valid.slice(1), valid.slice(1)), /1 more character /);
  assert.match(resetPasswordError(valid, ""), /again/);
  assert.match(resetPasswordError(valid, valid + " "), /match/);
  assert.match(resetPasswordError(valid, valid.toLowerCase()), /match/);
  assert.match(resetPasswordError("a".repeat(129), "a".repeat(129)), /128/);
  for (const password of [valid, "a".repeat(128)]) {
    assert.equal(resetPasswordError(password, password), "");
  }
});
