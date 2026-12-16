import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createPd } from '../web/pd-engine.mjs';

const patch = (...lines) => ['#N canvas 0 0 400 300 12;', ...lines, ''].join('\n');
const exampleFiles = async (...paths) => new Map(await Promise.all(paths.map(async (path) =>
  [path, await readFile(new URL(`../web/examples/${path}`, import.meta.url))])));

test('rosettastone keeps the alias text and creates independent native instances', async () => {
  let log = '';
  const pd = await createPd({ print: (text) => { log += text; } });
  const entry = 'patch.pd';
  pd.open(entry, new Map([[entry, patch()]]));
  pd.edit([], 'create', ['obj', 20, 20, 'f 440']);
  pd.edit([], 'create', ['obj', 20, 65, 'define c3']);
  pd.edit([], 'wire', [0, 0, 1, 0]);
  pd.edit([], 'create', ['obj', 155, 20, 'c3']);
  const { snapshot } = pd.edit([], 'create', ['obj', 255, 20, 'c3']);
  assert.deepEqual(snapshot.nodes.slice(2).map(({ name, text }) => [name, text]), [['float', 'c3'], ['float', 'c3']]);
  pd.edit([], 'create', ['obj', 155, 140, 'print result']);
  pd.edit([], 'create', ['msg', 155, 65, 'bang']);
  pd.edit([], 'wire', [5, 0, 2, 0]);
  pd.edit([], 'wire', [5, 0, 3, 0]);
  pd.edit([], 'wire', [2, 0, 4, 0]);
  pd.edit([], 'wire', [3, 0, 4, 0]);
  assert.ok(pd.float([], 2, 123));
  pd.click([], 5);
  assert.match(log, /result: 123\nresult: 123\nresult: 440/);
  const source = pd.source();
  assert.match(source, /#X obj 155 20 c3;/);
  const reloaded = pd.open(entry, new Map([[entry, source]]));
  assert.equal(reloaded.nodes[2].name, 'float');
  assert.doesNotMatch(log, /couldn't create/);
  pd.close();
});

test('rosettastone resolves imports from nested directories including native abstractions', async () => {
  const log = [];
  const pd = await createPd({ print: (text) => log.push(text) });
  const entry = 'main/main.pd';
  const files = new Map([
    [entry, patch('#X obj 20 20 c3;', '#X obj 200 20 chime;', '#X obj 20 70 dac~ 1 2;',
      '#X obj 20 120 import ../lib/sounds.pd;', '#X connect 0 0 2 0;', '#X connect 1 0 2 1;')],
    ['lib/sounds.pd', patch('#X obj 20 20 tone\\ voice;', '#X obj 20 60 define chime;',
      '#X obj 20 100 osc~ 440;', '#X obj 20 140 define c3;', '#X connect 0 0 1 0;', '#X connect 2 0 3 0;')],
    ['lib/tone voice.pd', patch('#X obj 20 20 sig~ 0.125;', '#X obj 20 60 outlet~;', '#X connect 0 0 1 0;')],
  ]);
  const graph = pd.open(entry, files);
  assert.equal(graph.nodes[0].name, 'osc~');
  assert.equal(graph.nodes[1].text, 'chime');
  assert.equal(pd.snapshot([1]).nodes[0].text, 'sig~ 0.125');
  assert.equal(graph.cords.filter(({ signal }) => signal).length, 2);
  pd.dsp(true);
  const samples = new Float32Array(pd.blockSize * 2);
  pd.process(new Float32Array(samples.length), samples);
  assert.ok(samples.subarray(0, pd.blockSize).some((value) => Math.abs(value) > 0.1));
  assert.equal(samples.at(-1), 0.125);
  assert.doesNotMatch(log.join(''), /couldn't create|connection failed/);
  pd.close();
});

test('rosettastone reports conflicting imports and supports short selected and renamed aliases', async () => {
  let log = '';
  const pd = await createPd({ print: (text) => { log += text; } });
  const entry = 'main.pd';
  const library = (target) => patch(`#X obj 20 20 ${target};`, '#X obj 20 60 define tone;', '#X connect 0 0 1 0;');
  const files = new Map([['a.pd', library('osc~ 220')], ['b.pd', library('phasor~ 440')]]);
  files.set(entry, patch('#X obj 10 10 import a.pd;', '#X obj 10 50 import b.pd;', '#X obj 10 90 tone;'));
  const conflict = pd.open(entry, files);
  assert.equal(conflict.nodes[2].text, 'tone');
  assert.equal(conflict.nodes[2].name, 'text');
  assert.match(log, /Conflicting \[tone\] definitions/);
  files.set(entry, patch('#X obj 10 10 import a.pd only tone;', '#X obj 10 50 import b.pd rename tone lead;',
    '#N canvas 0 0 300 200 inside 0;', '#X obj 10 10 tone;', '#X obj 10 50 lead;', '#X restore 10 90 pd inside;'));
  pd.open(entry, files);
  assert.deepEqual(pd.snapshot([2]).nodes.map(({ name, text }) => [name, text]), [['osc~', 'tone'], ['phasor~', 'lead']]);
  pd.close();
});

test('rosettastone example loads with its companion patches', async () => {
  const entry = 'rosettastone.pd';
  const pd = await createPd();
  const graph = pd.open(entry, await exampleFiles(entry, 'rosetta-instruments.pd', 'rosetta-chime.pd'));
  assert.equal(graph.nodes.find(({ text }) => text === 'c3').name, 'osc~');
  const chime = graph.nodes.find(({ text }) => text === 'chime');
  assert.equal(pd.snapshot([chime.id]).nodes[0].text, 'osc~ 523.251');
  pd.close();
});

test('rosettastone conversion examples produce the displayed results', async () => {
  const pd = await createPd();
  const temperature = 'rosetta-temperature.pd';
  pd.open(temperature, await exampleFiles(temperature));
  pd.click([], 5);
  pd.click([], 7);
  assert.deepEqual(pd.values([]), [[10, '68'], [11, '212']]);
  pd.click([], 4);
  assert.deepEqual(pd.values([]), [[10, '32'], [11, '212']]);

  const imports = 'rosetta-renamed-imports.pd';
  pd.open(imports, await exampleFiles(imports, 'rosetta-metric.pd', 'rosetta-time.pd'));
  pd.click([], 5);
  assert.deepEqual(pd.values([]), [[8, '250'], [9, '150']]);
  pd.close();
});

test('the soft pluck example plays a short note from a named message', async () => {
  const pd = await createPd();
  const entry = 'rosetta-soft-pluck.pd';
  const files = await exampleFiles(entry, 'rosetta-music.pd', 'rosetta-pluck-voice.pd', 'rosetta-note-number.pd');
  const graph = pd.open(entry, files);
  const voice = graph.nodes.find(({ text }) => text === 'soft-pluck');
  assert.ok(voice.abstraction);
  const input = new Float32Array(pd.blockSize * 2), output = new Float32Array(input.length);
  pd.dsp(true);
  pd.process(input, output);
  assert.ok(output.every((sample) => sample === 0));
  const note = graph.nodes.find(({ text }) => text === 'C4');
  pd.click([], note.id);
  for (let block = 0; block < 8; block++) pd.process(input, output);
  assert.ok(output.some((sample) => Math.abs(sample) > 0.05));
  for (let block = 0; block < 200; block++) pd.process(input, output);
  assert.ok(output.every((sample) => sample === 0));
  pd.close();
});

test('a missing library can be added to the open project and supplies aliases to new boxes', async () => {
  let log = '';
  const pd = await createPd({ print: (text) => { log += text; } });
  const entry = 'main.pd';
  pd.open(entry, new Map([[entry, patch('#X obj 20 20 import values.pd;')]]));
  assert.match(log, /Can't find values\.pd/);
  pd.addProjectFiles(new Map([['values.pd', patch(
    '#X obj 20 20 f \\$0;', '#X obj 20 60 define patch-id;', '#X connect 0 0 1 0;')]]));
  pd.edit([], 'create', ['msg', 60, 20, 'bang']);
  pd.edit([], 'create', ['obj', 60, 60, 'patch-id']);
  pd.edit([], 'create', ['obj', 60, 100, 'print patch-id']);
  pd.edit([], 'wire', [1, 0, 2, 0]);
  pd.edit([], 'wire', [2, 0, 3, 0]);
  pd.click([], 1);
  assert.match(log, /patch-id: [1-9]\d+/);
  pd.close();
});
