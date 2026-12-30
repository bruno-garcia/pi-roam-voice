# Changelog

## [0.0.2]

- Install the plugin from npm and set up the local speech runtime with a separate, opt-in command. The installer verifies each model file against a pinned SHA-256 checksum.
- Check the runtime with `pi-roam-voice-setup --check`.
- Fix TypeScript narrowing when matching a spoken request to a user message. Add Pi Roam plugin validation and CI checks.

[Setup instructions for Apple Silicon Macs](https://github.com/bruno-garcia/pi-roam-voice/blob/v0.0.2/README.md#setup)

## [0.0.1]

First release of Pi Roam Voice for macOS on Apple Silicon.

- Dictate into a draft with local Whisper transcription.
- Start a hands-free voice conversation in a new or existing session. Switch views without disconnecting and return from the call bubble.
- Listen to replies with Kokoro, interrupt by speaking, or replay a completed answer without opening the microphone.
- Filter short noises with local Silero voice activity detection.

**Setup:** Follow the [installation instructions](https://github.com/bruno-garcia/pi-roam-voice/blob/v0.0.1/README.md#setup). The plugin does not bundle model weights or speech runtimes. Speech processing runs on the Mac hosting Pi Roam; the configured agent may use a cloud provider for messages.
