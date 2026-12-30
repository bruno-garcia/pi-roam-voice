import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
export type Target = { session: SessionId; conversation: ConversationKey };
export type Call = {
  target: Target;
  path: string;
  id: number;
  controller: AbortController;
  audio: AudioContext;
  ready: Promise<boolean>;
  interrupt: boolean;
};
let seq = 0;
export let running: Call | undefined;
const listeners = new Set<() => void>();
export function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
let state: { call?: Call; phase: string; error?: string } = { phase: "" };
export const snapshot = () => state;
function publish(next: typeof state) {
  state = next;
  for (const fn of listeners) fn();
}
export function status(call: Call, phase: string) {
  if (call === running && phase !== state.phase) publish({ call, phase });
}
export function end(call: Call | undefined, error?: string) {
  if (call !== running) return;
  running = undefined;
  if (call) {
    call.controller.abort();
    if (call.audio.state !== "closed") void call.audio.close().catch(() => {});
  }
  publish({ phase: "", error });
}
export function begin(
  target: Target,
  prepared?: Pick<Call, "audio" | "ready">,
) {
  end(running);
  try {
    const audio = prepared?.audio ?? new AudioContext();
    const ready =
      prepared?.ready ??
      audio.resume().then(
        () => true,
        () => false,
      );
    const call: Call = {
      target: { ...target },
      path: location.pathname + location.search,
      id: ++seq,
      controller: new AbortController(),
      audio,
      ready,
      interrupt: true,
    };
    running = call;
    publish({ call, phase: "Connecting…" });
  } catch {
    end(undefined, "Audio unavailable. Check your sound settings.");
  }
}
