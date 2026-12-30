import { NewCall } from "./new-call.tsx";
import { Conversation, Calls } from "./call-ui.tsx";
import { running } from "./call-state.ts";
import { recognize } from "./recognize.ts";
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { VoiceFoot, recordingDraft } from "./replay.tsx";
import {
  useMe,
  pageHold,
  Components,
  componentOf,
} from "@earendil-works/pi-roam/v1/web";
import {
  AnswerFoot,
  composerPart,
  type ComposerButtonProps,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useRef, useState } from "react";
import { seconds } from "./plugin.ts";

export default defineFacet((_host, self) => {
  pageHold(self, Calls);
  self.contribute(Components, [
    componentOf(AnswerFoot, VoiceFoot, { replaces: true }),
  ]);
  composerPart(self, {
    slot: "controls",
    part: "local.roam-voice.record",
    component: Dictate,
  });
});
function Dictate(props: ComposerButtonProps) {
  const me = useMe();
  return me?.kind === "person" && me.owner ? (
    <Recorder key={JSON.stringify(props.where)} {...props} />
  ) : null;
}
type Take = {
  abort: AbortController;
  release: () => void;
  finish?: () => void;
};
const button = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: 5,
  padding: "5px",
  border: "none",
  borderRadius: 12,
  background: "transparent",
  color: "inherit",
  cursor: "pointer",
  minWidth: 30,
  height: 32,
  fontSize: 12,
};
function Recorder({ insert, focus, where }: ComposerButtonProps) {
  const current = useRef<Take | null>(null);
  const control = useRef<HTMLButtonElement>(null);
  const [phase, setPhase] = useState("idle");
  const [error, setError] = useState("");
  const [meter, setMeter] = useState({ time: 0, bars: [0] });
  function cancel() {
    const t = current.current;
    current.current = null;
    t?.abort.abort();
    t?.release();
  }
  useEffect(() => () => cancel(), []);
  async function start() {
    if (running)
      return setError("End voice conversation before dictating a draft.");
    if (current.current) return;
    setError("");
    setPhase("asking");
    const take: Take = { abort: new AbortController(), release: () => {} };
    current.current = take;
    recordingDraft(take.abort.signal);
    const live = () => current.current === take;
    function fail(reason: string) {
      if (live()) {
        cancel();
        setPhase("idle");
        setError(reason);
      }
    }
    try {
      if (!navigator.mediaDevices?.getUserMedia || !window.AudioContext)
        return fail(
          "Microphone unavailable. Try HTTPS or localhost in Safari or Chrome.",
        );
      const audio = new AudioContext();
      let stream: MediaStream | undefined,
        timer: number | undefined,
        node: ScriptProcessorNode | undefined;
      take.release = () => {
        clearTimeout(timer);
        if (node) {
          node.onaudioprocess = null;
          node.disconnect();
        }
        stream?.getTracks().forEach((t) => t.stop());
        if (audio.state !== "closed") void audio.close().catch(() => {});
      };
      await audio.resume();
      if (!live()) return;
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1 },
        video: false,
      });
      if (!live()) {
        take.release();
        return;
      }
      const rate = audio.sampleRate;
      const frames: Float32Array[] = [];
      let count = 0,
        peak = 0;
      node = audio.createScriptProcessor(4096, 1, 1);
      node.onaudioprocess = (e) => {
        const samples = e.inputBuffer.getChannelData(0).slice();
        frames.push(samples);
        count += samples.length;
        let level = 0;
        for (const x of samples) level = Math.max(level, Math.abs(x));
        peak = Math.max(peak, level);
        const time = Math.floor(count / rate);
        setMeter((m) => ({
          time,
          bars: [...m.bars.slice(-6), Math.min(16, Math.round(level * 55))],
        }));
      };
      audio.createMediaStreamSource(stream).connect(node);
      node.connect(audio.destination);
      setMeter({ time: 0, bars: [0] });
      setPhase("recording");
      take.finish = async () => {
        if (!live() || !take.finish) return;
        delete take.finish;
        take.release();
        setPhase("working");
        try {
          if (count < rate / 2 || peak < 0.003)
            return fail("No speech detected. Check your input and try again.");
          const text = await recognize(frames, rate, take.abort.signal);
          if (!live()) return;
          if (!text) return fail("No speech recognized. Try again.");
          focus();
          insert(text);
          take.abort.abort();
          current.current = null;
          setPhase("idle");
        } catch {
          fail("Could not transcribe. Check your connection to Pi Roam.");
        }
      };
      timer = window.setTimeout(() => take.finish?.(), seconds * 1000);
      stream
        .getAudioTracks()[0]
        ?.addEventListener("ended", () => take.finish?.());
    } catch {
      fail(
        "Cannot record. Allow microphone access in your browser and Mac settings.",
      );
    }
  }
  const active = phase !== "idle",
    recording = phase === "recording";
  function toggle() {
    if (!active) void start();
    else current.current?.finish?.();
  }
  function discard() {
    cancel();
    setPhase("idle");
    focus();
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.defaultPrevented || e.repeat) return;
      const mic = control.current;
      if (!mic || !mic.getClientRects().length) return;
      let area = mic.parentElement;
      while (area && !area.querySelector('[contenteditable="true"],textarea'))
        area = area.parentElement;
      if (
        !area ||
        !area.contains(e.target as Node) ||
        area.querySelectorAll("[data-roam-voice-mic]").length !== 1
      )
        return;
      if (e.code === "KeyM" && e.shiftKey && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        toggle();
      } else if (active && e.key === "Escape") {
        e.preventDefault();
        discard();
      }
    }
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  });
  const label = recording
    ? "Stop and transcribe"
    : phase === "working"
      ? "Transcribing…"
      : phase === "asking"
        ? "Waiting for mic…"
        : "Dictate locally (⌘⇧M)";
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        position: "relative",
      }}
    >
      {!active && !where.session && <NewCall workspace={where.workspace} />}
      {!active && where.session && where.conversation !== undefined && (
        <Conversation
          session={where.session}
          conversation={where.conversation}
        />
      )}
      {error && (
        <button
          type="button"
          onClick={() => setError("")}
          style={{
            position: "absolute",
            bottom: 36,
            right: 0,
            width: 210,
            zIndex: 10,
            background: "#302c30",
            color: "white",
            padding: 10,
            borderRadius: 10,
            border: 0,
            fontSize: 13,
          }}
        >
          {error} ×
        </button>
      )}
      {active && (
        <button
          type="button"
          style={button}
          title="Discard recording"
          aria-label="Discard recording"
          onClick={discard}
        >
          ×
        </button>
      )}
      <button
        ref={control}
        data-roam-voice-mic=""
        type="button"
        title={label}
        aria-label={label}
        disabled={active && !recording}
        style={{ ...button, color: recording ? "#e45454" : "inherit" }}
        onClick={toggle}
      >
        {!active ? (
          <svg
            width="19"
            height="19"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <rect x="9" y="2" width="6" height="13" rx="3" />
            <path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M9 22h6" />
          </svg>
        ) : recording ? (
          <>
            <span style={{ display: "flex", gap: 2, alignItems: "center" }}>
              {meter.bars.map((v, i) => (
                <i
                  key={i}
                  style={{
                    height: v + 2,
                    width: 2,
                    background: "currentColor",
                  }}
                />
              ))}
            </span>
            {Math.floor(meter.time / 60)}:
            {String(meter.time % 60).padStart(2, "0")} ■
          </>
        ) : (
          label
        )}
      </button>
    </span>
  );
}
