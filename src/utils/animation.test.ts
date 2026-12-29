import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Layer } from '../types';
import { getMediaTime } from './animation';

test('media plays only between its start time and its end', () => {
  const layer = { baseProps: { startTime: 2, mediaDuration: 3 } } as Layer;
  assert.equal(getMediaTime(layer, 1.99), null);
  assert.equal(getMediaTime(layer, 2), 0);
  assert.equal(getMediaTime(layer, 4.5), 2.5);
  assert.equal(getMediaTime(layer, 5), null);
});
