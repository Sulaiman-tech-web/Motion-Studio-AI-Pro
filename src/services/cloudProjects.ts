import { isValidProject } from '../store/persistence';
import { ProjectState } from '../types';
import { loadMediaBlob, setRemoteMediaLoader } from '../utils/mediaStore';
import { supabase } from './account';

export interface CloudProject {
  id: string;
  name: string;
  updated_at: string;
}

const MEDIA_REF = /idb:([a-z0-9]+)/g;

const client = () => {
  if (!supabase) throw new Error('Accounts are not set up.');
  return supabase;
};

const requireUserId = async () => {
  const { data } = await client().auth.getSession();
  if (!data.session) throw new Error('Sign in first.');
  return data.session.user.id;
};

// Lets a project opened on another device fetch its files
setRemoteMediaLoader(async (id) => {
  const { data, error } = await client().storage.from('media').download(`${await requireUserId()}/${id}`);
  if (error) throw error;
  return data;
});

export const listCloudProjects = async (): Promise<CloudProject[]> => {
  const { data, error } = await client()
    .from('projects')
    .select('id, name, updated_at')
    .order('updated_at', { ascending: false })
    .limit(100);
  if (error) throw new Error('Your projects could not be loaded.');
  return data;
};

// Saves under the project's name, replacing a project that already has it
export const saveCloudProject = async (project: ProjectState) => {
  const userId = await requireUserId();
  const ids = new Set([...JSON.stringify(project).matchAll(MEDIA_REF)].map((match) => match[1]));

  // Media first: a saved project must never point to files that are missing
  for (const id of ids) {
    const blob = await loadMediaBlob(`idb:${id}`);
    const { error } = await client().storage.from('media').upload(`${userId}/${id}`, blob, { contentType: blob.type });
    // A media id never changes its content, so an existing file is already up to date
    if (error && (error as { statusCode?: string }).statusCode !== '409') {
      console.warn('Media upload failed:', error);
      throw new Error(`A media file could not be uploaded: ${error.message}`);
    }
  }

  const { error } = await client()
    .from('projects')
    .upsert(
      { user_id: userId, name: project.name, data: project, updated_at: new Date().toISOString() },
      { onConflict: 'user_id,name' }
    );
  if (error) {
    console.warn('Project save failed:', error);
    throw new Error(error.code === '23514' ? 'The project or its name is too large to save.' : 'The project could not be saved.');
  }
};

export const openCloudProject = async (id: string): Promise<ProjectState> => {
  const { data, error } = await client().from('projects').select('data').eq('id', id).single();
  if (error) throw new Error('The project could not be opened.');
  if (!isValidProject(data.data)) throw new Error('The saved project is damaged.');
  return data.data;
};

// shortcut: media files of deleted projects stay in storage, since other projects may use them; add a cleanup job when storage use matters
export const deleteCloudProject = async (id: string) => {
  const { error } = await client().from('projects').delete().eq('id', id);
  if (error) throw new Error('The project could not be deleted.');
};
