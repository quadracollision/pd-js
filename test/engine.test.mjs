import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createPd } from '../web/pd-engine.mjs';
import { putItems } from '../web/pd-put.mjs';

const readExample = (name) => readFile(new URL(`../web/examples/${name}`, import.meta.url));
const patch = (lines) => '#N canvas 0 0 400 300 12;\n' + lines.join('\n') + '\n';
const connections = (cords) => cords.map(({ from, outlet, to, inlet, signal }) => ({ from, outlet, to, inlet, signal }));
const render = (pd, blocks, inputValue = 0) => {
  const input = new Float32Array(pd.blockSize * 2).fill(inputValue);
  const output = new Float32Array(input.length);
  const left = [], right = [];
  for (let i = 0; i < blocks; i++) {
    pd.process(input, output);
    left.push(...output.subarray(0, pd.blockSize));
    right.push(...output.subarray(pd.blockSize));
  }
  return { left, right };
};

test('Pd Find matches atoms in traversal order and locates the last error through nested subpatches', async () => {
  const pd = await createPd();
  const file = 'find.pd';
  const original = pd.open(file, new Map([[file, patch([
    '#X obj 10 10 print needle;',
    '#X obj 10 40 print needlepoint;',
    '#N canvas 100 100 400 300 outer 0;',
    '#N canvas 120 120 400 300 inner 0;',
    '#X obj 12 12 print needle;',
    '#X obj 12 52 missing-search-test-object;',
    '#X restore 20 20 pd inner;',
    '#X restore 10 80 pd outer;',
  ])]]));
  assert.deepEqual(pd.find([], 'needle', false, 1), { count: 3, match: { path: [], index: 1 } });
  assert.deepEqual(pd.find([], 'needle', true, 1), { count: 2, match: { path: [2, 0], index: 0 } });
  assert.deepEqual(pd.find([], 'needle', true, 2), { count: 2, match: undefined });
  assert.deepEqual(pd.find([], 'Needle', false), { count: 0, match: undefined });
  assert.deepEqual(pd.find([2], 'print needle', true), { count: 1, match: { path: [0], index: 0 } });
  assert.deepEqual(pd.findLastError(), { count: 1, match: { path: [2, 0], index: 1 } });
  assert.deepEqual(pd.snapshot([]), original);
  pd.close();
});

