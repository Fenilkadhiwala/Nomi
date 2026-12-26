import { test } from "node:test";
import assert from "node:assert/strict";
import { startDictation } from "../src/dictationSession.ts";

function session({ available = true, granted = true } = {}) {
  const listeners = new Map(),
    starts = [],
    drafts = [],
    errors = [],
    phases = [];
  let requests = 0,
    aborts = 0;
  const cancel = startDictation(
    {
      supportsOnDeviceRecognition: () => available,
      async requestMicrophonePermissionsAsync() {
        requests++;
        return { granted };
      },
      addListener(name, fn) {
        listeners.set(name, fn);
        return { remove: () => listeners.delete(name) };
      },
      start(options) {
        starts.push(options);
      },
      abort() {
        aborts++;
      },
    },
    {
      phase: (value) => phases.push(value),
      error: (message) => errors.push(message),
      transcript: (text) => drafts.push(text),
    },
  );
  return {
    listeners,
    starts,
    drafts,
    errors,
    phases,
    cancel,
    requests: () => requests,
    aborts: () => aborts,
  };
}

test("no network fallback or microphone request without a local recognizer", async () => {
  const s = session({ available: false });
  await Promise.resolve();
  assert.equal(s.requests(), 0);
  assert.equal(s.starts.length, 0);
  assert.equal(s.errors.length, 1);
  s.cancel();
});

test("permission denial and closing the sheet during permission do not start dictation", async () => {
  const denied = session({ granted: false });
  const cancelled = session();
  cancelled.cancel();
  await Promise.resolve();
  assert.equal(denied.starts.length, 0);
  assert.equal(denied.errors.length, 1);
  assert.equal(cancelled.starts.length, 0);
  assert.equal(cancelled.listeners.size, 0);
  denied.cancel();
});

test("local single-utterance recognition previews text without saving audio", async () => {
  const s = session();
  await Promise.resolve();
  assert.equal(s.starts.length, 1);
  assert.equal(s.starts[0].requiresOnDeviceRecognition, true);
  assert.equal(s.starts[0].recordingOptions.persist, false);
  assert.equal(s.starts[0].continuous, false);
  s.listeners.get("start")();
  s.listeners.get("result")({ results: [{ transcript: "  Two apples  " }] });
  s.listeners.get("end")();
  assert.deepEqual(s.phases, ["listening", "finished"]);
  assert.deepEqual(s.drafts, ["Two apples"]);
  s.cancel();
  assert.equal(s.aborts(), 0);
  assert.equal(s.listeners.size, 0);
});

test("closing or backgrounding cancels a live session just once", async () => {
  const s = session();
  await Promise.resolve();
  s.cancel();
  s.cancel();
  assert.equal(s.aborts(), 1);
  assert.equal(s.listeners.size, 0);
});
