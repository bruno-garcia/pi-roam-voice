# Pi Roam Voice

Experimental macOS (Apple Silicon) plugin for Pi Roam. Dictate, talk hands-free, or listen to a finished reply. Speech runs on the Mac hosting Pi Roam. **The configured agent may still send text, tools and conversation history to a cloud provider.**

## Setup

Requires Apple Silicon macOS, Pi Roam 1.12, Node.js 26.15.1 or later for the Pi Roam CLI, [Homebrew](https://brew.sh/) and `uv`. Run setup on the Mac **hosting Pi Roam**, using the same macOS account. No model downloads or install scripts run automatically when you add the plugin.

```sh
brew install whisper-cpp uv
npx --package=pi-roam-voice@0.0.2 pi-roam-voice-setup
```

The setup command asks before downloading about 270 MB of model files plus Python 3.12 and dependencies. It verifies the four model files with SHA-256. Use `pi-roam-voice-setup --check` with the same `npx --package=pi-roam-voice@0.0.2` prefix to check the local runtime without re-running setup.

In **Pi Roam → Plugins → Add plugin**, enter `npm:pi-roam-voice@0.0.2`. Alternatively, if the Pi Roam CLI is on your PATH:

```sh
pi-roam plugin install npm:pi-roam-voice@0.0.2
```

Plugins run trusted code on the server. Review the source first. Do not enable two versions at once. This plugin does not bundle model weights or binaries. Whisper, Kokoro, Silero and their dependencies have separate upstream licenses.

### Manual setup from source

1. Install `brew install whisper-cpp` and check that `/opt/homebrew/bin/whisper-cli` exists.
2. Prepare the local runtime:

   ```sh
   data="$HOME/Library/Application Support/PiRoamVoice"
   mkdir -p "$data"
   uv venv --python 3.12 "$data/env"
   uv pip install --python "$data/env/bin/python" kokoro-onnx==0.7.0 soundfile
   ```

3. Put the following files directly inside that data folder:
   - [Whisper multilingual base](https://huggingface.co/ggerganov/whisper.cpp/tree/main): `ggml-base.bin`.
   - [Kokoro v1.0 release](https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.0): `kokoro-v1.0.int8.onnx` and `voices-v1.0.bin`.
   - [Silero VAD v6.2](https://github.com/snakers4/silero-vad/tree/v6.2/src/silero_vad/data): save `silero_vad.onnx` as `silero-v6.2.onnx`.
4. Review the plugin, then install the absolute path of the checkout as a local plugin source in Pi Roam. Plugins execute trusted code on the server. Do not run two versions of this plugin at once. Allow microphone access when prompted.

## Dictation

Press the mic or Cmd+Shift+M in the composer to start and stop. × cancels. Recording stops at 120 seconds. Review the inserted text before sending.

The page requests microphone access only on start. It resamples to mono 16 kHz and posts PCM to the same Pi Roam server with Pi's page sign-in. Only signed-in Pi owners can use the speech routes. From another device, audio travels to this Mac; use a trusted HTTPS connection. Whisper reads a WAV stream from stdin and returns text. This plugin does not save audio files or call cloud speech APIs. Drafts and sent text use normal Pi Roam handling.

Remove or disable local.roam-voice in Plugins to remove the button. The model and Homebrew package are separate.

## Voice conversation

On New Chat the waveform creates a **private** session in the selected workspace. It uses the workspace default model (or first available model) and default folder, not temporary picker overrides. It does not send any existing draft or attachments. To use custom picks, send your first message normally and use the waveform in that session.

Microphone permissions belong to your browser or the desktop host. Use a persistent per-site microphone permission for the trusted Pi address if available. The plugin releases the microphone after dictation or a call, rather than keeping it open between uses.

In an existing session, click the waveform once. “Listening” confirms the microphone is ready. While you browse other Pi Roam sessions in the same tab the call stays with the original session. The floating bubble returns to that session or ends the call. Starting voice in another session ends the previous call first. After a 1.1 s pause the transcript is sent **directly to the agent**, separate from any unsent draft. Use in a quiet location: nearby speech may trigger messages. While Pi processes the turn the mic track is disabled. During playback it listens for interruptions by default: a possible interruption gently lowers Kokoro volume while Silero VAD checks a short sample locally. Only confirmed speech cuts off playback; errors leave playback running. The Mac speech fallback cannot duck mid-sentence. Use headphones to avoid echo, or use the speaker toggle on the active call. The speech check runs on this Mac, not a cloud service. It receives up to 1.8 seconds of audio per probe, returns only a speech flag, and does not save recordings. When Pi provides live answer text, voice mode starts speaking once it sees a complete sentence and the next word. It buffers incomplete text, prepares the next phrase during playback and reads the remainder at the end. A short answer or a model without partial text may only be heard at completion. A progress sentence can be heard before a tool call. Interrupting playback does not stop agent work. The spoken answer omits code blocks. End with Escape, End, or say “end conversation” during a listening turn. The mode also ends on page hide (including switching browser tabs), or a two-minute listening timeout. Ending doesn't undo a sent message or stop agent work.

Playback uses Kokoro ONNX 1.0 (af_heart, American English) with 24 kHz audio, and the browser's local English voice as fallback. Model files kokoro-v1.0.int8.onnx and voices-v1.0.bin from https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.0 are in ~/Library/Application Support/PiRoamVoice alongside a Python 3.12 virtual environment (env, kokoro-onnx 0.7.0). kokoro.ts runs the model over private pipes, not an open network port. It unloads after three idle minutes. Replies are rendered on the Mac and returned to the signed-in page without saving audio files.

Silero VAD v6.2 (MIT) uses the existing Python ONNX runtime. Model: https://github.com/snakers4/silero-vad/blob/v6.2/src/silero_vad/data/silero_vad.onnx stored as silero-v6.2.onnx in the model folder.

## Read aloud

The play triangle beside Copy and Quote reads a completed answer from the beginning using the same local voices. Click the square or press Escape to stop. Starting another reply replaces the current playback. Playback is separate from calls and never requests microphone access. Finish an active call or draft recording before playing a reply.

## Tests

From a checkout with Node 26.15.1 or later, run `npm ci --ignore-scripts`, `npm run check` and `npm test`. These checks cover speech timing and text handling without microphone access or model downloads.

## License

Pi Roam Voice is licensed under the [MIT License](LICENSE). Separately installed software, models and voice weights are covered by their respective upstream licenses.
