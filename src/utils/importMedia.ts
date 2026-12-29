import { Layer, ProjectState } from '../types';
import { generateId } from './animation';
import { saveMediaFile } from './mediaStore';

// Largest size that keeps the media's aspect ratio inside the composition
export const fitMediaSize = (resolution: ProjectState['resolution'], mediaW: number, mediaH: number, maxW: number, maxH: number) => {
  const fit = Math.min((resolution.w * maxW) / mediaW, (resolution.h * maxH) / mediaH);
  return { width: Math.round(mediaW * fit), height: Math.round(mediaH * fit) };
};

const readImageSize = async (file: File) => {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return { w: img.naturalWidth, h: img.naturalHeight };
  } finally {
    URL.revokeObjectURL(url);
  }
};

// Uses the export decoder, so whatever can be uploaded can also be exported
const readTimedMedia = async (file: File, type: 'video' | 'audio') => {
  const { ALL_FORMATS, BlobSource, Input } = await import('mediabunny');
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  const track = type === 'video' ? await input.getPrimaryVideoTrack() : await input.getPrimaryAudioTrack();
  if (!track || !(await track.canDecode())) throw new Error('codec not supported');
  const audio = await input.getPrimaryAudioTrack();
  if (audio && !(await audio.canDecode())) throw new Error('audio codec not supported');
  return {
    duration: await input.computeDuration(),
    w: track.isVideoTrack() ? track.displayWidth : 1,
    h: track.isVideoTrack() ? track.displayHeight : 1
  };
};

export const createMediaLayer = async (file: File, project: ProjectState, startTime: number): Promise<Layer> => {
  const type = (['image', 'video', 'audio'] as const).find((t) => file.type.startsWith(`${t}/`));
  if (!type) throw new Error(`"${file.name}" is not an image, video or audio file.`);

  let media: { w: number; h: number; duration?: number };
  try {
    media = type === 'image' ? await readImageSize(file) : await readTimedMedia(file, type);
    if (!media.w || !media.h || media.duration === 0) throw new Error('empty media');
  } catch (err) {
    console.warn('Media import failed:', err);
    throw new Error(`This browser cannot read "${file.name}".`);
  }

  let mediaUrl: string;
  try {
    mediaUrl = await saveMediaFile(file);
  } catch (err) {
    console.warn('Media storage failed:', err);
    throw new Error(`"${file.name}" could not be stored. The browser storage may be full.`);
  }
  // Ask the browser not to evict uploads under storage pressure
  void navigator.storage?.persist?.().catch(() => {});

  return {
    id: `${type}_${generateId()}`,
    name: file.name,
    type,
    mediaUrl,
    baseProps: {
      x: project.resolution.w / 2,
      y: project.resolution.h / 2,
      ...fitMediaSize(project.resolution, media.w, media.h, 1, 1),
      fill: 'transparent',
      opacity: 1,
      rotation: 0,
      scale: 1,
      ...(type !== 'image' && { startTime, mediaDuration: media.duration, volume: 1 })
    },
    effects: { blur: 0, shadow: 0, glow: 0 },
    animations: {},
    provenance: 'native'
  };
};
