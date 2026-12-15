import assert from 'node:assert/strict';
import test from 'node:test';
import { dataLibraryEnabled } from '../web/pd-edition.mjs';
import { createPd } from '../web/pd-engine.mjs';

test('the engine registers data objects only in the data library edition', async () => {
  let log = '';
  const pd = await createPd({ print: (message) => { log += message; } });
  try {
    const patch = [
      '#N canvas 0 0 400 300 12;',
      '#X obj 30 30 osc~ 220;',
      '#X obj 30 65 data/value null;',
      '',
    ].join('\n');
    pd.open('main.pd', new Map([['main.pd', patch]]));
    assert.equal(log.includes("couldn't create"), !dataLibraryEnabled);
  } finally {
    pd.close();
  }
});
