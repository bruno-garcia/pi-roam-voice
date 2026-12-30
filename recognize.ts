import { PAGE_SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1";
import { vadRoute, route, seconds } from "./plugin.ts";
async function analyze(
  path: string,
  frames: Float32Array[],
  rate: number,
  signal: AbortSignal,
) {
  const count = frames.reduce((n, f) => n + f.length, 0);
  const offline = new OfflineAudioContext(
    1,
    Math.min(seconds * 16000, Math.floor((count * 16000) / rate)),
    16000,
  );
  const source = offline.createBufferSource();
  const buffer = offline.createBuffer(1, count, rate);
  let offset = 0;
  for (const frame of frames) {
    buffer.getChannelData(0).set(frame, offset);
    offset += frame.length;
  }
  source.buffer = buffer;
  source.connect(offline.destination);
  source.start();
  const samples = (await offline.startRendering()).getChannelData(0);
  signal.throwIfAborted();
  const body = new ArrayBuffer(samples.length * 2);
  const data = new DataView(body);
  for (let i = 0; i < samples.length; i++)
    data.setInt16(i * 2, Math.max(-1, Math.min(1, samples[i]!)) * 32767, true);
  const token = sessionStorage.getItem(PAGE_SIGN_IN_STORAGE);
  if (!token) throw new Error("Sign in to Pi Roam to use dictation.");
  // Keep fetch's default mode so the browser supplies the Origin
  // Pi validates on POST. Only send to this page's own origin.
  const target = new URL(path, window.location.href);
  if (target.origin !== window.location.origin)
    throw new Error("Dictation requires a local Pi Roam endpoint.");
  const response = await fetch(target, {
    method: "POST",
    redirect: "error",
    signal: signal,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/octet-stream",
    },
    body,
  });
  if (!response.ok)
    throw new Error(`Local dictation failed (${response.status}). Try again.`);
  return await response.json();
}
export async function recognize(
  frames: Float32Array[],
  rate: number,
  signal: AbortSignal,
) {
  return (await analyze(route, frames, rate, signal)).text as string;
}
export async function checkSpeech(
  frames: Float32Array[],
  rate: number,
  signal: AbortSignal,
) {
  return (await analyze(vadRoute, frames, rate, signal)).speech === true;
}
