import test from 'node:test';
import assert from 'node:assert/strict';
import { toPcm16, fromPcm16, RATE } from './xai-call.mjs';

test('the microphone’s samples become 16-bit PCM and back, clipped at full scale', () => {
  assert.equal(RATE, 24000);
  const pcm = toPcm16(new Float32Array([0, 0.5, -0.5, 1, -1, 2, -2]));
  assert.deepEqual([...pcm], [0, 16383, -16384, 32767, -32768, 32767, -32768]);
  const back = fromPcm16(Buffer.from(pcm.buffer).toString('base64'));
  assert.equal(back.length, 7);
  assert.ok(Math.abs(back[1] - 0.5) < 0.001 && Math.abs(back[2] + 0.5) < 0.001 && back[4] === -1);
  assert.equal(fromPcm16(Buffer.from([1, 2, 3]).toString('base64')).length, 1, 'half a sample at the end is dropped');
});
