import type { AnswerFootProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useMe } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { subscribe, running } from "./call-state.ts";
import { talk, say } from "./playback.ts";
import { spoken } from "./turns.ts";

let active: AbortController | undefined;
const drafts = new Set<AbortSignal>();
const watchers = new Set<() => void>();
function notify() {
  for (const fn of watchers) fn();
}
function listen(fn: () => void) {
  watchers.add(fn);
  const off = subscribe(fn);
  return () => {
    watchers.delete(fn);
    off();
  };
}
const blocked = () =>
  running
    ? "End the call to play a reply"
    : drafts.size
      ? "Finish dictation to play a reply"
      : "";
export function recordingDraft(signal: AbortSignal) {
  active?.abort();
  drafts.add(signal);
  notify();
  signal.addEventListener(
    "abort",
    () => {
      drafts.delete(signal);
      notify();
    },
    { once: true },
  );
}
function Replay({ text }: { text: string }) {
  const lock = useSyncExternalStore(listen, blocked);
  const [phase, setPhase] = useState<"idle" | "loading" | "playing" | "failed">(
    "idle",
  );
  const local = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      local.current?.abort();
    },
    [text],
  );
  async function toggle() {
    if (local.current) {
      local.current.abort();
      return;
    }
    if (blocked()) return;
    active?.abort();
    const controller = new AbortController();
    active = local.current = controller;
    const { signal } = controller;
    let ctx: AudioContext | undefined;
    const stop = () => controller.abort();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") stop();
    };
    const off = subscribe(() => {
      if (running) stop();
    });
    signal.addEventListener(
      "abort",
      () => {
        off();
        if (active === controller) active = undefined;
        if (local.current === controller) {
          local.current = null;
          setPhase("idle");
        }
        if (ctx && ctx.state !== "closed") void ctx.close().catch(() => {});
      },
      { once: true },
    );
    window.addEventListener("pagehide", stop, { signal });
    document.addEventListener("keydown", key, { signal });
    setPhase("loading");
    try {
      ctx = new AudioContext();
      await ctx.resume();
      signal.throwIfAborted();
      const gain = ctx.createGain();
      gain.connect(ctx.destination);
      await talk(
        ctx,
        gain,
        spoken(text) || "See the chat.",
        signal,
        say,
        () => {
          if (!signal.aborted) setPhase("playing");
        },
      );
      stop();
    } catch {
      if (!signal.aborted) {
        stop();
        setPhase("failed");
      }
    }
  }
  const playing = phase === "playing" || phase === "loading";
  const label =
    lock ||
    (playing
      ? "Stop reading"
      : phase === "failed"
        ? "Playback failed. Try again"
        : "Read aloud");
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      data-dictation-replay=""
      disabled={!!lock}
      onPointerDown={(e) => e.preventDefault()}
      onMouseDown={(e) => e.preventDefault()}
      onClick={toggle}
      style={{
        border: 0,
        background: "transparent",
        color: playing ? "#129b80" : "inherit",
        cursor: lock ? "default" : "pointer",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 0,
      }}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="currentColor"
        width="16"
        height="16"
      >
        {playing ? (
          <rect x="5" y="5" width="14" height="14" rx="2" />
        ) : (
          <path d="M6 4.8a1 1 0 0 1 1.5-.86l12 7.2a1 1 0 0 1 0 1.72l-12 7.2A1 1 0 0 1 6 19.2z" />
        )}
      </svg>
      {phase === "loading" ? "…" : phase === "failed" ? "!" : null}
    </button>
  );
}
export function VoiceFoot(props: AnswerFootProps) {
  const me = useMe();
  const { BuiltIn, quoteButton, answer } = props;
  if (me?.kind !== "person" || !me.owner) return <BuiltIn {...props} />;
  return (
    <BuiltIn
      {...props}
      quoteButton={
        <>
          {quoteButton}
          <Replay key={answer.key} text={answer.markdown} />
        </>
      }
    />
  );
}
