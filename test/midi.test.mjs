import assert from 'node:assert/strict';
import test from 'node:test';
import { attachMidi } from '../web/pd-midi.mjs';

class DeviceSelect extends EventTarget {
  value = '';
  replaceChildren() { this.value = ''; }
  add() {}
  select(value) {
    this.value = value;
    this.dispatchEvent(new Event('change'));
  }
}

test('switching or disconnecting a MIDI output discards partial bytes and running status', (t) => {
  const original = globalThis.Option;
  globalThis.Option = class {};
  t.after(() => {
    if (original === undefined) delete globalThis.Option;
    else globalThis.Option = original;
  });
  const access = Object.assign(new EventTarget(), { inputs: new Map(), outputs: new Map() });
  const sent = [];
  const first = { state: 'connected', send: (bytes) => sent.push(['first', ...bytes]) };
  const second = { state: 'connected', send: (bytes) => sent.push(['second', ...bytes]) };
  access.outputs.set('first', first);
  access.outputs.set('second', second);
  const audio = new EventTarget();
  const input = new DeviceSelect();
  const output = new DeviceSelect();
  const errors = [];
  attachMidi(access, audio, input, output, (error) => errors.push(error.message));
  const raw = (...bytes) => {
    for (const byte of bytes) audio.dispatchEvent(new CustomEvent('midi', {
      detail: { port: 0, raw: true, bytes: [byte] },
    }));
  };

  output.select('first');
  raw(0x90, 60, 100, 61);
  access.dispatchEvent(new Event('statechange'));
  raw(0xf8, 90);
  raw(62);
  const replacement = { state: 'connected', send: (bytes) => sent.push(['replacement', ...bytes]) };
  access.outputs.set('first', replacement);
  access.dispatchEvent(new Event('statechange'));
  raw(80, 63, 90, 0x90, 62);
  first.state = 'disconnected';
  replacement.state = 'disconnected';
  access.dispatchEvent(new Event('statechange'));
  output.select('second');
  raw(80, 63, 90, 0x90, 64, 70);
  second.send = () => { throw new Error('Device unavailable'); };
  raw(65, 60);
  second.send = (bytes) => sent.push(['second', ...bytes]);
  raw(66, 50);
  assert.deepEqual(sent, [
    ['first', 0x90, 60, 100],
    ['first', 0xf8],
    ['first', 0x90, 61, 90],
    ['second', 0x90, 64, 70],
    ['second', 0x90, 66, 50],
  ]);
  assert.deepEqual(errors, ['Device unavailable']);
});
