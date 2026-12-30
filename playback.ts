import { PAGE_SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1";
import { speechRoute } from "./plugin.ts";
import { playQueue } from "./stream.ts";
import { phrases } from "./turns.ts";

async function render(ctx: AudioContext, text: string, signal: AbortSignal) {
  const token = sessionStorage.getItem(PAGE_SIGN_IN_STORAGE);
  const url = new URL(speechRoute, window.location.href);
  if (!token || url.origin !== window.location.origin)
    throw new Error("Voice unavailable");
  const res = await fetch(url, {
    method: "POST",
    redirect: "error",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(text),
    signal,
  });
  if (!res.ok) throw new Error("Local voice unavailable");
  const data = atob((await res.json()).pcm);
  const out = ctx.createBuffer(1, data.length / 2, 24000);
  const samples = out.getChannelData(0);
  for (let i = 0; i < samples.length; i++) {
    const n = data.charCodeAt(i * 2) + 256 * data.charCodeAt(i * 2 + 1);
    samples[i] = (n >= 32768 ? n - 65536 : n) / 32768;
  }
  return out;
}
function play(
  ctx: AudioContext,
  output: GainNode,
  buffer: AudioBuffer,
  signal: AbortSignal,
) {
  return new Promise<void>((resolve, reject) => {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(output);
    const abort = () => {
      source.stop();
      reject(signal.reason);
    };
    signal.addEventListener("abort", abort, { once: true });
    source.onended = () => {
      source.disconnect();
      signal.removeEventListener("abort", abort);
      resolve();
    };
    source.start();
  });
}
export async function talk(
  ctx: AudioContext,
  output: GainNode,
  text: string | AsyncIterable<string>,
  signal: AbortSignal,
  mac: (s: string, a: AbortSignal) => Promise<void>,
  onVoice: (name: string) => void,
) {
  async function* fixed(value: string) {
    yield* phrases(value);
  }
  let fallback = false;
  let nextStart = 0;
  await playQueue(
    typeof text === "string" ? fixed(text) : text,
    signal,
    async (part) => {
      if (fallback) return null;
      try {
        return await render(ctx, part, signal);
      } catch {
        signal.throwIfAborted();
        fallback = true;
        return null;
      }
    },
    async (part, buffer) => {
      const gap = nextStart - performance.now();
      if (gap > 0) await new Promise((r) => setTimeout(r, gap));
      signal.throwIfAborted();
      if (buffer) {
        onVoice("Kokoro");
        await play(ctx, output, buffer, signal);
      } else {
        onVoice("Mac voice");
        await mac(part, signal);
      }
      nextStart = performance.now() + (/[.!?]$/.test(part) ? 130 : 45);
    },
  );
}

function voice() {
  const all =
    window.speechSynthesis
      ?.getVoices()
      .filter((v) => v.localService && /^en[-_]/i.test(v.lang)) ?? [];
  return (
    all.find((v) => /premium/i.test(v.name)) ??
    all.find((v) => /enhanced/i.test(v.name)) ??
    all.find((v) => v.name === "Samantha") ??
    all.find((v) => v.default) ??
    all[0]
  );
}
export function say(text: string, signal: AbortSignal) {
  const local = voice();
  if (!local)
    throw new Error(
      "No local English voice. Enable a system voice in macOS or try Safari.",
    );
  return new Promise<void>((resolve, reject) => {
    const u = new SpeechSynthesisUtterance(text);
    u.voice = local;
    u.lang = local.lang;
    u.rate = 1.04;
    const abort = () => {
      speechSynthesis.cancel();
      done(false);
    };
    const timer = setTimeout(
      () => {
        done(false);
        speechSynthesis.cancel();
      },
      Math.max(12000, text.length * 170),
    );
    function done(ok: boolean) {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
      u.onend = u.onerror = null;
      if (ok) resolve();
      else
        reject(
          new Error("Voice playback stopped. Try another local system voice."),
        );
    }
    signal.addEventListener("abort", abort, { once: true });
    u.onend = () => done(true);
    u.onerror = () => done(false);
    speechSynthesis.speak(u);
  });
}
