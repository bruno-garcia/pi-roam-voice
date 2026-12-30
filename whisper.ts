import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
const model = join(
  homedir(),
  "Library/Application Support/PiRoamVoice/ggml-base.bin",
);
// Only accept raw mono s16le. Construct the WAV header here, never parse an uploaded container.
export function transcribe(pcm: Buffer, signal?: AbortSignal): Promise<string> {
  const header = Buffer.from(
    "524946460000000057415645666d74201000000001000100803e0000007d0000020010006461746100000000",
    "hex",
  );
  header.writeUInt32LE(pcm.length + 36, 4);
  header.writeUInt32LE(pcm.length, 40);
  return new Promise((resolve, reject) => {
    const child = execFile(
      "/opt/homebrew/bin/whisper-cli",
      ["-m", model, "-l", "auto", "-nt", "-np", "-of", "transcript", "-f", "-"],
      { timeout: 90000, signal, encoding: "utf8" },
      (err, out) => {
        if (err) reject(err);
        else resolve(out.trim().replace(/\s+/g, " "));
      },
    );
    child.stdin!.on("error", reject);
    child.stdin!.end(Buffer.concat([header, pcm]));
  });
}
