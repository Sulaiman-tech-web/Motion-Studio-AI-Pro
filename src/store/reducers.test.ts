import assert from 'node:assert/strict';
import { test } from 'node:test';
import { initialState } from './initialState';
import { historyReducer } from './reducers';

test('editing a layer text or name changes the layer, adds no keyframes and can be undone', () => {
  const layer = initialState.present.project.layers.find((l) => l.type === 'text')!;
  const read = (state: typeof initialState) => state.present.project.layers.find((l) => l.id === layer.id)!;

  for (const prop of ['text', 'name'] as const) {
    const edited = historyReducer(initialState, {
      type: 'COMMIT_PROPERTY',
      payload: { id: layer.id, prop, value: 'New', time: 0, isAutoKeyframe: true }
    });
    assert.equal(read(edited)[prop], 'New');
    assert.deepEqual(read(edited).animations, layer.animations);
    assert.equal(read(historyReducer(edited, { type: 'UNDO' }))[prop], layer[prop]);
  }
});
