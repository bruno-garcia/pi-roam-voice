import { useEffect, useState, useSyncExternalStore } from "react";
import { navigate, useWorkspace, useMe } from "@earendil-works/pi-roam/v1/web";
import {
  begin,
  end,
  running,
  snapshot,
  subscribe,
  type Target,
  type Call,
} from "./call-state.ts";
import { Engine } from "./conversation.tsx";
const base = {
  background: "transparent",
  border: 0,
  color: "inherit",
  cursor: "pointer",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  padding: 6,
  gap: 6,
  fontSize: 12,
  borderRadius: 20,
};
const pill = {
  ...base,
  background: "#106958",
  color: "#fff",
  paddingInline: 10,
};
const floating = {
  position: "fixed" as const,
  bottom: "calc(118px + env(safe-area-inset-bottom))",
  right: 20,
  zIndex: 1050,
  display: "flex",
  alignItems: "center",
  gap: 4,
  background: "#143834",
  color: "white",
  padding: 7,
  borderRadius: 26,
  boxShadow: "0 4px 20px #0003",
  maxWidth: "min(90vw,365px)",
  fontSize: 13,
};
function useCall() {
  return useSyncExternalStore(subscribe, snapshot);
}
function Options({ call }: { call: Call }) {
  const [on, change] = useState(call.interrupt);
  return (
    <button
      type="button"
      style={base}
      aria-label="Interrupt by speaking"
      aria-pressed={on}
      title={
        on
          ? "Interrupt by speaking is on. Click to mute during replies."
          : "Muted during replies. Click to allow interruptions."
      }
      onClick={() => {
        call.interrupt = !on;
        change(!on);
      }}
    >
      <svg
        width={16}
        height={16}
        viewBox="0 0 24 24"
        stroke="currentColor"
        fill="none"
        strokeWidth="2"
        strokeLinecap="round"
      >
        <path d="M3 9h4l5-5v16l-5-5H3z" />
        <path d={on ? "M16 8q4 4 0 8M19 5q7 7 0 14" : "M16 9l6 6m0-6-6 6"} />
      </svg>
    </button>
  );
}
export function Conversation(target: Target) {
  const { call, phase } = useCall();
  if (
    call &&
    call.target.session === target.session &&
    call.target.conversation === target.conversation
  )
    return (
      <span
        key={call.id}
        data-voice-active={call.id}
        style={{
          display: "inline-flex",
          borderRadius: 20,
          color: "white",
          background: "#106958",
          alignItems: "center",
        }}
      >
        <Options call={call} />
        <button
          type="button"
          style={pill}
          onClick={() => end(call)}
          title="End call (Escape)"
        >
          {phase} · End
        </button>
      </span>
    );
  const title = call
    ? "Switch voice call to this session"
    : "Start voice call · auto-send and listen";
  return <WaveButton title={title} start={() => begin(target)} />;
}
export function WaveButton({
  title,
  start,
  disabled,
}: {
  title: string;
  start: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      style={base}
      disabled={disabled}
      title={title}
      aria-label={title}
      onClick={start}
    >
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        fill="none"
      >
        <path d="M3 10v4M7.5 6v12M12 3v18M16.5 7v10M21 10v4" />
      </svg>
    </button>
  );
}
const INFO = ["info"] as const;
function Bubble({ call, phase }: { call: Call; phase: string }) {
  const hold = useWorkspace(call.target.session, INFO);
  const name = hold.kind === "ready" ? hold.held.data.info.name : "Session";
  const [away, setAway] = useState(false);
  useEffect(() => {
    function check() {
      const shown = Array.from(
        document.querySelectorAll(`[data-voice-active="${call.id}"]`),
      ).some((el) => {
        const r = el.getBoundingClientRect();
        return (
          r.width > 0 &&
          r.height > 0 &&
          r.bottom > 0 &&
          r.top < innerHeight &&
          r.right > 0 &&
          r.left < innerWidth
        );
      });
      setAway(!shown);
    }
    check();
    const timer = setInterval(check, 250);
    return () => clearInterval(timer);
  }, [call]);
  if (!away) return null;
  return (
    <div role="region" aria-label="Active voice call" style={floating}>
      <button
        type="button"
        style={{
          ...base,
          gap: 10,
          paddingInline: 12,
          textAlign: "left",
          minWidth: 0,
        }}
        title={"Return to " + name}
        onClick={() => navigate(call.path)}
      >
        <span
          style={{
            background: "#67f1bf",
            width: 9,
            height: 9,
            borderRadius: "50%",
            flexShrink: 0,
          }}
        />
        <span style={{ minWidth: 0 }}>
          <strong
            style={{
              display: "block",
              overflow: "hidden",
              whiteSpace: "nowrap",
              textOverflow: "ellipsis",
              fontSize: 13,
            }}
          >
            Return to {name || "session"}
          </strong>
          <span style={{ color: "#a1e8d6" }}>On call · {phase}</span>
        </span>
      </button>
      <button
        type="button"
        style={{ ...base, background: "#b43c46", padding: "9px 12px" }}
        title="End call"
        onClick={() => end(call)}
      >
        End
      </button>
    </div>
  );
}
export function Calls() {
  const { call, phase, error } = useCall();
  const me = useMe();
  useEffect(() => () => end(running), []);
  useEffect(() => {
    if (!call) return;
    if (me?.kind !== "person" || !me.owner) {
      end(call);
      return;
    }
    const hide = () => {
      if (document.hidden) end(call);
    };
    const leave = () => end(call);
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") end(call);
    };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", leave);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", leave);
      document.removeEventListener("keydown", key);
    };
  }, [call, me]);
  if (error)
    return (
      <div role="alert" style={{ ...floating, paddingLeft: 16 }}>
        {error}
        <button type="button" style={base} onClick={() => end(undefined)}>
          Dismiss
        </button>
      </div>
    );
  if (!call) return null;
  return (
    <>
      <Engine key={call.id} call={call} />
      <Bubble key={"bubble" + call.id} call={call} phase={phase} />
    </>
  );
}
