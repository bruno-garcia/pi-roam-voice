import {
  contribute,
  defineFacet,
  type Ctx,
  type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import {
  Http,
  callerKey,
  OwnerAccess,
} from "@earendil-works/pi-roam/v1/server";
import { synthesize } from "./kokoro.ts";
import { isSpeech } from "./vad.ts";
import { vadRoute, speechRoute, dictation, route, seconds } from "./plugin.ts";
import { transcribe } from "./whisper.ts";
// Check the signed-in principal on every route; never trust a client-supplied user id.
async function signedInOwner(ctx: Ctx) {
  const who = ctx.principal as PiRoamPrincipal | undefined;
  if (who?.kind !== "person" || !who.signIn) return false;
  const access = await ctx.get(OwnerAccess, { callerKey: callerKey(who) });
  return access.owner.value;
}
let busy = false,
  checking = false;
export default defineFacet((host) => {
  contribute(host, dictation.id("speech"), (self) => {
    self.contribute(Http, {
      routes: {
        [`POST ${vadRoute}`]: {
          async handler(request, ctx) {
            if (!(await signedInOwner(ctx)))
              return { kind: "error", status: 403 };
            const chunks: Uint8Array[] = [];
            for await (const chunk of request.body(64000)) chunks.push(chunk);
            const audio = Buffer.concat(chunks);
            if (audio.length < 12000 || audio.length % 2)
              return { kind: "error", status: 400 };
            if (checking) return { kind: "error", status: 429 };
            checking = true;
            try {
              return {
                kind: "json",
                headers: { "Cache-Control": "no-store" },
                value: { speech: await isSpeech(audio, ctx.abortSignal) },
              };
            } catch {
              return { kind: "error", status: 503 };
            } finally {
              checking = false;
            }
          },
        },
        [`POST ${speechRoute}`]: {
          async handler(request, ctx) {
            if (!(await signedInOwner(ctx)))
              return { kind: "error", status: 403 };
            const text = await request.json(4096);
            if (typeof text !== "string" || !text.trim() || text.length > 300)
              return { kind: "error", status: 400 };
            try {
              const pcm = await synthesize(text);
              return {
                kind: "json",
                headers: { "Cache-Control": "no-store" },
                value: { pcm },
              };
            } catch {
              return { kind: "error", status: 503 };
            }
          },
        },
        [`POST ${route}`]: {
          async handler(request, ctx) {
            if (!(await signedInOwner(ctx)))
              return { kind: "error", status: 403 };
            const chunks: Uint8Array[] = [];
            for await (const chunk of request.body(seconds * 32000))
              chunks.push(chunk);
            const audio = Buffer.concat(chunks);
            if (audio.length < 16000 || audio.length % 2)
              return { kind: "error", status: 400 };
            if (busy) return { kind: "error", status: 429 };
            busy = true;
            try {
              const text = await transcribe(audio, ctx.abortSignal);
              return {
                kind: "json",
                headers: { "Cache-Control": "no-store" },
                value: { text },
              };
            } catch {
              return { kind: "error", status: 503 };
            } finally {
              busy = false;
            }
          },
        },
      },
    });
  });
});
