import assert from "node:assert/strict";
import test from "node:test";
import { Gate, Interrupt, echo, spoken } from "../turns.ts";

for (const rate of [44100, 48000]) {
  const frame = (level) => new Float32Array(2048).fill(level);
  test(`speech survives a short pause and ends after silence at ${rate}`, () => {
    const gate = new Gate();
    const feed = (seconds, level) => {
      let status;
      for (let n = 0; n < seconds * rate; n += 2048) {
        status = gate.push(frame(level), rate);
        if (status === "done") break;
      }
      return status;
    };
    assert.equal(feed(2, 0.001), "listening");
    assert.equal(feed(0.6, 0.12), "hearing");
    assert.equal(feed(0.6, 0), "hearing");
    assert.equal(feed(0.6, 0.12), "hearing");
    assert.equal(feed(1.3, 0), "done");
  });
  test(`a tap does not trigger a probe, rejected noise restores volume at ${rate}`, () => {
    const detector = new Interrupt();
    assert.equal(detector.push(frame(0.5), rate), undefined);
    for (let i = 0; i < 15; i++)
      assert.equal(detector.push(frame(0), rate), undefined);
    assert.equal(detector.ducked, false);
    let probes = 0;
    for (let i = 0; i < Math.ceil((1.1 * rate) / 2048); i++) {
      if (detector.push(frame(0.1), rate)) {
        assert.equal(detector.ducked, true);
        probes++;
        detector.rejected();
      }
    }
    assert.equal(probes, 2);
    assert.equal(detector.ducked, false);
  });
}
test("spoken text omits code and strips link targets", () => {
  assert.equal(
    spoken("**Read** [here](https://example.org). ```code```"),
    "Read here. Code is in the chat.",
  );
  assert.equal(echo("read here now", "Please read here now!"), true);
  assert.equal(echo("actually wait", "Please read here now!"), false);
});
