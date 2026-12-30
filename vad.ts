import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
const home = join(homedir(), "Library/Application Support/PiRoamVoice");
// In-memory probe only: no transcription. Silero 6.2 consumes 32ms windows with 64 samples of context.
const code = `
import sys,numpy as np,onnxruntime as rt
opts=rt.SessionOptions()
opts.inter_op_num_threads=opts.intra_op_num_threads=1
s=rt.InferenceSession('silero-v6.2.onnx',opts,providers=['CPUExecutionProvider'])
x=np.frombuffer(sys.stdin.buffer.read(),dtype='<i2').astype(np.float32)/32768
x=np.pad(x,(64,(-len(x))%512))
state=np.zeros((2,1,128),dtype=np.float32)
probs=[]
for i in range(0,len(x)-64,512):
    p,state=s.run(None,{'input':x[None,i:i+576],'state':state,'sr':np.array(16000,dtype=np.int64)})
    probs.append(float(p.item()))
# Strong speech in at least 384 ms of the recent 736 ms, including a recent frame.
print(int(sum(p>.80 for p in probs[-23:])>=12 and max(probs[-10:])>.8))
`;
export function isSpeech(
  audio: Buffer,
  signal?: AbortSignal,
): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      join(home, "env/bin/python"),
      ["-I", "-c", code],
      { cwd: home, timeout: 2200, signal, encoding: "utf8" },
      (err, out) => (err ? reject(err) : resolve(out.trim() === "1")),
    );
    child.stdin!.on("error", reject);
    child.stdin!.end(audio);
  });
}
