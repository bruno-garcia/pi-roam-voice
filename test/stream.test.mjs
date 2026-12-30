import assert from "node:assert/strict";
import test from "node:test";
import { Narration, playQueue } from "../stream.ts";

const message = (text, final = false, timestamp = 1) => ({
  final,
  message: { role: "assistant", timestamp, content: [{ type: "text", text }] },
});

test("cumulative partials speak once and commit flushes unfinished text", () => {
  const n = new Narration();
  assert.deepEqual(n.take(message("The cost is 3.")), []);
  assert.deepEqual(n.take(message("The cost is 3.50 dollars. Here")), [
    "The cost is 3.50 dollars.",
  ]);
  assert.deepEqual(n.take(message("The cost is 3.50 dollars. Here")), []);
  assert.deepEqual(
    n.take(message("The cost is 3.50 dollars. Here is why! No")),
    ["Here is why!"],
  );
  assert.deepEqual(
    n.take(message("The cost is 3.50 dollars. Here is why! No extras", true)),
    ["No extras"],
  );
  assert.deepEqual(
    n.take(message("The cost is 3.50 dollars. Here is why! No extras", true)),
    [],
  );
});
test("thinking, tool arguments and code are not spoken", () => {
  const n = new Narration();
  assert.deepEqual(
    n.take({
      message: {
        role: "assistant",
        content: [
          { type: "thinking", text: "Hidden. Still hidden." },
          { type: "toolCall", text: "Tool. Arguments." },
        ],
      },
      final: false,
    }),
    [],
  );
  assert.deepEqual(
    n.take(message("Hello there. ```js\nconst x = 1; // secret. more")),
    ["Hello there."],
  );
  assert.deepEqual(
    n.take(
      message(
        "Hello there. ```js\nconst x = 1; // secret. more\n```\nBye!",
        true,
      ),
    ),
    ["Code is in the chat.", "Bye!"],
  );
});
test("a new generation following a tool round gets its own prefix", () => {
  const n = new Narration();
  assert.deepEqual(n.take(message("Checking now. I")), ["Checking now."]);
  assert.deepEqual(n.take(message("Here is your answer.", true, 2)), [
    "Here is your answer.",
  ]);
});
test("no intermediate update still reads the full answer", () => {
  assert.deepEqual(new Narration().take(message("All done.", true)), [
    "All done.",
  ]);
});
test(
  "the first sentence plays before the second one is available",
  { timeout: 1500 },
  async () => {
    const spoken = [];
    const next = Promise.withResolvers();
    const started = Promise.withResolvers();
    async function* feed() {
      yield "First.";
      await next.promise;
      yield "Second.";
    }
    const playback = playQueue(
      feed(),
      new AbortController().signal,
      async (part) => part,
      async (part) => {
        spoken.push(part);
        started.resolve();
      },
    );
    await started.promise;
    assert.deepEqual(spoken, ["First."]);
    next.resolve();
    await playback;
    assert.deepEqual(spoken, ["First.", "Second."]);
  },
);
test("interruption discards prefetched phrases", async () => {
  const c = new AbortController(),
    spoken = [];
  async function* feed() {
    yield "First.";
    yield "Never.";
  }
  await assert.rejects(
    playQueue(
      feed(),
      c.signal,
      async (s) => s,
      async (s) => {
        spoken.push(s);
        c.abort();
      },
    ),
    { name: "AbortError" },
  );
  assert.deepEqual(spoken, ["First."]);
});
