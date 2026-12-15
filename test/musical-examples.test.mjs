import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createPd } from '../web/pd-engine.mjs';

const examples = new URL('../web/examples/', import.meta.url);
const lessons = [
  ['first-voice', '440'],
  ['pluck-synth', '48'],
  ['kick-drum', 'bng'],
  ['bass-sequencer', 'tgl'],
  ['noise-percussion', /^0\.8 2/],
  ['echo-pedal', 'bng'],
  ['one-shot-sampler', 'bng', ['sampler-hit.wav']],
  ['midi-mini-synth', '48'],
  ['filter-synth', '36'],
  ['drum-machine', 'tgl'],
  ['chord-synth', '60 64 67'],
  ['tremolo-pedal', 'tgl'],
  ['glide-bass', '36'],
  ['loop-player', 'tgl', ['sampler-hit.wav']],
  ['stereo-mixer', 'tgl'],
  ['generative-melody', 'tgl'],
];

function renderPeaks(pd, blocks) {
  const input = new Float32Array(pd.blockSize * 2);
  const output = new Float32Array(input.length);
  const peaks = [];
  for (let block = 0; block < blocks; block++) {
    pd.process(input, output);
    assert.ok(output.every(Number.isFinite));
    peaks.push(Math.max(...output.map(Math.abs)));
  }
  return peaks;
}

for (const [lesson, control, assets = []] of lessons) {
  test(`${lesson} plays through Vanilla Pd`, async () => {
    const errors = [];
    const pd = await createPd({ print: (message, level) => { if (level === 1) errors.push(message); } });
    try {
      const entry = `${lesson}.pd`;
      const files = new Map(await Promise.all([entry, ...assets].map(async (path) =>
        [path, await readFile(new URL(path, examples))])));
      const graph = pd.open(entry, files);
      const button = graph.nodes.find(({ name, text }) => control instanceof RegExp ?
        control.test(text) : name === control || text === control);
      assert.ok(button, `Missing ${control} control`);
      pd.dsp(true);
      assert.equal(pd.click([], button.id), true);
      const peaks = renderPeaks(pd, 400);
      assert.deepEqual(errors, []);
      assert.ok(Math.max(...peaks.slice(0, 80)) > 0.01, 'The control should produce audible output.');
      assert.ok(Math.max(...peaks) < 0.5, 'The example should leave headroom.');
      if (lesson === 'echo-pedal') {
        assert.ok(Math.max(...peaks.slice(100, 180)) < 0.001, 'The dry note should decay before the echo.');
        assert.ok(Math.max(...peaks.slice(195, 265)) > 0.01, 'The delay should produce an audible repeat.');
      }
      if (lesson === 'bass-sequencer') {
        assert.ok(Math.max(...peaks.slice(180, 250)) > 0.01, 'The sequencer should play the next step.');
      }
      if (lesson === 'midi-mini-synth') {
        pd.midiInput(0, [0x90, 64, 100]);
        assert.ok(Math.max(...renderPeaks(pd, 200)) > 0.01, 'A MIDI note-on should trigger the pluck.');
        pd.midiInput(0, [0x80, 64, 0]);
        assert.ok(Math.max(...renderPeaks(pd, 80)) < 0.001, 'A MIDI note-off should leave the expired pluck silent.');
      }
    } finally {
      pd.close();
    }
  });
}
