import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { initialProjectState, initialState } from './initialState';
import { isValidProject, loadInitialState, saveProject } from './persistence';

const store = new Map<string, string>();
beforeEach(() => store.clear());
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v)
  }
});

test('a saved project is restored, without undo history', () => {
  saveProject({ ...initialProjectState, name: 'Edited' });
  const state = loadInitialState();
  assert.equal(state.present.project.name, 'Edited');
  assert.equal(state.past.length, 0);
});

test('missing, corrupt or malformed autosaves fall back to the default project', () => {
  assert.equal(loadInitialState(), initialState);
  for (const bad of ['{oops', '{}', '{"layers":[],"resolution":{}}']) {
    store.set('motion_studio_v4_autosave', bad);
    assert.equal(loadInitialState(), initialState);
  }
});

test('a layer without the fields the canvas reads is rejected', () => {
  assert.ok(isValidProject(initialProjectState));
  assert.ok(!isValidProject({ ...initialProjectState, layers: [{ id: 'a', name: 'a' }] }));
});
