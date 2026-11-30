# Verify what signed-in voice actually said

This optional check uses the packaged app and an existing signed-in ChatGPT profile. It sends synthetic microphone input and uses an instrumented copy of the package to record the remote WebRTC stream. The production executable and its resources stay untouched. The test needs a desktop session, a provider for helpers under Settings › Models, FFmpeg, and a local Faster Whisper installation and model. Generate the fixtures first with Piper.

```bash
ADAM_PIPER=/absolute/path/to/piper \
ADAM_PIPER_MODEL=/absolute/path/to/en_US-lessac-medium.onnx \
bash desktop/test/voice-fixtures.sh work/voice-reliability/fixtures

ADAM_WHISPER_PYTHON=/absolute/path/to/whisper/python \
ADAM_WHISPER_MODEL=/absolute/path/to/whisper-base.en \
bash desktop/test/voice-readback/check-captured-playback.sh /absolute/path/to/adam \
  work/voice-reliability/fixtures/capture.wav work/readback-check
```

The browser records the remote track and timestamps the real speech request. The script clips and transcribes the recording locally. It returns a failing status if either “marigold” or “kestrel” is missing from the helper's answer or the spoken text. The evidence directory includes the recording, the request timestamp, the local transcription, and a word-by-word comparison with the durable AHP answer. The distinctive words distinguish the answer from a generic acknowledgment. The check reports word-sequence differences so the evidence can be inspected for fidelity and recognition errors.

To recheck existing evidence, run `python desktop/test/voice-readback/verify-playback.py /absolute/path/to/evidence`.
