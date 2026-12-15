import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import createFont from '../web/engine/pd-font.mjs';
import { paintTkLine } from '../web/tk-shapes.mjs';

test('control and signal diagonals cover the same pixels as Tk', () => {
  const spans = [];
  const canvas = {
    canvas: { height: 20 },
    getTransform: () => ({ d: 1, f: 0 }),
    beginPath: () => { spans.length = 0; },
    rect: (...args) => spans.push(args),
    fill: () => {},
  };
  paintTkLine(canvas, [5, 5, 9, 7], 1);
  assert.deepEqual(spans, [[5, 5, 2, 1], [6, 6, 3, 1], [8, 7, 1, 1]]);
  paintTkLine(canvas, [5, 5, 9, 7], 2);
  assert.deepEqual(spans, [[5, 5, 3, 1], [5, 6, 5, 1], [7, 7, 2, 1]]);
});

test('the generated font module reproduces Tk metrics and three-channel glyph coverage', async () => {
  const bytes = await readFile(new URL('../web/engine/DejaVuSansMono-Bold.ttf', import.meta.url));
  const font = await createFont();
  const memory = font._malloc(bytes.length);
  font.HEAPU8.set(bytes, memory);
  assert.equal(font._pd_font_open(memory, bytes.length), 1);
  const metrics = font._pd_font_metrics(12) / 4;
  assert.deepEqual([...font.HEAP32.subarray(metrics, metrics + 2)], [12, 15]);
  const glyph = font._pd_font_glyph('M'.codePointAt(0)) / 4;
  const [left, top, width, height, pitch, data, advance] = font.HEAP32.subarray(glyph, glyph + 7);
  assert.deepEqual([left, top, width, height, advance], [-1, 9, 9, 9, 7]);
  assert.ok(pitch >= width * 3);
  assert.deepEqual([...font.HEAPU8.subarray(data, data + 6)], [0, 0, 4, 46, 127, 208]);
});
