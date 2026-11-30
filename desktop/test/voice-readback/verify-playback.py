"""Verify that the marigold/kestrel fixture returned recognizable worker content."""
import argparse
from difflib import SequenceMatcher
import json
from pathlib import Path
import re

parser = argparse.ArgumentParser()
parser.add_argument("evidence", type=Path)
args = parser.parse_args()

lines = (args.evidence / "capture.log").read_text().splitlines()
records = [json.loads(line.removeprefix("Voice lifecycle ")) for line in lines if line.startswith("Voice lifecycle ")]
if len(records) != 1:
    raise SystemExit("Expected exactly one completed worker result in the instrumented log")
output = records[0]["output"]
asr = json.loads((args.evidence / "remote-asr.json").read_text())
spoken = " ".join(segment["text"] for segment in asr["segments"])
def words(text):
    return re.findall(r"[a-z0-9]+", text.casefold())


answer, playback = words(output), words(spoken)
required = ["marigold", "kestrel"]
missing_from_worker = [word for word in required if word not in answer]
missing_from_playback = [word for word in required if word not in playback]
alignment = SequenceMatcher(a=answer, b=playback, autojunk=False)
differences = [
    {"change": tag, "worker": answer[i:j], "playback": playback[k:l]}
    for tag, i, j, k, l in alignment.get_opcodes()
    if tag != "equal"
]
passed = not missing_from_worker and not missing_from_playback
print(json.dumps({
    "passesDistinctiveWords": passed,
    "requiredWords": required,
    "missingFromWorker": missing_from_worker,
    "missingFromPlayback": missing_from_playback,
    "workerOutput": output,
    "playbackTranscription": spoken,
    "wordSequenceAgreement": round(alignment.ratio(), 3),
    "differences": differences,
}, indent=2))
raise SystemExit(0 if passed else 1)