test('Zoom uses native box metrics and Font saves and undoes the patch typography', async () => {
  const pd = await createPd();
  const file = 'first-voice.pd';
  const before = pd.open(file, new Map([[file, await readExample(file)]]));
  const zoomed = pd.edit([], 'zoom', [2]);
  assert.equal(zoomed.source, undefined);
  assert.equal(zoomed.snapshot.zoom, 2);
  assert.equal(zoomed.snapshot.nodes[1].rect.font, 24);
  assert.equal(zoomed.snapshot.nodes[1].rect.x, 2 * before.nodes[1].rect.x);
  assert.deepEqual(connections(zoomed.snapshot.cords), connections(before.cords));
  assert.deepEqual(pd.edit([], 'zoom', [1]).snapshot.nodes[1].rect, before.nodes[1].rect);

  const changed = pd.edit([], 'font', [16, 0, 1]);
  assert.match(changed.source, /^#N canvas 80 80 720 470 16;/);
  assert.equal(changed.snapshot.nodes[1].rect.font, 16);
  const stretched = pd.edit([], 'font', [16, 150, 2]);
  assert.equal(stretched.snapshot.nodes[1].rect.x, 72);
  assert.equal(stretched.snapshot.nodes[1].rect.y, before.nodes[1].rect.y);
  assert.equal(pd.edit([], 'undo', []).snapshot.nodes[1].rect.x, 48);
  assert.equal(pd.edit([], 'undo', []).snapshot.fontSize, 12);
  assert.equal(pd.edit([], 'redo', []).snapshot.fontSize, 16);
  pd.close();
});

test('Connect Selection and Triggerize use Pd connections, trigger order, and undo', async () => {
  let output = '';
  const pd = await createPd({ print: (text) => { output += text; } });
  const file = 'triggerize.pd';
  pd.open(file, new Map([[file, patch([
    '#X msg 40 40 123;',
    '#X obj 40 140 print first;',
    '#X obj 170 140 print second;',
  ])]]));
  const edit = (operation, args = []) => pd.edit([], operation, args).snapshot;
  edit('connect-selection', [[0, 1]]);
  const fanout = edit('connect-selection', [[0, 2]]);
  assert.equal(fanout.cords.length, 2);
  const triggered = edit('triggerize', [[0]]);
  assert.equal(triggered.nodes.at(-1).text, 't a a');
  assert.deepEqual(triggered.cords.map(({ from, outlet, to }) => [from, outlet, to]), [[0, 0, 3], [3, 0, 2], [3, 1, 1]]);
  pd.click([], 0);
  assert.match(output, /first: 123\nsecond: 123/);
  assert.deepEqual(connections(edit('undo').cords), connections(fanout.cords));
  const inserted = edit('triggerize', [[], [0, 0, 1, 0]]);
  assert.equal(inserted.nodes.at(-1).text, 't a');
  assert.equal(inserted.cords.length, 3);
  assert.equal(edit('undo').nodes.length, 3);
  assert.deepEqual(connections(edit('redo').cords), connections(inserted.cords));
  const detached = edit('connect-selection', [[1]]);
  assert.ok(detached.cords.every(({ from, to }) => from !== 1 && to !== 1));
  assert.deepEqual(connections(edit('undo').cords), connections(inserted.cords));
  assert.throws(() => edit('triggerize', [[], [0, 1, 1, 0]]), /selection has changed/);
  pd.close();
});

test('moving and tidying a selection preserves cords and uses one undo step per command', async () => {
  const pd = await createPd();
  const file = 'selection.pd';
  const original = pd.open(file, new Map([[file, patch([
    '#X msg 40 40 123;',
    '#X obj 48 80 print group;',
    '#X obj 300 84 print unaffected;',
    '#X connect 0 0 1 0;',
    '#X connect 0 0 2 0;',
  ])]]));
  const edit = (operation, args = []) => pd.edit([], operation, args).snapshot;
  const positions = ({ nodes }) => nodes.map(({ x, y }) => [x, y]);
  const moved = edit('move-selection', [[0, 1], 32, 16]);
  assert.deepEqual(positions(moved), [[72, 56], [80, 96], [300, 84]]);
  assert.deepEqual(connections(moved.cords), connections(original.cords));
  assert.deepEqual(positions(edit('undo')), positions(original));
  assert.deepEqual(positions(edit('redo')), positions(moved));
  const tidied = edit('tidy', [[0, 1]]);
  assert.deepEqual(positions(tidied), [[72, 56], [72, 96], [300, 84]]);
  assert.deepEqual(connections(tidied.cords), connections(original.cords));
  assert.deepEqual(positions(edit('undo')), positions(moved));
  assert.deepEqual(positions(edit('redo')), positions(tidied));
  pd.close();
});

test('Pd clipboard preserves selected cords and supports reversible paste, cut, and replacement', async () => {
  const pd = await createPd();
  const file = 'clipboard.pd';
  const source = patch([
    '#X msg 30 40 123;',
    '#X obj 30 90 print original;',
    '#X obj 160 130 print other;',
    '#X connect 0 0 1 0;',
    '#X connect 0 0 2 0;',
  ]);
  const original = pd.open(file, new Map([[file, source]]));
  const edit = (action, selection = []) => pd.edit([], action, [selection]);
  assert.equal(pd.copy([], [1, 0]), 2);
  const pasted = edit('paste');
  assert.deepEqual(pasted.selection, [3, 4]);
  assert.deepEqual(pasted.snapshot.cords.map(({ from, to }) => [from, to]), [[0, 1], [0, 2], [3, 4]]);
  const duplicate = edit('duplicate', [0, 1]);
  assert.deepEqual(duplicate.selection, [5, 6]);
  assert.deepEqual(connections(edit('undo').snapshot.cords), connections(pasted.snapshot.cords));
  assert.deepEqual(connections(edit('redo').snapshot.cords), connections(duplicate.snapshot.cords));
  assert.equal(edit('cut', [3, 4]).snapshot.nodes.length, 5);
  assert.deepEqual(connections(edit('undo').snapshot.cords), connections(duplicate.snapshot.cords));
  assert.equal(pd.copy([], [2]), 1);
  const replaced = edit('paste-replace', [1]);
  assert.equal(replaced.snapshot.nodes[replaced.selection[0]].text, 'print other');
  assert.ok(replaced.snapshot.cords.some(({ from, to }) => from === 0 && to === replaced.selection[0]));
  assert.equal(edit('undo').snapshot.nodes[1].text, original.nodes[1].text);
  pd.close();
});

test('Undo and Redo replay patch edits in Pd and discard a superseded redo branch', async () => {
  const pd = await createPd();
  const file = 'undo.pd';
  const original = pd.open(file, new Map([[file, patch([
    '#X msg 30 40 1;',
    '#X obj 30 90 float;',
    '#X obj 30 130 print first;',
    '#X obj 160 130 print second;',
    '#X connect 0 0 1 0;',
    '#X connect 1 0 1 1;',
    '#X connect 1 0 2 0;',
    '#X connect 1 0 3 0;',
  ])]]));
  assert.equal(original.undo, '');
  const edit = (operation, args = []) => pd.edit([], operation, args).snapshot;
  assert.equal(edit('move', [0, 10, 15]).undo, 'motion');
  assert.equal(edit('undo').nodes[0].x, 30);
  assert.equal(edit('redo').nodes[0].x, 40);
  assert.equal(edit('text', [1, 'float 10']).nodes[1].text, 'float 10');
  const before = edit('undo');
  assert.equal(before.nodes[1].text, 'float');
  assert.deepEqual(connections(before.cords), connections(original.cords));
  assert.equal(edit('redo').nodes[1].text, 'float 10');
  assert.equal(edit('delete', [3]).nodes.length, 3);
  assert.equal(edit('undo').nodes.length, 4);
  assert.equal(edit('redo').nodes.length, 3);
  edit('undo');
  const objectId = pd.snapshot([]).nodes[0].objectId;
  const created = edit('create', ['obj', 200, 200, 'print added', { index: 0, expected: objectId }]);
  assert.equal(created.redo, '');
  assert.deepEqual(connections(created.cords).at(1), { from: 0, outlet: 0, to: 4, inlet: 0, signal: false });
  assert.equal(edit('undo').nodes.length, 4);
  assert.deepEqual(connections(edit('redo').cords), connections(created.cords));
  assert.equal(edit('wire', [0, 0, 4, 0, 0]).cords.length, 4);
  assert.equal(edit('undo').cords.length, 5);
  assert.equal(edit('redo').cords.length, 4);
  edit('width', [0, 8]);
  assert.equal(edit('undo').nodes[0].width, 0);
  assert.equal(edit('redo').nodes[0].width, 8);
  const array = { name: 'historyArray', length: 16, style: 0, saveContents: true, lastGraph: false };
  assert.equal(edit('create-array', [230, 230, array]).nodes.at(-1).panel.nodes.length, 1);
  assert.equal(edit('undo').nodes.length, 5);
  assert.equal(edit('redo').nodes.at(-1).panel.nodes.length, 1);
  pd.close();
});

test('Put previews preserve the live patch and built-in controls and arrays survive reopening', async () => {
  const pd = await createPd();
  const filename = 'put.pd';
  const before = pd.open(filename, new Map([[filename, await readExample('first-voice.pd')]]));
  pd.dsp(true);
  render(pd, 1);
  const controls = [...putItems.values()].filter(({ kind, textType }) => textType === undefined && kind !== 'array');
  for (const { kind } of controls) {
    const preview = pd.boxDraft([], { kind });
    assert.ok(preview.shapes.length > 0, kind);
  }
  assert.deepEqual(pd.snapshot([]), before);
  assert.ok(Math.abs(render(pd, 1).left[0] - 0.12 * Math.cos(2 * Math.PI * 220 * 64 / 48000)) < 0.0001);

  let saved;
  for (const [i, { kind }] of controls.entries()) {
    saved = pd.edit([], 'create', [kind, 450, 20 + i * 15, '']);
    if (kind === 'graph') assert.equal(saved.snapshot.nodes.at(-1).panel.width, 200);
    else if (kind === 'floatatom' || kind === 'symbolatom' || kind === 'listbox') {
      assert.ok(saved.source.includes(`#X ${kind} 450 ${20 + i * 15} `));
    } else assert.equal(saved.snapshot.nodes.at(-1).text, kind);
  }
  const graph = saved.snapshot.nodes.at(-1).id;
  assert.equal(pd.nextArrayName([]), 'array1');
  saved = pd.edit([], 'create-array', [0, 0, { name: 'array1', length: 100, style: 0, saveContents: true, lastGraph: true }]);
  assert.equal(saved.snapshot.nodes.at(-1).panel.nodes.length, 1);
  assert.equal(pd.nextArrayName([]), 'array2');
  saved = pd.edit([], 'create-array', [360, 230, { name: 'array2', length: 16, style: 1, saveContents: true, lastGraph: false }]);
  const reopened = pd.open(filename, new Map([[filename, saved.source]]));
  assert.equal(reopened.nodes.filter(({ panel }) => panel).length, 2);
  for (const [index, name, length, style] of [[graph, 'array1', 100, 0], [graph + 1, 'array2', 16, 1]]) {
    const array = pd.arrayProperties([index], 0);
    assert.deepEqual([array.name, array.length, array.style], [name, length, style]);
  }
  pd.close();
});

test('Vanilla loads a .pd file, propagates a message, and renders the oscillator', async () => {
  const pd = await createPd();
  const file = 'first-voice.pd';
  const graph = pd.open(file, new Map([[file, await readExample(file)]]));
  assert.equal(graph.nodes.length, 12);
  assert.equal(graph.cords.filter((cord) => cord.signal).length, 3);
  assert.deepEqual(graph.nodes[6].rect, {
    x: 48, y: 203, width: 60, height: 20, font: 12, zoom: 1,
    characterWidth: 7, lineHeight: 15,
  });
  const { x1, y1, x2, y2 } = graph.cords.at(-1);
  assert.deepEqual([x1, y1, x2, y2], [51, 283, 104, 327]);
  assert.ok(render(pd, 1).left.every((sample) => sample === 0));
  assert.equal(pd.click([], 4), true);
  assert.deepEqual(pd.values([]), [[5, '440']]);
  assert.equal(pd.dsp(true), true);
  const { left, right } = render(pd, 30);
  assert.deepEqual(left, right);
  for (let frame = 0; frame < left.length; frame++) {
    const expected = 0.12 * Math.cos(2 * Math.PI * 440 * frame / 48000);
    assert.ok(Math.abs(left[frame] - expected) < 0.0001, `frame ${frame}`);
  }
  assert.equal(pd.dsp(false), false);
  assert.ok(render(pd, 1).left.every((sample) => sample === 0));
});

test('Pd resolves abstractions, arguments, and signal input from a project folder', async () => {
  const pd = await createPd();
  const root = 'example/main.pd';
  const graph = pd.open(root, new Map([
    [root, patch([
      '#X obj 23 30 adc~ 1;',
      '#X obj 23 70 voices/gain 0.25;',
      '#X obj 23 110 dac~ 2;',
      '#X connect 0 0 1 0;',
      '#X connect 1 0 2 0;',
    ])],
    ['example/voices/gain.pd', patch([
      '#X obj 10 10 inlet~;',
      '#X obj 10 60 *~ \\$1;',
      '#X obj 10 110 outlet~;',
      '#X connect 0 0 1 0;',
      '#X connect 1 0 2 0;',
    ])],
  ]));
  assert.equal(graph.nodes[1].abstraction, true);
  assert.equal(pd.snapshot([1]).nodes[1].name, '*~');
  assert.throws(() => pd.edit([1], 'delete', [0]), /abstraction file/);
  pd.dsp(true);
  const { left, right } = render(pd, 2, 0.4);
  assert.ok(left.every((sample) => sample === 0));
  assert.ok(right.every((sample) => Math.abs(sample - 0.1) < 1e-6));
});

test('receiver discovery resolves Pd names in live canvases, abstractions, and clones', async () => {
  const pd = await createPd();
  try {
    const entry = 'main.pd';
    const files = new Map([
      [entry, patch([
        '#X obj 20 20 receive global;',
        '#X obj 20 50 r global;',
        '#X obj 20 80 r \\$0-local;',
        '#N canvas 0 0 250 160 inside 0;',
        '#X obj 20 20 r nested;',
        '#X restore 20 110 pd inside;',
        '#X obj 20 140 listen argument;',
        '#X obj 20 170 clone -s 7 voice 2;',
      ])],
      ['listen.pd', patch(['#X obj 20 20 r \\$1;', '#X obj 20 55 r \\$0-private;'])],
      ['voice.pd', patch(['#X obj 20 20 r voice-\\$1;'])],
    ]);
    pd.open(entry, files);
    const receivers = pd.receivers();
    assert.deepEqual(receivers.filter(({ literal }) => literal).map(({ name }) => name), ['global', 'nested']);
    assert.equal(receivers.length, 7);
    assert.ok(receivers.some(({ name, literal }) => name === 'argument' && !literal));
    assert.ok(receivers.some(({ name, literal }) => /^\d+-local$/.test(name) && !literal));
    assert.ok(receivers.some(({ name, literal }) => /^\d+-private$/.test(name) && !literal));
    assert.deepEqual(receivers.filter(({ name }) => name.startsWith('voice-')), [
      { name: 'voice-7', literal: false }, { name: 'voice-8', literal: false },
    ]);

    assert.equal(pd.send('pd-main.pd', 'obj', [80, 175, 'r', 'added']), true);
    assert.deepEqual(pd.receivers().filter(({ literal }) => literal).map(({ name }) => name), ['added', 'global', 'nested']);
  } finally {
    pd.close();
  }
});

test('the bundled Vanilla abstractions load through Pd’s search path', async () => {
  let messages = '';
  const pd = await createPd({ print: (text) => { messages += text; } });
  const file = 'test.pd';
  const graph = pd.open(file, new Map([[file, patch([
    '#X obj 10 10 rev1~;',
    '#X obj 10 45 hilbert~;',
    '#X obj 10 80 output~;',
  ])]]));
  assert.ok(graph.nodes.every((node) => node.abstraction));
  assert.ok(pd.snapshot([0]).nodes.some((node) => node.text.startsWith('rev1-stage')));
  assert.doesNotMatch(messages, /couldn.t create/);
});

test('Pd applies visual edits and saves a patch that can be reopened', async () => {
  const file = 'test.pd';
  const pd = await createPd();
  pd.open(file, new Map([[file, patch(['#X obj 45 125 print edited;'])]]));
  const created = pd.edit([], 'create', ['msg', 45, 44, '1 , 2']);
  assert.equal(created.snapshot.nodes[1].text, '1, 2');
  assert.match(created.source, /#X msg 45 44 1 \\, 2;/);
  const moved = pd.edit([], 'move', [1, 12, 16]);
  assert.equal(moved.snapshot.nodes[1].x, 57);
  assert.equal(moved.snapshot.nodes[1].y, 60);
  const connected = pd.edit([], 'wire', [1, 0, 0, 0, 1]);
  assert.match(connected.source, /#X connect 1 0 0 0;/);
  assert.equal(Buffer.from(pd.readFile(file)).toString(), connected.source);
  assert.equal(pd.edit([], 'wire', [1, 0, 0, 0, 0]).snapshot.cords.length, 0);
  assert.equal(pd.open(file, new Map([[file, connected.source]])).cords.length, 1);
  assert.equal(pd.edit([], 'delete', [0]).snapshot.cords.length, 0);
  assert.throws(() => pd.open('../broken.pd', new Map()), /Invalid project path/);
  assert.equal(pd.snapshot().nodes.length, 1);
});

test('editing a box preserves its canvas index, self-cord, and fan-out order', async () => {
  let log = '';
  const pd = await createPd({ print: (message) => { log += message; } });
  const file = 'order.pd';
  const { cords } = pd.open(file, new Map([[file, patch([
    '#X obj 20 20 r go;',
    '#X obj 20 65 f 11;',
    '#X obj 20 110 print first;',
    '#X obj 180 65 print last;',
    '#X connect 0 0 1 0;',
    '#X connect 0 0 3 0;',
    '#X connect 1 0 1 1;',
    '#X connect 1 0 2 0;',
  ])]]));
  const updated = pd.edit([], 'text', [1, 'f 33']);
  assert.equal(updated.snapshot.nodes[1].text, 'f 33');
  assert.deepEqual(connections(updated.snapshot.cords), connections(cords));
  assert.throws(() => pd.edit([], 'text', [1, 'r unused']), /incompatible cords/);
  assert.equal(pd.snapshot().nodes[1].text, 'f 33');
  assert.deepEqual(connections(pd.snapshot().cords), connections(cords));
  assert.ok(pd.send('go', 'bang'));
  assert.match(log, /first: 33\nlast: bang/);
});

test('editing Pd message text and renaming subpatches keep the running patch intact', async () => {
  let log = '';
  const pd = await createPd({ print: (message) => { log += message; } });
  const file = 'subpatch.pd';
  pd.open(file, new Map([[file, patch([
    '#X msg 20 20 10;',
    '#N canvas 0 0 200 200 middle 0;',
    '#X obj 20 20 inlet;',
    '#X obj 20 50 + 3;',
    '#X obj 20 80 outlet;',
    '#X connect 0 0 1 0;',
    '#X connect 1 0 2 0;',
    '#X restore 20 60 pd middle;',
    '#X obj 20 90 print total;',
    '#X connect 0 0 1 0;',
    '#X connect 1 0 2 0;',
  ])]]));
  pd.edit([], 'text', [0, '40']);
  const { source } = pd.edit([], 'text', [1, 'pd renamed']);
  assert.match(source, /#X restore 20 60 pd renamed;/);
  assert.equal(pd.snapshot([1]).nodes[1].text, '+ 3');
  assert.throws(() => pd.edit([], 'text', [1, 'osc~ 440']), /rename this subpatch/);
  pd.click([], 0);
  assert.match(log, /total: 43/);
});

test('graph-on-parent exposes native controls at relative coordinates and streams array data', async () => {
  const pd = await createPd();
  const file = 'graph-on-parent.pd';
  const graph = pd.open(file, new Map([[file, await readExample(file)]]));
  const controls = graph.nodes.find(({ text }) => text === 'pd pitch');
  const scope = graph.nodes.find(({ text }) => text === 'graph');
  assert.equal(controls.panel.width, 172);
  assert.equal(controls.panel.height, 104);
  assert.equal(controls.panel.label, false);
  assert.deepEqual(controls.panel.nodes.map(({ name, x, y }) => [name, x, y]),
    [['text', 12, 9], ['hsl', 14, 35], ['gatom', 14, 70]]);
  assert.ok(pd.float([controls.id], 1, 330));
  const layers = [
    { path: [controls.id], columns: 0 },
    { path: [scope.id], columns: 438 },
  ];
  let [controlFrame, plotFrame] = pd.presentation([], layers);
  assert.equal(controlFrame.values.find(([id]) => id === 2)[1], '330');
  assert.ok(plotFrame.plots[0].points.filter((value, index) => index % 2).every((value) => value === 0));
  assert.equal(pd.plotPointer([scope.id], 0, 0.25, 0.125, false, false).handled, true);
  assert.equal(pd.plotPointer([scope.id], 1, 0.75, 0.125, false, false).handled, true);
  assert.match(pd.plotPointer([scope.id], 2, 0.75, 0.125, false, false).source, /#X array browser-scope/);
  const drawn = pd.presentation([], layers)[1].plots[0].points;
  assert.ok(drawn[2 * 30 + 1] > 0.6);
  pd.dsp(true);
  render(pd, 3);
  [, plotFrame] = pd.presentation([], layers);
  const plot = plotFrame.plots[0];
  assert.equal(plot.name, 'browser-scope');
  assert.equal(plot.x2, 63);
  assert.equal(plot.y1, 1);
  assert.equal(plot.points.length, 128);
  assert.ok(plot.points.some((value, index) => index % 2 && Math.abs(value) > 0.5));
});

test('drawing in a saved array serializes its values through Pd', async () => {
  const pd = await createPd();
  const graph = pd.open('saved.pd', new Map([['saved.pd', patch([
    '#N canvas 0 0 450 300 (subpatch) 0;',
    '#X array saved-array 8 float 1;',
    '#A 0 0 0 0 0 0 0 0 0;',
    '#X coords 0 1 7 -1 150 90 1 0 0;',
    '#X restore 20 20 graph;',
  ])]]));
  const path = [graph.nodes[0].id];
  assert.ok(pd.plotPointer(path, 0, 0, 0.25, false, false).handled);
  const { source } = pd.plotPointer(path, 2, 0, 0.25, false, false);
  assert.match(source, /#A 0 0\.5 0 0 0 0 0 0 0;/);
  pd.open('saved.pd', new Map([['saved.pd', source]]));
  assert.equal(pd.presentation([], [{ path, columns: 150 }])[0].plots[0].points[1], 0.5);
});

test('graph-on-parent abstractions route editable symbol and list atoms', async () => {
  let log = '';
  const pd = await createPd({ print: (message) => { log += message; } });
  const graph = pd.open('main.pd', new Map([
    ['main.pd', patch(['#X obj 20 20 controls;'])],
    ['controls.pd', patch([
      '#X symbolatom 21 20 8 0 0 0 - - - 0;',
      '#X listbox 21 45 8 0 0 0 - - - 0;',
      '#X obj 21 110 print symbol-panel;',
      '#X obj 180 110 print list-panel;',
      '#X connect 0 0 2 0;',
      '#X connect 1 0 3 0;',
      '#X coords 0 0 1 1 130 70 2 10 10;',
    ])],
  ]));
  const panel = graph.nodes[0];
  assert.ok(panel.abstraction);
  assert.deepEqual(panel.panel.nodes.map(({ atom }) => atom), ['symbolatom', 'listbox']);
  assert.ok(pd.atom([panel.id], 0, 'hello world'));
  assert.ok(pd.atom([panel.id], 1, '2 3 hello'));
  assert.match(log, /symbol-panel: symbol hello\\? world/);
  assert.match(log, /list-panel: 2 3 hello/);
});

test('browser widgets expose native ranges and follow numeric updates', async () => {
  const pd = await createPd();
  const file = 'widgets.pd';
  const { nodes } = pd.open(file, new Map([[file, patch([
    '#X obj 10 10 hsl 100 18 20 1000 1 0 empty empty Pitch 0 0 0 12 #fcfcfc #000000 #000000 0 1;',
    '#X obj 10 40 vradio 20 1 0 4 empty empty Mode 0 0 0 12 #fcfcfc #000000 #000000 0;',
    '#X obj 100 40 nbx 5 18 -100 100 0 0 empty empty empty 0 0 0 12 #fcfcfc #000000 #000000 0 256;',
  ])]]));
  assert.deepEqual(nodes[0].widget, {
    label: 'Pitch', width: 100, height: 18, min: 20, max: 1000, vertical: false, logarithmic: true,
  });
  assert.equal(nodes[1].widget.vertical, true);
  assert.equal(nodes[1].widget.max, 3);
  assert.ok(pd.float([], 0, 220));
  assert.ok(pd.float([], 1, 2));
  assert.ok(pd.float([], 2, -32));
  assert.deepEqual(pd.values([]), [[0, 220], [1, 2], [2, -32]]);
});

test('Pd clock scheduling and nested canvases run with the Vanilla engine', async () => {
  const pd = await createPd();
  const file = 'clocked-sequence.pd';
  const { nodes } = pd.open(file, new Map([[file, await readExample(file)]]));
  const voice = nodes.find(({ text }) => text === 'pd voice');
  assert.equal(pd.snapshot([voice.id]).nodes[1].name, 'phasor~');
  pd.dsp(true);
  const toggle = nodes.find(({ name }) => name === 'tgl');
  assert.ok(pd.click([], toggle.id));
  assert.deepEqual(pd.values([]), [[toggle.id, 1]]);
  const { left } = render(pd, 420);
  assert.ok(left.slice(16000).some((sample) => sample > 0.01));
  assert.ok(pd.click([], toggle.id));
  assert.deepEqual(pd.values([]), [[toggle.id, 0]]);
});

test('MIDI channel messages travel through Pd notein and noteout', async () => {
  const messages = [];
  const pd = await createPd({ midi: (...message) => messages.push(message) });
  const file = 'midi.pd';
  pd.open(file, new Map([[file, patch([
    '#X obj 10 10 notein;',
    '#X obj 10 50 noteout;',
    '#X connect 0 0 1 0;',
    '#X connect 0 1 1 1;',
    '#X connect 0 2 1 2;',
  ])]]));
  pd.midiInput(0, [0x91, 64, 97]);
  pd.midiInput(0, [0x81, 64, 35]);
  assert.deepEqual(messages, [
    [0, [0x91, 64, 97], false],
    [0, [0x91, 64, 0], false],
  ]);
});

test('readsf~ and writesf~ stream audio from and to browser project files', async () => {
  const signal = Array.from({ length: 130 }, (_, frame) => frame % 2 ? -8192 : 4096);
  const wav = Buffer.alloc(44 + signal.length * 2);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(48000, 24);
  wav.writeUInt32LE(96000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(signal.length * 2, 40);
  signal.forEach((value, index) => wav.writeInt16LE(value, 44 + index * 2));

  const file = 'stream.pd';
  let messages = '';
  const pd = await createPd({ print: (text) => { messages += text; } });
  pd.open(file, new Map([
    [file, patch([
      '#X obj 10 10 r player;',
      '#X obj 10 40 readsf~;',
      '#X obj 10 70 dac~;',
      '#X obj 160 10 r recorder;',
      '#X obj 160 70 writesf~ 1;',
      '#X obj 250 40 print eof;',
      '#X connect 0 0 1 0;',
      '#X connect 1 0 2 0;',
      '#X connect 1 0 4 0;',
      '#X connect 1 1 5 0;',
      '#X connect 3 0 4 0;',
    ])],
    ['input.wav', wav],
  ]));
  pd.dsp(true);
  assert.ok(pd.send('recorder', 'open', ['test-output.wav']));
  assert.ok(pd.send('recorder', 'start'));
  assert.ok(pd.send('player', 'open', ['input.wav']));
  assert.ok(pd.send('player', 'start'));
  const { left, right } = render(pd, 4);
  assert.deepEqual(left.slice(0, 130), signal.map((value) => value / 32768));
  assert.ok(left.slice(130).every((value) => value === 0));
  assert.ok(right.every((value) => value === 0));
  assert.match(messages, /eof: bang/);
  assert.ok(pd.send('recorder', 'stop'));
  assert.deepEqual(pd.files(), ['input.wav', 'stream.pd', 'test-output.wav']);

  const recorded = Buffer.from(pd.readFile('test-output.wav'));
  const data = recorded.indexOf('data', 12);
  assert.ok(data >= 0);
  assert.equal(recorded.readUInt32LE(data + 4), left.length * 2);
  signal.forEach((value, index) => assert.equal(recorded.readInt16LE(data + 8 + index * 2), value));
  pd.close();
});

test('openpanel and savepanel return browser session paths to Pd', async () => {
  const dialogs = [];
  let printed = '';
  const pd = await createPd({
    print: (text) => { printed += text; },
    dialog: (dialog) => dialogs.push(dialog),
  });
  const file = 'panels.pd';
  pd.open(file, new Map([[file, patch([
    '#X obj 15 15 r choose-open;',
    '#X obj 15 45 openpanel 2;',
    '#X obj 15 75 print picked;',
    '#X obj 180 15 r choose-save;',
    '#X obj 180 45 savepanel;',
    '#X obj 180 75 print named;',
    '#X obj 340 15 r choose-folder;',
    '#X obj 340 45 openpanel 1;',
    '#X obj 340 75 print folder;',
    '#X connect 0 0 1 0;',
    '#X connect 1 0 2 0;',
    '#X connect 3 0 4 0;',
    '#X connect 4 0 5 0;',
    '#X connect 6 0 7 0;',
    '#X connect 7 0 8 0;',
  ])], ['media/input.txt', new Uint8Array([12])]]));
  assert.ok(pd.send('choose-open', 'bang'));
  assert.equal(dialogs[0].mode, 2);
  assert.ok(pd.finishDialog(dialogs[0].id, new Map([
    ['first.txt', new Uint8Array([42])], ['second.txt', new Uint8Array([7])],
  ])));
  assert.match(printed, /picked: list \/project-1\/selection-1\/first\.txt \/project-1\/selection-1\/second\.txt/);
  assert.deepEqual(pd.readFile('selection-1/first.txt'), new Uint8Array([42]));
  assert.ok(pd.send('choose-save', 'bang'));
  assert.equal(dialogs[1].mode, 3);
  assert.ok(pd.finishDialog(dialogs[1].id, 'recordings/output.wav'));
  assert.match(printed, /named: symbol \/project-1\/recordings\/output\.wav/);
  assert.ok(pd.fileEntries().folders.includes('recordings'));
  assert.ok(pd.send('choose-open', 'bang'));
  assert.throws(() => pd.finishDialog(dialogs[2].id, { paths: ['../panels.pd'] }), /Invalid project path/);
  assert.ok(pd.finishDialog(dialogs[2].id, { paths: ['media/input.txt', 'selection-1/first.txt'] }));
  assert.match(printed, /picked: list \/project-1\/media\/input\.txt \/project-1\/selection-1\/first\.txt/);
  assert.ok(pd.send('choose-folder', 'bang'));
  assert.throws(() => pd.finishDialog(dialogs[3].id, { paths: ['media/input.txt'] }), /entry is unavailable/);
  assert.ok(pd.finishDialog(dialogs[3].id, { paths: ['media'] }));
  assert.match(printed, /folder: symbol \/project-1\/media\n/);

  const decode = (value) => new TextDecoder().decode(value);
  assert.throws(() => pd.saveAs('blocked.pd', new Map([
    ['blocked.pd/asset.txt', 'asset'],
  ])), /Pd could not save the patch/);
  assert.throws(() => pd.readFile('blocked.pd/asset.txt'));
  const saved = pd.saveAs('recordings/saved copy.pd', new Map([
    ['recordings/settings.json', '{"limit":10}'],
  ]));
  assert.match(saved, /openpanel 1/);
  assert.equal(decode(pd.readFile('recordings/settings.json')), '{"limit":10}');
  const { source: updated } = pd.edit([], 'create', ['obj', 60, 110, 'print saved-copy']);
  assert.match(decode(pd.readFile('recordings/saved copy.pd')), /print saved-copy/);
  assert.doesNotMatch(decode(pd.readFile('panels.pd')), /print saved-copy/);
  assert.equal(decode(pd.readFile('recordings/saved copy.pd')), updated);
  pd.close();
});

test('scalar geometry and numeric editing work on the patch and inside graph-on-parent', async () => {
  const pd = await createPd();
  const name = 'scalar-data.pd';
  pd.open(name, new Map([[name, await readExample(name)]]));
  const layers = [{ path: [], columns: 0 }, { path: [3], columns: 0 }];
  const [root, embedded] = pd.presentation([], layers).map(({ scalars }) => scalars);
  assert.deepEqual(root.shapes[0], {
    kind: 'polygon', points: [68, 200, 113, 135, 158, 200], width: 2,
    smooth: false, fill: '#20ffa0', outline: '#ffffff',
  });
  assert.deepEqual([embedded.x, embedded.y], [280, 112]);
  assert.deepEqual(embedded.shapes[0].points, [316, 212, 361, 155, 406, 212]);
  assert.equal(embedded.shapes.at(-1).text, '23');

  assert.ok(pd.scalarPointer([], [], 0, 113, 135, false, false).handled);
  const drag = pd.scalarPointer([], [], 2, 113, 115, false, false);
  assert.match(drag.source, /BrowserMarker 68 200 -85 12/);
  assert.ok(pd.scalarPointer([], [3], 0, 90, 125, false, false).keyboard);
  pd.scalarPointer([], [3], 2, 90, 125, false, false);
  assert.deepEqual(pd.scalarKey([], [], 55), {});
  const input = pd.scalarKey([], [3], 55);
  assert.match(input.source, /BrowserMarker 36 100 -57 7/);
  pd.close();
  pd.open(name, new Map([[name, input.source]]));
  const [savedRoot, savedGop] = pd.presentation([], layers).map(({ scalars }) => scalars);
  assert.deepEqual(savedRoot.shapes[0].points, [68, 200, 113, 115, 158, 200]);
  assert.equal(savedGop.shapes.at(-1).text, '7');
  const [standalone] = pd.presentation([3], [{ path: [], columns: 0 }]);
  assert.deepEqual([standalone.scalars.x, standalone.scalars.y], [0, 0]);
  assert.equal(standalone.scalars.shapes.at(-1).text, '7');
  pd.close();
});

test('scalar array plots update the rendered trace and persist native point drags', async () => {
  const pd = await createPd();
  const name = 'trace.pd';
  const source = [
    '#N struct Trace float x float y array points float;',
    '#N struct float float y;',
    '#N canvas 0 0 400 300 12;',
    '#N canvas 0 0 300 200 template 0;',
    '#X obj 20 20 struct Trace float x float y array points float;',
    '#X obj 20 70 plot points 900 2 0 0 30;',
    '#X restore 20 20 pd template;',
    '#X scalar Trace 100 150 \\; 0 \\; -14 \\; 10 \\; \\;;',
  ].join('\n') + '\n';
  pd.open(name, new Map([[name, source]]));
  const trace = () => pd.presentation([], [{ path: [], columns: 0 }])[0].scalars.shapes[0];
  assert.deepEqual(trace(), { kind: 'line', points: [100, 150, 130, 136, 160, 160], width: 2, fill: '#ff0000', smooth: false });
  assert.ok(pd.scalarPointer([], [], 0, 130, 136, false, false).handled);
  const drag = pd.scalarPointer([], [], 2, 130, 146, false, false);
  assert.match(drag.source, /Trace 100 150 \\; 0 \\; -4 \\; 10/);
  assert.deepEqual(trace().points, [100, 150, 130, 146, 160, 160]);
  pd.close();
});

test('canvas properties resize a graph, reposition controls, and survive reopening with DSP connections', async () => {
  const pd = await createPd();
  const file = 'graph-on-parent.pd';
  const graph = pd.open(file, new Map([[file, await readExample(file)]]));
  const pitch = graph.nodes.find(({ text }) => text === 'pd pitch').id;
  const array = graph.nodes.find(({ text }) => text === 'graph').id;
  const settings = pd.canvasProperties([pitch]);
  assert.equal(settings.mode, 'graph');
  assert.equal(settings.marginX, 20);
  pd.dsp(true);
  const updated = pd.edit([], 'canvas-properties', [pitch, {
    ...settings, width: 205, height: 120, marginX: 28, marginY: 24, hideLabel: false,
  }]);
  const panel = updated.snapshot.nodes[pitch].panel;
  assert.deepEqual([panel.width, panel.height, panel.label], [205, 120, true]);
  const slider = panel.nodes.find(({ name }) => name === 'hsl');
  assert.deepEqual([slider.x, slider.y], [6, 31]);
  assert.deepEqual(connections(updated.snapshot.cords), connections(graph.cords));
  assert.ok(render(pd, 1).left.some((sample) => Math.abs(sample) > 0.01));

  const axis = pd.canvasProperties([array]);
  assert.throws(() => pd.edit([], 'canvas-properties', [array, { ...axis, y1: 0, y2: 0 }]), /Y range/);
  assert.deepEqual(pd.canvasProperties([array]), axis);
  assert.throws(() => pd.edit([], 'canvas-properties', [array, { ...axis, width: 0 }]), /positive whole/);
  assert.deepEqual(pd.canvasProperties([array]), axis);
  const range = pd.edit([], 'canvas-properties', [array, { ...axis, x1: 20, x2: 8, y1: 0.5, y2: -0.5 }]);
  const [frame] = pd.presentation([], [{ path: [array], columns: 170 }]);
  assert.deepEqual([frame.plots[0].x1, frame.plots[0].x2, frame.plots[0].y1, frame.plots[0].y2], [20, 8, 0.5, -0.5]);
  assert.match(range.source, /#X coords 0 -1 1 1 205 120 1 28 24;/);
  pd.close();
  const reopened = pd.open(file, new Map([[file, range.source]]));
  assert.deepEqual(reopened.nodes[pitch].panel, panel);
  assert.equal(pd.canvasProperties([array]).x2, 8);
  assert.deepEqual(connections(reopened.cords), connections(graph.cords));
  pd.close();
});

test('parent display transitions preserve legacy coordinates and allow editing the active canvas scale', async () => {
  const pd = await createPd();
  const file = 'legacy.pd';
  pd.open(file, new Map([[file, patch([
    '#N canvas 0 0 450 300 (subpatch) 0;',
    '#X array values 8 float 1;',
    '#A 0 0 0 0 0 0 0 0 0;',
    '#X coords 0 1 7 -1 150 90 1;',
    '#X restore 20 20 graph;',
  ])]]));
  const settings = pd.canvasProperties([0]);
  assert.equal(settings.mode, 'legacy');
  const resized = pd.edit([], 'canvas-properties', [0, { ...settings, width: 189 }]);
  assert.match(resized.source, /#X coords 0 1 7 -1 189 90 1;/);
  assert.equal(resized.snapshot.nodes[0].panel.width, 189);
  const plain = pd.edit([0], 'canvas-properties', [null, { mode: 'canvas', xUnit: 0.5, yUnit: 2 }]);
  const scaled = pd.canvasProperties([0]);
  assert.deepEqual([scaled.mode, scaled.xUnit, scaled.yUnit], ['canvas', 0.5, 2]);
  assert.match(plain.source, /#X coords 0 600 0\.5 598 189 90 0;/);
  assert.equal(pd.snapshot().nodes[0].panel, undefined);
  const modern = pd.edit([], 'canvas-properties', [0, { ...settings, mode: 'graph', hideLabel: true }]);
  assert.match(modern.source, /#X coords 0 1 7 -1 150 90 2 0 0;/);
  assert.equal(modern.snapshot.nodes[0].panel.height, 90);
  pd.close();
});

test('properties of an abstraction can be edited when its own file is open', async () => {
  const pd = await createPd();
  const project = new Map([
    ['main.pd', patch(['#X obj 20 20 example-abstraction;'])],
    ['example-abstraction.pd', patch(['#X text 10 10 Label;'])],
  ]);
  pd.open('main.pd', project);
  assert.throws(() => pd.canvasProperties([0]), /Open the abstraction file/);
  assert.throws(() => pd.edit([], 'canvas-properties', [0, {}]), /Open the abstraction file/);
  pd.open('example-abstraction.pd', project);
  const result = pd.edit([], 'canvas-properties', [null, { mode: 'canvas', xUnit: 2, yUnit: -3 }]);
  assert.match(result.source, /#X coords 0 0 2 3 0 0 0;/);
  pd.close();
});

test('graphs expose saved axis marks and refresh when a Pd message changes them', async () => {
  const pd = await createPd();
  const name = 'axes.pd';
  pd.open(name, new Map([[name, patch([
    '#N canvas 0 0 400 300 chart 0;',
    '#X array axis-data 8 float 1;',
    '#A 0 0 0 0 0 0 0 0 0;',
    '#X coords 0 1 7 -1 150 90 1 0 0;',
    '#X xticks 0 1 2;',
    '#X yticks 0 0.25 2;',
    '#X xlabel -1.25 0 2 4 6;',
    '#X ylabel -0.5 -1 0 1;',
    '#X restore 24 24 pd chart;',
  ])]]));
  const axes = () => pd.presentation([], [{ path: [0], columns: 150 }])[0].axes;
  assert.deepEqual(axes().x, {
    from: 0, to: 7, point: 0, step: 1, major: 2, labelPosition: -1.25,
    labels: [0, 2, 4, 6].map((value) => ({ value, text: String(value) })),
  });
  assert.deepEqual(axes().y.labels.map(({ value }) => value), [-1, 0, 1]);
  pd.send('pd-chart', 'xticks', [1, 2, 4]);
  pd.send('pd-chart', 'xlabel', [-1.25, 1, 3, 5]);
  assert.equal(axes().x.point, 1);
  assert.equal(axes().x.major, 4);
  assert.deepEqual(axes().x.labels.map(({ value }) => value), [1, 3, 5]);
  pd.close();
});

test('standard controls replay Pd drawing commands and native input state', async () => {
  const pd = await createPd();
  const file = 'native-controls.pd';
  pd.open(file, new Map([[file, await readExample(file)]]));
  const display = (selected) => pd.presentation([], [{ path: [], columns: 0, selected }])[0];
  const widget = (frame, id) => frame.widgets.find((entry) => entry.id === id);
  const initial = display();
  assert.equal(initial.widgets.length, 9);
  assert.ok(widget(initial, 0).shapes.some(({ kind, fill }) => kind === 'rectangle' && fill === '#e0e8ec'));
  assert.ok(widget(initial, 1).shapes.some(({ kind, fill }) => kind === 'oval' && fill === '#fefefe'));
  assert.ok(widget(initial, 8).shapes.some(({ text }) => text === '-0dB'));
  assert.ok(widget(display(3), 3).shapes.some(({ kind, outline }) => kind === 'rectangle' && outline === '#0000ff'));
  assert.ok(widget(display(), 3).shapes.some(({ kind, outline }) => kind === 'rectangle' && outline === '#000000'));

  assert.ok(pd.widgetEvent([], [], 1, 0, 9, 8, false, false).handled);
  const triggered = display();
  assert.ok(widget(triggered, 1).shapes.some(({ kind, fill }) => kind === 'oval' && fill === '#bf3015'));
  assert.notDeepEqual(widget(triggered, 8).shapes, widget(initial, 8).shapes);

  assert.ok(pd.widgetEvent([], [], 7, 0, 10, 30, false, false).handled);
  assert.equal(new Map(display().values).get(7), 1);
  assert.ok(pd.widgetEvent([], [], 5, 0, 7, 7, false, false).keyboard);
  pd.widgetEvent([], [], 5, 2, 7, 7, false, false);
  pd.widgetEvent([], [], 5, 3, 0, 0, false, false, 55);
  assert.ok(widget(display(), 5).shapes.some(({ text }) => text === '7>'));
  pd.widgetEvent([], [], 5, 3, 0, 0, false, false, 52);
  pd.widgetEvent([], [], 5, 3, 0, 0, false, false, 10);
  assert.equal(new Map(display().values).get(5), 74);
  pd.close();
});

test('embedded controls use the active parent canvas for native slider gestures', async () => {
  const pd = await createPd();
  const file = 'graph-on-parent.pd';
  const graph = pd.open(file, new Map([[file, await readExample(file)]]));
  const panel = graph.nodes.find(({ text }) => text === 'pd pitch');
  const slider = panel.panel.nodes.find(({ name }) => name === 'hsl');
  const layer = [{ path: [panel.id], columns: 0 }];
  const before = pd.presentation([], layer)[0].widgets.find(({ id }) => id === slider.id);
  assert.equal(before.x, panel.x + slider.rect.x);
  assert.equal(before.y, panel.y + slider.rect.y);
  assert.ok(pd.widgetEvent([], [panel.id], slider.id, 0, 40, 9, false, false).handled);
  assert.ok(pd.widgetEvent([], [panel.id], slider.id, 1, 60, 9, false, false).handled);
  assert.ok(pd.widgetEvent([], [panel.id], slider.id, 2, 60, 9, false, false).handled);
  const frame = pd.presentation([], layer)[0];
  assert.ok(new Map(frame.values).get(slider.id) > 110);
  assert.notDeepEqual(frame.widgets.find(({ id }) => id === slider.id).shapes, before.shapes);
  pd.close();
});

test('Pd renders box wrapping, selection, and live message and atom contents', async () => {
  const pd = await createPd();
  const file = 'native-boxes.pd';
  const { nodes } = pd.open(file, new Map([[file, patch([
    '#X text 20 15 A comment that wraps onto another line, f 14;',
    '#X obj 20 90 r update-box;',
    '#X msg 20 125 Original message;',
    '#X floatatom 20 165 5 -100 100 1 Frequency - - 0;',
    '#X obj 20 218 browser-test-unresolved-object;',
    '#X connect 1 0 2 0;',
  ])]]));
  const draw = (options = {}) => pd.presentation([], [{ path: [], columns: 0, ...options }])[0].boxes;
  const get = (boxes, id) => boxes.find((box) => box.id === id);
  const selected = draw({ editing: true, selected: 0 });
  const comment = get(selected, 0).shapes;
  const caption = comment.find(({ kind }) => kind === 'text');
  assert.match(caption.text, /\n/);
  assert.equal(caption.lineHeight, 15);
  assert.equal(caption.fill, '#0000ff');
  assert.ok(comment.some(({ kind }) => kind === 'line'));
  assert.ok(get(draw(), 4).shapes.some(({ dashed }) => dashed));
  assert.ok(get(draw(), 3).shapes.some(({ label, text }) => label && text === 'Frequency'));

  assert.ok(pd.send('update-box', 'set', ['Replacement', 'text']));
  const live = draw({ staticBoxes: false });
  assert.deepEqual(live.map(({ id }) => id), [2, 3]);
  assert.equal(get(live, 2).shapes.find(({ kind }) => kind === 'text').text, 'Replacement text');

  assert.ok(pd.float([], nodes[3].id, 20));
  assert.ok(pd.widgetEvent([], [], 3, 0, 10, 7, true, false).handled);
  assert.ok(pd.widgetEvent([], [], 3, 2, 10, -93, false, false).handled);
  assert.ok(pd.widgetEvent([], [], 3, 3, 0, 0, false, false, 0).handled);
  assert.equal(get(draw({ staticBoxes: false }), 3).shapes.find(({ kind, label }) => kind === 'text' && !label).text, '21');

  assert.ok(pd.click([], 2));
  assert.ok(get(draw({ staticBoxes: false }), 2).shapes.some(({ kind, width }) => kind === 'line' && width === 5));
  render(pd, 100);
  assert.ok(get(draw({ staticBoxes: false }), 2).shapes.some(({ kind, width }) => kind === 'line' && width === 1));
  pd.close();
});

test('each patch window carries its saved geometry and keeps its identity across sibling deletions', async () => {
  const pd = await createPd();
  const file = 'windows.pd';
  const graph = pd.open(file, new Map([[file, patch([
    '#X text 20 20 Remove the box before the subpatch;',
    '#N canvas 245 205 290 220 child 0;',
    '#X msg 30 120 8;',
    '#X restore 42 106 pd child;',
  ])]]));
  assert.deepEqual(graph.geometry, { x: 0, y: 0, width: 400, height: 300 });
  const { canvasId } = graph.nodes[1];
  assert.ok(Number.isInteger(canvasId) && canvasId > 0);
  assert.deepEqual(pd.snapshot([1]).geometry, { x: 245, y: 205, width: 290, height: 220 });

  const { snapshot } = pd.edit([], 'delete', [0]);
  assert.equal(snapshot.nodes[0].canvasId, canvasId);
  assert.equal(pd.snapshot([0]).nodes[0].text, '8');
  pd.close();
});

test('moving or resizing a window survives saving and reopening the Pd file', async () => {
  const pd = await createPd();
  const file = 'window-bounds.pd';
  pd.open(file, new Map([[file, patch([
    '#N canvas 0 0 300 200 child 0;',
    '#X msg 30 120 8;',
    '#X restore 42 106 pd child;',
  ])]]));
  const child = pd.edit([0], 'window-bounds', [132, 88, 345, 253]);
  assert.deepEqual(child.snapshot.geometry, { x: 132, y: 88, width: 345, height: 253 });
  const root = pd.edit([], 'window-bounds', [66, 41, 640, 415]);
  assert.deepEqual(root.snapshot.geometry, { x: 66, y: 41, width: 640, height: 415 });
  assert.throws(() => pd.edit([0], 'window-bounds', [132, 88, 0, 253]), /Invalid Pd window bounds/);
  const reopened = pd.open(file, new Map([[file, root.source]]));
  assert.deepEqual(reopened.geometry, root.snapshot.geometry);
  assert.deepEqual(pd.snapshot([0]).geometry, child.snapshot.geometry);
  assert.equal(pd.snapshot([0]).nodes[0].text, '8');
  pd.close();
});

test('array properties and sample pages use the same array Pd saves', async () => {
  const pd = await createPd();
  const file = 'array-properties.pd';
  pd.open(file, new Map([[file, patch([
    '#N canvas 0 0 240 160 child 0;',
    '#X array samples 1003 float 3;',
    '#A 999 1 2 3 4;',
    '#X coords 0 1 1002 -1 180 80 1 0 0;',
    '#X restore 52 58 graph;',
  ])]]));
  const path = [0];
  const initial = pd.arrayProperties(path, 0, 1000, 1000);
  assert.equal(initial.name, 'samples');
  assert.equal(initial.style, 0);
  assert.equal(initial.saveContents, true);
  assert.ok(initial.id > 0);
  assert.deepEqual([...initial.data], [2, 3, 4]);
  assert.equal(pd.arrayProperties(path, 0, 2000, 1000).offset, 1000);

  assert.throws(() => pd.edit([], 'array-values', [path, 0, 1002, [8, 9]]), /within the array/);
  assert.throws(() => pd.edit([], 'array-values', [path, 0, 1000, [8], 0]), /array has changed/);
  pd.edit([], 'array-values', [path, 0, 1000, [12.5, -3], initial.id]);
  assert.deepEqual([...pd.arrayProperties(path, 0, 1000, 1000).data], [12.5, -3, 4]);
  const settings = { name: '-renamed', length: 1002, style: 2, saveContents: true };
  const { source } = pd.edit([], 'array-properties', [path, 0, settings]);
  const edited = pd.arrayProperties(path, 0, 1000, 1000);
  assert.deepEqual({ name: edited.name, length: edited.length, style: edited.style, saveContents: edited.saveContents }, settings);
  assert.equal(pd.canvasProperties(path).x2, 1001);
  pd.open(file, new Map([[file, source]]));
  const reopened = pd.arrayProperties(path, 0, 1000, 1000);
  assert.deepEqual({ ...reopened, id: edited.id }, edited);
  pd.edit([], 'array-properties', [path, 0, { ...settings, remove: true }]);
  assert.throws(() => pd.arrayProperties(path, 0), /unavailable/);
  pd.close();
});

test('box drafts use Pd layout without committing text, and width edits preserve cords', async () => {
  const pd = await createPd();
  const file = 'first-voice.pd';
  const original = pd.open(file, new Map([[file, await readExample(file)]]));
  const message = original.nodes[1];
  const draft = pd.boxDraft([], { index: message.id, expected: message.objectId, text: '42\n3' });
  assert.equal(draft.height, message.rect.height + message.rect.lineHeight);
  assert.ok(draft.shapes.some(({ kind, text, fill }) => kind === 'text' && text === '42\n3 ' && fill === '#0000ff'));
  assert.deepEqual(pd.snapshot(), original);
  assert.equal(pd.boxDraft([], { index: message.id, expected: 0, text: 'changed' }), undefined);

  const ghost = pd.boxDraft([], { type: 1, text: '' });
  assert.ok(ghost.shapes.some(({ kind, dashed }) => kind === 'line' && dashed));
  const resized = pd.edit([], 'width', [message.id, 7, message.objectId]);
  assert.equal(resized.snapshot.nodes[1].rect.width, 7 * message.rect.characterWidth + 4);
  assert.deepEqual(connections(resized.snapshot.cords), connections(original.cords));
  assert.match(resized.source, /#X msg 48 82 165, f 7;/);

  const created = pd.edit([], 'create', ['obj', 300, 160, 'print inline',
    { index: message.id, expected: message.objectId }]);
  const last = created.snapshot.nodes.at(-1);
  assert.equal(last.text, 'print inline');
  assert.ok(created.snapshot.cords.some(({ from, to }) => from === message.id && to === last.id));
  assert.throws(() => pd.edit([], 'text', [message.id, '42', 0]), /has changed/);
  pd.close();
});
