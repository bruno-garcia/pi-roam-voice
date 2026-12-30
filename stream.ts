import { phrases, spoken } from "./turns.ts";

// The live feed replaces its entire partial on every update, rather than sending deltas.
type Message = {
  role?: string;
  timestamp?: number;
  content?: readonly { type: string; text?: string }[];
};
export type SpeechSnapshot = { message?: Message; final: boolean };

export class Narration {
  private timestamp: number | undefined;
  private sent = "";
  private finished = false;
  private last = "";
  text = "";
  take({ message, final }: SpeechSnapshot): string[] {
    if (
      this.finished ||
      message?.role !== "assistant" ||
      !Array.isArray(message.content)
    )
      return [];
    if (!final && message.content.some((p) => p.type === "toolCall")) return [];
    if (this.timestamp !== message.timestamp) {
      this.sent = "";
      this.last = "";
      this.timestamp = message.timestamp;
    }
    const raw = message.content
      .filter((p) => p.type === "text" && typeof p.text === "string")
      .map((p) => p.text)
      .join("\n\n");
    if (!final && this.last === raw) return [];
    this.last = raw;
    this.finished = final;
    // Never read an open code block, incomplete Markdown link, or truncated URL aloud.
    const safe = final
      ? raw
      : raw
          .replace(/```[\s\S]*?(?:```|$)/g, " Code is in the chat. ")
          .replace(/!?\[[^\]]*(?:\]\([^)]*)?$/, "")
          .replace(/https?:\/\/\S*$/, "");
    const full = spoken(safe) || (final ? "See the chat." : "");
    this.text = full;
    let cut = full.length;
    if (!final) {
      // Require the next word so decimal points and incomplete tokens stay buffered.
      cut = 0;
      for (const m of full.matchAll(/[.!?。！？][”"')\]]*(?=\s+\S)/gu)) {
        const end = m.index + m[0].length;
        if (
          /(?:\b(?:Mr|Mrs|Dr|Prof|Ms|St|vs|etc)|\b[A-Za-z]|\b\d+)\.$/i.test(
            full.slice(Math.max(0, end - 12), end),
          )
        )
          continue;
        cut = end;
      }
    }
    if (cut <= this.sent.length) return [];
    // A provider may revise the live prefix. Avoid replaying it; wait for the
    // committed answer and resume after the same number of complete sentences.
    if (!full.startsWith(this.sent)) {
      if (!final) return [];
      const count = this.sent.match(/[.!?。！？]+(?=\s|$)/gu)?.length ?? 1;
      const boundary = Array.from(full.matchAll(/[.!?。！？]+(?=\s|$)/gu))[
        count - 1
      ];
      return boundary
        ? phrases(full.slice(boundary.index + boundary[0].length))
        : [];
    }
    const delta = full.slice(this.sent.length, cut);
    this.sent = full.slice(0, cut);
    return phrases(delta);
  }
}

// Keep at most one synthesis ahead. Never wait for the NEXT phrase before
// playing the current one, even if the next token takes seconds to arrive.
export async function playQueue<T>(
  parts: AsyncIterable<string>,
  signal: AbortSignal,
  prepare: (s: string) => Promise<T>,
  play: (s: string, buffer: T) => Promise<void>,
) {
  const iter = parts[Symbol.asyncIterator]();
  async function next() {
    try {
      signal.throwIfAborted();
      const part = await iter.next();
      signal.throwIfAborted();
      if (part.done) return { done: true } as const;
      return {
        done: false,
        text: part.value,
        buffer: await prepare(part.value),
      } as const;
    } catch (error) {
      return { error } as const;
    }
  }
  let ready = next();
  try {
    for (;;) {
      const item = await ready;
      signal.throwIfAborted();
      if ("error" in item) throw item.error;
      if (item.done) return;
      ready = next();
      await play(item.text, item.buffer);
      signal.throwIfAborted();
    }
  } finally {
    void iter.return?.().catch(() => {});
  }
}
