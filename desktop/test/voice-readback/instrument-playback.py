"""Add remote-stream capture to a disposable copy of the packaged Electron verifier."""
from pathlib import Path
import sys

file = Path(sys.argv[1])
source = file.read_text()
setup = """    const proof = globalThis.voiceProof = {kinds: [], routes: [], playbackTransitions: 0};
"""
instrumented_setup = setup + """    const chunks = [];
    let recorder;
    const startCapture = setInterval(() => {
      const stream = card.querySelector('audio').srcObject;
      if (!(stream instanceof MediaStream)) return;
      clearInterval(startCapture);
      recorder = new MediaRecorder(stream, {mimeType: 'audio/webm;codecs=opus'});
      recorder.ondataavailable = (event) => chunks.push(event.data);
      proof.captureStartedAt = performance.now();
      recorder.start(250);
    }, 40);
    globalThis.stopRemoteCapture = async () => {
      clearInterval(startCapture);
      if (!recorder || recorder.state === 'inactive') throw Error('Remote recorder unavailable');
      await new Promise(resolve => {
        recorder.addEventListener('stop', resolve, {once: true});
        recorder.stop();
      });
      return await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(new Blob(chunks, {type: recorder.mimeType}));
      });
    };
"""
event = """      if (event.kind === 'answer') proof.answer = true;
"""
instrumented_event = event + """      if (event.kind === 'speechRequest') proof.speechRequestedAt = performance.now();
"""
teardown = """    console.log('Voice observations', await js('JSON.stringify(voiceProof)'));
"""
instrumented_teardown = """    if (await js('Boolean(voiceProof.speechSubmitted && voiceProof.captureStartedAt)')) {
      await delay(8000);
      const proof = await js('voiceProof');
      const encoded = await js('stopRemoteCapture()');
      const fs = require('node:fs');
      const folder = process.env.ADAM_STATE_DIR;
      fs.writeFileSync(path.join(folder, 'remote.webm'), Buffer.from(encoded.split(',').at(-1), 'base64'));
      fs.writeFileSync(path.join(folder, 'remote-times.json'), JSON.stringify({
        speechRequestSeconds: (proof.speechRequestedAt - proof.captureStartedAt) / 1000,
      }));
    }
""" + teardown

for old, new in [(setup, instrumented_setup), (event, instrumented_event), (teardown, instrumented_teardown)]:
    if source.count(old) != 1:
        raise SystemExit('Packaged verifier drifted while preparing capture')
    source = source.replace(old, new)
file.write_text(source)
