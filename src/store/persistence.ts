import { AppState, ProjectState } from '../types';
import { initialState } from './initialState';
import { editorReducer } from './reducers';

const AUTOSAVE_KEY = 'motion_studio_v4_autosave';

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const isPositive = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;

// Autosaved and imported projects are untrusted: a malformed one would crash the editor on every load.
export const isValidProject = (value: unknown): value is ProjectState =>
  isObject(value) &&
  typeof value.name === 'string' &&
  isPositive(value.duration) &&
  isPositive(value.fps) &&
  isObject(value.resolution) &&
  isPositive(value.resolution.w) &&
  isPositive(value.resolution.h) &&
  Array.isArray(value.layers) &&
  value.layers.every(
    (l) =>
      isObject(l) &&
      typeof l.id === 'string' &&
      typeof l.name === 'string' &&
      isObject(l.baseProps) &&
      isObject(l.effects) &&
      isObject(l.animations) &&
      Object.values(l.animations).every(Array.isArray)
  );

export const saveProject = (project: ProjectState) => {
  try {
    localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(project));
  } catch (err) {
    console.warn('Autosave failed, latest changes are not stored:', err);
  }
};

export const loadInitialState = (): AppState => {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(AUTOSAVE_KEY) ?? 'null');
    if (isValidProject(saved)) {
      return {
        ...initialState,
        present: editorReducer(initialState.present, { type: 'LOAD_PROJECT', payload: saved })
      };
    }
  } catch (err) {
    console.warn('Autosave could not be restored:', err);
  }
  return initialState;
};
