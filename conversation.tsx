import { uuidv7 } from "@earendil-works/pi-roam/v1";
import { inputAuthor, saidParts } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import {
  useMe,
  useHeld,
  useAction,
  type ConversationView,
} from "@earendil-works/pi-roam/v1/web";
import { useRef, useEffect, useLayoutEffect } from "react";
import { checkSpeech, recognize } from "./recognize.ts";
import { talk, say } from "./playback.ts";
import { Narration, type SpeechSnapshot } from "./stream.ts";
import { Gate, Interrupt, echo } from "./turns.ts";
import { end, status, type Call } from "./call-state.ts";
const read = ["view"] as const;
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
function busy(v: ConversationView) {
  return (
    v.docs["pi.live"]?.run !== undefined ||
    Boolean((v.docs["pi.inbox"]?.items as unknown[])?.length)
  );
}

export function Engine({ call }: { call: Call }) {
  const me = useMe();
  const person = me?.kind === "person" && me.owner ? me.person : undefined;
  const hold = useHeld(AgentConversation, call.target, read);
  const held = hold.kind === "ready" ? hold.held : undefined;
  const action = useAction(held);
  const view = held?.data.view as ConversationView | null | undefined;
  const latest = useRef(view);
  useLayoutEffect(() => {
    latest.current = view;
  }, [view]);
  const started = useRef(false);
  const stop = () => end(call);
  const setPhase = (phase: string) => status(call, phase);
  useEffect(() => {
    if (call.controller.signal.aborted) return;
    if (
      hold.kind === "unavailable" ||
      hold.kind === "failed" ||
      (held && !held.can.send)
    ) {
      end(call, "Voice access unavailable.");
      return;
    }
    if (started.current) return;
    if (!person || !view || !held?.can.send) return;
    if (busy(view)) {
      end(call, "Pi is busy in this session. Try again after the reply.");
      return;
    }
    started.current = true;
    void start();
  });
  useEffect(() => {
    const t = setTimeout(() => {
      if (!started.current) end(call, "Could not connect to this session.");
    }, 15000);
    return () => clearTimeout(t);
  }, [call]);
  async function start() {
    const sender = held!.can.send!;
    const h = call.controller;
    const { signal } = h;
    let stream: MediaStream | undefined,
      audio: AudioContext | undefined,
      node: ScriptProcessorNode | undefined;
    function release() {
      if (node) {
        node.onaudioprocess = null;
        node.disconnect();
      }
      stream?.getTracks().forEach((t) => t.stop());
      if (audio && audio.state !== "closed") void audio.close().catch(() => {});
    }
    signal.addEventListener("abort", release, { once: true });
    try {
      setPhase("Starting…");
      audio = call.audio;
      if (!(await call.ready)) throw new Error("Unable to start audio.");
      signal.throwIfAborted();
      const volume = audio.createGain();
      volume.connect(audio.destination);

      signal.throwIfAborted();
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
        },
        video: false,
      });
      if (signal.aborted) {
        release();
        return;
      }
      const track = stream.getAudioTracks()[0]!;
      track.enabled = false;
      await talk(audio, volume, "Listening.", signal, say, () => {});
      signal.throwIfAborted();
      const rate = audio.sampleRate;
      node = audio.createScriptProcessor(2048, 1, 1);
      audio.createMediaStreamSource(stream).connect(node);
      node.connect(audio.destination);
      let lead: Float32Array[] = [];
      let previous = "";
      while (!signal.aborted) {
        if (!latest.current || (!lead.length && busy(latest.current)))
          throw new Error("Wait until Pi finishes, then restart voice.");
        const interrupted = lead.length > 0;
        const gate = new Gate();
        for (const frame of lead) gate.push(frame, rate);
        lead = [];
        track.enabled = true;
        setPhase("Listening");
        try {
          await new Promise<void>((resolve, reject) => {
            const end = () => reject(new Error("Microphone stopped."));
            signal.addEventListener("abort", end, { once: true });
            track.onended = end;
            node!.onaudioprocess = (e) => {
              const state = gate.push(
                e.inputBuffer.getChannelData(0).slice(),
                rate,
              );
              if (state === "done" || state === "timeout") {
                node!.onaudioprocess = null;
                signal.removeEventListener("abort", end);
                track.onended = null;
                if (state === "timeout")
                  reject(new Error("Two-minute limit reached. Nothing sent."));
                else resolve();
              } else
                setPhase(state === "hearing" ? "Hearing you" : "Listening");
            };
          });
        } finally {
          track.enabled = false;
          node.onaudioprocess = null;
        }
        signal.throwIfAborted();
        setPhase("Transcribing…");
        const text = (await recognize(gate.frames, rate, signal)).trim();
        signal.throwIfAborted();
        if (previous && echo(text, previous)) {
          previous = "";
          continue;
        }
        previous = "";
        if (!/[\p{L}\p{N}]/u.test(text) || /^\[.*\]$|^\(.*\)$/u.test(text))
          continue;
        if (
          /^(?:end|stop) (?:voice (?:mode|chat)|conversation)[.!?]*$/i.test(
            text,
          )
        ) {
          stop();
          return;
        }
        // Interrupting speech does not cancel agent work. Let the user speak
        // immediately, but don't confuse the previous run with the next reply.
        if (interrupted && latest.current && busy(latest.current)) {
          setPhase("Waiting for Pi…");
          const until = Date.now() + 30000;
          while (latest.current && busy(latest.current) && Date.now() < until) {
            await wait(100);
            signal.throwIfAborted();
          }
        }
        const before = latest.current;
        if (!before || busy(before) || document.hidden)
          throw new Error("Conversation unavailable or busy. Nothing sent.");
        let cursor = Number(before.entries.at(-1)?.id ?? 0),
          matched = false;
        setPhase("Waiting for Pi…");
        const result = await action.run((ctx) =>
          sender.submit(
            {
              parts: [text],
              whenBusy: "followUp",
              to: "agent",
              requestId: uuidv7(),
            },
            ctx,
          ),
        );
        signal.throwIfAborted();
        if (result.kind !== "done")
          throw new Error(
            result.kind === "failed" ? result.error : "Send busy.",
          );
        const playing = new AbortController();
        const narration = new Narration();
        const deadline = Date.now() + 300000;
        async function* incoming() {
          while (!playing.signal.aborted) {
            const v = latest.current;
            if (!v || Date.now() > deadline)
              throw new Error("No completed reply yet. Check the chat.");
            for (const entry of v.entries) {
              if (entry.id <= cursor) continue;
              cursor = entry.id;
              const author = inputAuthor(entry);
              const message = entry.model?.[0];
              if (author) {
                if (author.kind === "person") {
                  const content =
                    message?.role === "user" ? message.content : undefined;
                  const said = Array.isArray(content)
                    ? saidParts(content, entry)
                        .map((p) => (p.type === "text" ? p.text : ""))
                        .join("")
                    : content;
                  if (
                    matched ||
                    author.person !== person ||
                    said?.trim() !== text
                  )
                    throw new Error("Another message arrived. Voice paused.");
                  matched = true;
                }
                continue;
              }
              if (
                !matched ||
                entry.kind !== "pi.assistant" ||
                message?.role !== "assistant"
              )
                continue;
              if (
                message.stopReason === "error" ||
                message.stopReason === "aborted"
              )
                throw new Error("Pi stopped. Check the chat.");
              if (message.stopReason === "stop") {
                yield* narration.take({ message, final: true });
                return;
              }
            }
            if (matched) {
              const live = v.docs["pi.live"] as
                | { generation?: { message?: SpeechSnapshot["message"] } }
                | undefined;
              yield* narration.take({
                message: live?.generation?.message,
                final: false,
              });
            }
            await wait(75);
          }
        }
        const detector = new Interrupt();
        let pendingCheck: Promise<void> | undefined;
        const cancelSpeech = () => playing.abort();
        signal.addEventListener("abort", cancelSpeech, { once: true });
        let listeningForInterrupt = false;
        const onVoice = (name: string) => {
          setPhase(name);
          if (listeningForInterrupt || !call.interrupt || !node) return;
          listeningForInterrupt = true;
          track.enabled = true;
          let ducked = false;
          const adjust = () => {
            if (ducked === detector.ducked) return;
            ducked = detector.ducked;
            volume.gain.setTargetAtTime(
              ducked ? 0.58 : 1,
              volume.context.currentTime,
              ducked ? 0.05 : 0.09,
            );
          };
          node.onaudioprocess = (e) => {
            if (playing.signal.aborted) return;
            if (!call.interrupt) {
              track.enabled = false;
              detector.reset();
              adjust();
              return;
            }
            track.enabled = true;
            const probe = detector.push(
              e.inputBuffer.getChannelData(0).slice(),
              rate,
            );
            adjust();
            if (!probe) return;
            pendingCheck = checkSpeech(probe, rate, playing.signal)
              .catch(() => false)
              .then((confirmed) => {
                if (playing.signal.aborted || !detector.checking) return;
                if (!confirmed || !call.interrupt) {
                  detector.rejected();
                  adjust();
                  return;
                }
                lead = detector.frames;
                previous = narration.text;
                playing.abort();
              });
          };
        };
        try {
          await talk(audio, volume, incoming(), playing.signal, say, onVoice);
          // A word can overlap the last syllable. Keep capturing during the tail.
          if (!playing.signal.aborted) await wait(230);
          if (!playing.signal.aborted && pendingCheck) await pendingCheck;
          if (
            !playing.signal.aborted &&
            detector.ducked &&
            !detector.checking &&
            call.interrupt
          ) {
            lead = detector.frames;
            previous = narration.text;
          }
        } catch (e) {
          if (!playing.signal.aborted) throw e;
        } finally {
          playing.abort(); // invalidate any speech check still in flight
          signal.removeEventListener("abort", cancelSpeech);
          node.onaudioprocess = null;
          volume.gain.cancelScheduledValues(0);
          volume.gain.setValueAtTime(1, volume.context.currentTime);
        }
      }
    } catch (e) {
      if (!signal.aborted) {
        end(call, e instanceof Error ? e.message : "Voice stopped.");
      }
    } finally {
      release();
    }
  }
  return null;
}
