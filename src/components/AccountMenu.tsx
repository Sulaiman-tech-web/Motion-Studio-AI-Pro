import React, { useEffect, useState } from 'react';
import { CloudUpload, FolderOpen, LogOut, Trash2, User, X } from 'lucide-react';
import { EditorAction, ProjectState } from '../types';
import { refreshCredits, setAccountPanel, supabase, useAccount } from '../services/account';
import {
  CloudProject,
  deleteCloudProject,
  listCloudProjects,
  openCloudProject,
  saveCloudProject
} from '../services/cloudProjects';

interface AccountMenuProps {
  project: ProjectState;
  dispatch: React.Dispatch<EditorAction>;
}

const SignInForm: React.FC = () => {
  const [email, setEmail] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSending(true);
    setMessage(null);
    const { error } = await supabase!.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: window.location.origin }
    });
    setIsSending(false);
    setMessage(
      error
        ? { text: error.message || 'The sign-in email could not be sent.', isError: true }
        : { text: `Open the link we sent to ${email}.`, isError: false }
    );
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-2.5">
      <p className="text-neutral-400">Sign in to use AI tools and save projects to your account.</p>
      <label className="flex flex-col gap-1 text-neutral-400">
        Email
        <input
          type="email"
          required
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="bg-neutral-950 border border-neutral-700 rounded px-2.5 py-2 text-white outline-none focus:border-blue-500"
        />
      </label>
      <button
        type="submit"
        disabled={isSending}
        className="bg-blue-600 hover:bg-blue-500 text-white font-bold py-2 rounded transition disabled:opacity-50"
      >
        {isSending ? 'Sending...' : 'Email me a sign-in link'}
      </button>
      {message && (
        <p role={message.isError ? 'alert' : 'status'} className={message.isError ? 'text-rose-300' : 'text-emerald-300'}>
          {message.text}
        </p>
      )}
    </form>
  );
};

const CloudProjects: React.FC<AccountMenuProps> = ({ project, dispatch }) => {
  const [projects, setProjects] = useState<CloudProject[] | null>(null);
  // Name this tab last saved or opened: only replacing a different project needs a confirmation
  const [currentName, setCurrentName] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);

  const run = async (action: () => Promise<string | void>) => {
    setIsBusy(true);
    setMessage(null);
    try {
      const text = await action();
      if (text) setMessage({ text, isError: false });
    } catch (err: any) {
      setMessage({ text: err.message, isError: true });
    } finally {
      setIsBusy(false);
    }
  };

  useEffect(() => {
    void refreshCredits();
    void run(async () => setProjects(await listCloudProjects()));
  }, []);

  const handleSave = () =>
    run(async () => {
      const latest = await listCloudProjects();
      setProjects(latest);
      const isTaken = latest.some((p) => p.name === project.name);
      if (isTaken && project.name !== currentName && !confirm(`Replace the saved project "${project.name}"?`)) return;
      await saveCloudProject(project);
      setCurrentName(project.name);
      setProjects(await listCloudProjects());
      return 'Project saved.';
    });

  const handleOpen = (item: CloudProject) => {
    if (!confirm(`Open "${item.name}"? Unsaved changes in the current project are replaced.`)) return;
    void run(async () => {
      dispatch({ type: 'LOAD_PROJECT', payload: await openCloudProject(item.id) });
      setCurrentName(item.name);
    });
  };

  const handleDelete = (item: CloudProject) => {
    if (!confirm(`Delete "${item.name}" from your account? This cannot be undone.`)) return;
    void run(async () => {
      await deleteCloudProject(item.id);
      setProjects(await listCloudProjects());
    });
  };

  return (
    <div className="flex flex-col gap-2.5">
      <button
        onClick={handleSave}
        disabled={isBusy}
        className="bg-blue-600 hover:bg-blue-500 text-white font-bold py-2 rounded transition disabled:opacity-50 flex items-center justify-center gap-2"
      >
        <CloudUpload size={14} />
        <span className="truncate max-w-[200px]">{isBusy ? 'Working...' : `Save "${project.name}"`}</span>
      </button>
      {message && (
        <p role={message.isError ? 'alert' : 'status'} className={message.isError ? 'text-rose-300' : 'text-emerald-300'}>
          {message.text}
        </p>
      )}
      <div className="max-h-56 overflow-y-auto flex flex-col">
        {projects?.length === 0 && <p className="text-neutral-500">No saved projects yet.</p>}
        {projects?.map((item) => (
          <div key={item.id} className="flex items-center gap-1 border-t border-neutral-800 py-1">
            <button
              onClick={() => handleOpen(item)}
              disabled={isBusy}
              className="flex-1 min-w-0 flex items-center gap-2 text-left text-neutral-200 hover:text-white py-1 disabled:opacity-50"
            >
              <FolderOpen size={13} className="text-blue-400 shrink-0" />
              <span className="truncate">{item.name}</span>
              <span className="ml-auto text-[10px] text-neutral-500">{new Date(item.updated_at).toLocaleDateString()}</span>
            </button>
            <button
              onClick={() => handleDelete(item)}
              disabled={isBusy}
              title={`Delete ${item.name}`}
              className="p-1.5 text-neutral-500 hover:text-rose-400 disabled:opacity-50"
            >
              <Trash2 size={13} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};

export const AccountMenu: React.FC<AccountMenuProps> = ({ project, dispatch }) => {
  const { user, credits, isPanelOpen } = useAccount();
  if (!supabase) return null;

  return (
    <div className="relative">
      <button
        id="btn-account"
        onClick={() => setAccountPanel(!isPanelOpen)}
        title={user ? `Account: ${user.email}` : 'Sign in'}
        aria-expanded={isPanelOpen}
        className={`p-1.5 rounded-md border transition ${
          user ? 'bg-blue-600/20 text-blue-300 border-blue-500/40' : 'bg-neutral-900 text-neutral-300 border-neutral-800 hover:text-white'
        }`}
      >
        <User size={14} />
      </button>

      {isPanelOpen && (
        <div
          id="account-panel"
          className="fixed top-14 right-2 z-50 w-80 max-w-[calc(100vw-1rem)] bg-neutral-900 border border-neutral-800 rounded-lg shadow-2xl p-3.5 flex flex-col gap-3 text-xs whitespace-normal"
        >
          <div className="flex items-center gap-2">
            <span className="font-bold text-white truncate">{user ? user.email : 'Sign in'}</span>
            {user && <span className="ml-auto shrink-0 font-mono text-amber-300">{credits ?? '...'} credits</span>}
            <button
              onClick={() => setAccountPanel(false)}
              title="Close"
              className={`shrink-0 text-neutral-500 hover:text-white ${user ? '' : 'ml-auto'}`}
            >
              <X size={14} />
            </button>
          </div>
          {user ? (
            <>
              <CloudProjects key={user.id} project={project} dispatch={dispatch} />
              <button
                onClick={() => supabase!.auth.signOut({ scope: 'local' })}
                className="flex items-center gap-2 text-neutral-400 hover:text-white border-t border-neutral-800 pt-2.5"
              >
                <LogOut size={13} /> Sign out
              </button>
            </>
          ) : (
            <SignInForm />
          )}
        </div>
      )}
    </div>
  );
};
