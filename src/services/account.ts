/// <reference types="vite/client" />
import { useSyncExternalStore } from 'react';
import { createClient, User } from '@supabase/supabase-js';

const url: string | undefined = import.meta.env.VITE_SUPABASE_URL;
const key: string | undefined = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

// Null when the app is built without accounts: the editor still works, AI and cloud projects do not
export const supabase = url && key ? createClient(url, key) : null;

interface AccountState {
  user: User | null;
  credits: number | null;
  isPanelOpen: boolean;
}

let state: AccountState = { user: null, credits: null, isPanelOpen: false };
const listeners = new Set<() => void>();
const setState = (updates: Partial<AccountState>) => {
  state = { ...state, ...updates };
  listeners.forEach((listener) => listener());
};

export const useAccount = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state
  );

export const setAccountPanel = (isPanelOpen: boolean) => setState({ isPanelOpen });

export const refreshCredits = async () => {
  if (!supabase || !state.user) return;
  const { data, error } = await supabase.from('profiles').select('credits').maybeSingle();
  if (error) console.warn('Credits could not be loaded:', error);
  else setState({ credits: data?.credits ?? 0 });
};

supabase?.auth.onAuthStateChange((_event, session) => {
  const isNewUser = session?.user.id !== state.user?.id;
  setState({ user: session?.user ?? null, ...(isNewUser && { credits: null }) });
  // Calling Supabase inside this callback would deadlock its auth lock
  if (isNewUser) setTimeout(refreshCredits, 0);
});

export const getAccessToken = async (): Promise<string> => {
  const session = supabase && (await supabase.auth.getSession()).data.session;
  if (!session) {
    setAccountPanel(true);
    throw new Error('Sign in to use AI tools.');
  }
  return session.access_token;
};
