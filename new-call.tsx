import { sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
  ROOT_MAIN,
  SessionWorkspace,
} from "@earendil-works/pi-roam/v1/sessions";
import {
  useAction,
  useLinks,
  useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import {
  firstOffered,
  useSessionModels,
} from "@earendil-works/pi-roam/v1/web/providers";
import { useNearestDefaults } from "@earendil-works/pi-roam/v1/web/sessions";
import { useEffect, useRef } from "react";
import { begin, end, running } from "./call-state.ts";
import { WaveButton } from "./call-ui.tsx";
const NONE = [] as const;
// A new-chat button receives the selected workspace, not the host's unsent draft or picker overrides.
export function NewCall({ workspace }: { workspace: WorkspaceId }) {
  const host = useWorkspace(workspace, NONE);
  const held = host.kind === "ready" ? host.held : undefined;
  const action = useAction(held);
  const links = useLinks();
  const defaults = useNearestDefaults(workspace);
  const models = useSessionModels(workspace, "new");
  const model =
    defaults.kind === "ready" && models.kind === "ready"
      ? (defaults.defaults?.model ?? firstOffered(models.rows))
      : null;
  const pending = useRef<AudioContext | null>(null);
  useEffect(() => {
    function cancel() {
      const audio = pending.current;
      pending.current = null;
      if (audio) void audio.close().catch(() => {});
    }
    function hide() {
      if (document.hidden) cancel();
    }
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") cancel();
    }
    document.addEventListener("visibilitychange", hide);
    document.addEventListener("keydown", escape);
    return () => {
      cancel();
      document.removeEventListener("visibilitychange", hide);
      document.removeEventListener("keydown", escape);
    };
  }, [workspace]);
  async function start() {
    const make = held?.can.make;
    if (!make || !model || pending.current || action.pending) return;
    end(running);
    const startPath = location.href;
    let audio: AudioContext | undefined;
    try {
      audio = new AudioContext();
      pending.current = audio;
      const ready = audio.resume().then(
        () => true,
        () => false,
      );
      const result = await action.run((ctx) =>
        make.makeWorkspace(
          {
            kind: SessionWorkspace.name,
            name: "Voice chat",
            input: { model, shared: false, nameFromFirstMessage: true },
          },
          ctx,
        ),
      );
      if (
        pending.current !== audio ||
        running ||
        document.hidden ||
        location.href !== startPath
      )
        return;
      if (result.kind !== "done")
        throw new Error(
          result.kind === "failed"
            ? result.error
            : "Could not create a session.",
        );
      const session = sessionOf(result.value.workspace);
      pending.current = null;
      links.open({ kind: "workspace", workspace: session });
      begin({ session, conversation: ROOT_MAIN }, { audio, ready });
      audio = undefined;
    } catch (e) {
      if (!running)
        end(
          undefined,
          e instanceof Error ? e.message : "Could not start voice.",
        );
    } finally {
      if (audio && audio.state !== "closed") void audio.close().catch(() => {});
      if (pending.current === audio) pending.current = null;
    }
  }
  const title = action.pending
    ? "Creating private voice chat…"
    : !model
      ? "Waiting for a workspace model"
      : !held?.can.make
        ? "Cannot create a session here"
        : `Start private voice chat with ${model.model} and the workspace default folder · auto-send and listen`;
  return (
    <WaveButton
      title={title}
      start={start}
      disabled={!model || !held?.can.make || action.pending}
    />
  );
}
