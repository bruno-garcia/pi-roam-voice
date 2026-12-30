#!/usr/bin/env node
// Explicit setup only. No installation hooks or privileged commands.
import { createHash } from "node:crypto";
import {
  createReadStream,
  existsSync,
  mkdirSync,
  renameSync,
  rmSync,
  mkdtempSync,
} from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { execFileSync } from "node:child_process";
import { createInterface } from "node:readline/promises";

const dir = join(homedir(), "Library/Application Support/PiRoamVoice");
const python = join(dir, "env/bin/python");
const whisper = "/opt/homebrew/bin/whisper-cli";
const kokoro =
  "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/";
const files = [
  [
    "ggml-base.bin",
    "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin",
    "60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe",
  ],
  [
    "kokoro-v1.0.int8.onnx",
    kokoro + "kokoro-v1.0.int8.onnx",
    "6e742170d309016e5891a994e1ce1559c702a2ccd0075e67ef7157974f6406cb",
  ],
  [
    "voices-v1.0.bin",
    kokoro + "voices-v1.0.bin",
    "bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d",
  ],
  [
    "silero-v6.2.onnx",
    "https://raw.githubusercontent.com/snakers4/silero-vad/v6.2/src/silero_vad/data/silero_vad.onnx",
    "1a153a22f4509e292a94e67d6f9b85e8deb25b4988682b7e174c65279d8788e3",
  ],
];
function run(cmd, args) {
  execFileSync(cmd, args, { stdio: "inherit" });
}
async function verify(path, expected) {
  const hash = createHash("sha256");
  for await (const data of createReadStream(path)) hash.update(data);
  if (hash.digest("hex") !== expected)
    throw new Error(
      `Checksum mismatch: ${path}. Check the file manually; no existing file was overwritten.`,
    );
}
async function main() {
  const option = process.argv[2];
  if (option && !["--yes", "--check"].includes(option))
    throw new Error("Usage: pi-roam-voice-setup [--check | --yes]");
  if (process.platform !== "darwin" || process.arch !== "arm64")
    throw new Error("Requires Apple Silicon macOS with native ARM64 Node.js.");
  if (!existsSync(whisper))
    throw new Error("Install whisper.cpp first: brew install whisper-cpp");
  const check = option === "--check";
  if (!check) {
    run("uv", ["--version"]);
    console.log(
      `Set up a dedicated Python 3.12 environment and download missing Whisper, Kokoro and Silero files (about 270 MB plus Python packages) in ${dir}.`,
    );
    if (option !== "--yes") {
      if (!process.stdin.isTTY)
        throw new Error("Run interactively or use --yes to approve setup.");
      const ui = createInterface({
        input: process.stdin,
        output: process.stdout,
      });
      try {
        if (!/^y(es)?$/i.test((await ui.question("Continue? [y/N] ")).trim()))
          return;
      } finally {
        ui.close();
      }
    }
    mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  for (const [name, url, hash] of files) {
    const path = join(dir, name);
    if (!existsSync(path)) {
      if (check) throw new Error(`Missing ${name}. Run setup.`);
      const tmp = mkdtempSync(join(dir, ".download-"));
      try {
        const staged = join(tmp, name);
        console.log("Downloading", name);
        run("/usr/bin/curl", [
          "-q",
          "--proto",
          "=https",
          "--proto-redir",
          "=https",
          "-fsSL",
          "--retry",
          "2",
          "-o",
          staged,
          url,
        ]);
        await verify(staged, hash);
        renameSync(staged, path);
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
    } else await verify(path, hash);
    console.log("Verified", name);
  }
  if (!check) {
    if (!existsSync(python))
      run("uv", ["venv", "--python", "3.12", join(dir, "env")]);
    run("uv", [
      "pip",
      "install",
      "--python",
      python,
      "kokoro-onnx==0.7.0",
      "soundfile==0.14.0",
    ]);
  }
  if (!existsSync(python))
    throw new Error("Missing Python runtime. Run setup.");
  run(python, [
    "-I",
    "-B",
    "-c",
    "import numpy, kokoro_onnx, onnxruntime, soundfile",
  ]);
  console.log("Pi Roam Voice dependencies ready.");
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
