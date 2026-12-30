// Time-based speech gate, with a short lead-in so consonants aren't clipped.
export class Gate {
  frames: Float32Array[] = [];
  total = 0;
  voiced = 0;
  quiet = 0;
  noise = 0.002;
  started = false;
  push(frame: Float32Array, rate: number) {
    const dt = frame.length / rate;
    this.total += dt;
    let sum = 0;
    for (const x of frame) sum += x * x;
    const rms = Math.sqrt(sum / frame.length);
    const loud = rms > Math.max(0.008, this.noise * 3);
    this.frames.push(frame);
    if (!this.started) {
      if (!loud) this.noise = this.noise * 0.94 + rms * 0.06;
      if (this.frames.length > Math.ceil(0.55 / dt)) this.frames.shift();
      this.voiced = loud ? this.voiced + dt : Math.max(0, this.voiced - dt);
      if (this.voiced >= 0.14) this.started = true;
    } else if (loud) {
      this.voiced += dt;
      this.quiet = 0;
    } else this.quiet += dt;
    if (this.total >= 120) return "timeout";
    if (this.started && this.quiet >= 1.1) {
      if (this.voiced >= 0.24) return "done";
      this.frames = [];
      this.started = false;
      this.voiced = this.quiet = 0;
    }
    return this.started ? "hearing" : "listening";
  }
}
export function spoken(text: string) {
  return text
    .replace(/```[\s\S]*?(?:```|$)/g, " Code is in the chat. ")
    .replace(/!?\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "link")
    .replace(/^\s*(?:#+|>|[-*])\s+/gm, "")
    .replace(/[`*~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
// Prefer whole sentences; keep the first phrase short for a fast first sound.
export function phrases(text: string) {
  const pieces: string[] = [];
  for (let s of text.trim().split(/(?<=[.!?])\s+/)) {
    if (!s) continue;
    while (s.length > (pieces.length ? 155 : 95)) {
      const end = pieces.length ? 155 : 95;
      const slice = s.slice(0, end);
      let pos = Math.max(slice.lastIndexOf(", "), slice.lastIndexOf("; "));
      if (pos < end * 0.5) pos = slice.lastIndexOf(" ");
      const n = pos <= 0 ? end : pos + 1;
      pieces.push(s.slice(0, n).trim());
      s = s.slice(n).trimStart();
    }
    if (s) pieces.push(s);
  }
  return pieces;
}
// Volume is only a hint. Never interrupt until a local speech check succeeds.
export class Interrupt {
  frames: Float32Array[] = [];
  private energy = 0;
  private age = 0;
  private silence = 0;
  private cooldown = 0;
  private attempts = 0;
  checking = false;
  ducked = false;
  push(frame: Float32Array, rate: number) {
    const dt = frame.length / rate;
    this.frames.push(frame);
    if (this.frames.length > Math.ceil(3 / dt)) this.frames.shift();
    let sum = 0;
    for (const x of frame) sum += x * x;
    const loud = Math.sqrt(sum / frame.length) > (this.ducked ? 0.012 : 0.022);
    if (this.cooldown > 0) {
      this.cooldown -= dt;
      return;
    }
    if (!this.ducked) {
      while (this.frames.length > Math.ceil(0.48 / dt)) this.frames.shift();
      this.energy = Math.max(0, this.energy + (loud ? dt : -dt * 1.4));
      if (this.energy < 0.16) return;
      this.ducked = true;
      this.age = this.energy;
    } else this.age += dt;
    this.silence = loud ? 0 : this.silence + dt;
    if (this.checking) return;
    if (this.silence >= 0.19) {
      this.reset();
      return;
    }
    if (this.age >= (this.attempts === 0 ? 0.56 : 1.04)) {
      this.checking = true;
      this.attempts++;
      return this.frames.slice(-Math.floor(1.8 / dt));
    }
  }
  rejected() {
    this.checking = false;
    if (this.attempts >= 2 || this.silence > 0.12) this.reset();
  }
  reset() {
    this.ducked = false;
    this.checking = false;
    this.attempts = 0;
    this.silence = this.energy = this.age = 0;
    this.frames = [];
    this.cooldown = 0.18;
  }
}
export function echo(text: string, reply: string) {
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
  const words = norm(text).split(" ");
  const prior = " " + norm(reply) + " ";
  return words.length >= 3 && prior.includes(" " + words.join(" ") + " ");
}
