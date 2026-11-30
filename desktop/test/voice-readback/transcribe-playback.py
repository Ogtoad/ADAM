"""Transcribe only the captured remote audio near and after result submission."""
import argparse
import json
from pathlib import Path
import subprocess
import tempfile
import wave

import numpy as np

from faster_whisper import WhisperModel

parser = argparse.ArgumentParser()
parser.add_argument("state", type=Path)
parser.add_argument("model", type=Path)
args = parser.parse_args()
timing = json.loads((args.state / "remote-times.json").read_text())
offset = max(0.0, timing["speechRequestSeconds"] - 0.5)
with tempfile.TemporaryDirectory() as scratch:
    clipped = Path(scratch) / "result.wav"
    subprocess.run(
        [
            "ffmpeg", "-nostdin", "-v", "error", "-ss", str(offset),
            "-i", str(args.state / "remote.webm"), "-ar", "16000", "-ac", "1", str(clipped),
        ],
        check=True,
    )
    model = WhisperModel(str(args.model), device="cpu", compute_type="int8", local_files_only=True)
    with wave.open(str(clipped), "rb") as source:
        audio = np.frombuffer(source.readframes(source.getnframes()), dtype="<i2").astype(np.float32) / 32768
    segments, _ = model.transcribe(audio, language="en", beam_size=5, vad_filter=True)
    print(json.dumps({
        "speechRequestSeconds": timing["speechRequestSeconds"],
        "clipOffset": offset,
        "segments": [
            {"start": piece.start, "end": piece.end, "text": piece.text.strip()}
            for piece in segments
        ],
    }, indent=2))
