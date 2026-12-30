import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
const home = join(homedir(), "Library/Application Support/PiRoamVoice");
// One private pipe, no TCP listener or text in command arguments. Keep the model warm between sentences.
const worker = String.raw`
import base64,json,sys
import numpy as np
import onnxruntime as rt
from kokoro_onnx import Kokoro
opts=rt.SessionOptions()
opts.intra_op_num_threads=4
model=Kokoro.from_session(rt.InferenceSession('kokoro-v1.0.int8.onnx',opts,providers=['CPUExecutionProvider']),'voices-v1.0.bin')
for line in sys.stdin:
    try:
        audio,rate=model.create(json.loads(line), voice='af_heart', speed=1.04,lang='en-us')
        assert rate==24000
        pcm=(np.clip(audio,-1,1)*32767).astype('<i2')
        print(base64.b64encode(pcm.tobytes()).decode('ascii'),flush=True)
    except Exception:
        print('',flush=True)
`;
let child: ChildProcessWithoutNullStreams | undefined;
let pending: ((value: string) => void) | undefined;
let idle: ReturnType<typeof setTimeout> | undefined;
function close(p: ChildProcessWithoutNullStreams) {
  if (child !== p) return;
  child = undefined;
  clearTimeout(idle);
  p.kill();
  pending?.("");
}
function open() {
  const p = spawn(join(home, "env/bin/python"), ["-I", "-u", "-c", worker], {
    cwd: home,
  });
  child = p;
  p.stderr.resume();
  p.on("error", () => close(p));
  p.stdin.on("error", () => close(p));
  p.on("exit", () => close(p));
  createInterface({ input: p.stdout }).on("line", (line) => {
    if (child === p) pending?.(line);
  });
  return p;
}
export async function synthesize(text: string) {
  if (pending) throw new Error("Voice busy");
  clearTimeout(idle);
  const p = child ?? open();
  return new Promise<string>((resolve, reject) => {
    const timeout = setTimeout(() => close(p), 25000);
    pending = (data) => {
      pending = undefined;
      clearTimeout(timeout);
      if (child === p) {
        idle = setTimeout(() => close(p), 180000);
        idle.unref();
      }
      if (data) resolve(data);
      else reject(new Error("Cannot render speech"));
    };
    p.stdin.write(JSON.stringify(text) + "\n");
  });
}
