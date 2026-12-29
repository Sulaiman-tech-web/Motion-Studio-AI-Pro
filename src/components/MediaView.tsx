import React, { useEffect, useRef, useState } from 'react';
import { Layer } from '../types';
import { getMediaTime } from '../utils/animation';
import { resolveMediaUrl } from '../utils/mediaStore';

const useMediaUrl = (mediaUrl: string) => {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    resolveMediaUrl(mediaUrl).then(
      (url) => !cancelled && setSrc(url),
      () => !cancelled && setFailed(true)
    );
    return () => {
      cancelled = true;
    };
  }, [mediaUrl]);

  return { src, failed, setFailed };
};

export const MediaImage: React.FC<{ mediaUrl: string; alt: string; className?: string }> = ({ mediaUrl, alt, className }) => {
  const { src, failed } = useMediaUrl(mediaUrl);
  if (failed) return <span className="text-[10px] text-rose-300 p-2">Media not found</span>;
  return src ? <img src={src} alt={alt} className={className} /> : null;
};

export const MediaAudio: React.FC<{ mediaUrl: string }> = ({ mediaUrl }) => {
  const { src, failed } = useMediaUrl(mediaUrl);
  if (failed) return <span className="text-[10px] text-rose-300 p-2">Media not found</span>;
  return src ? <audio src={src} controls className="w-full h-9" /> : null;
};

interface MediaViewProps {
  layer: Layer;
  time: number;
  isPlaying: boolean;
}

// Preview of an image, video or audio layer; video and audio follow the playhead
export const MediaView: React.FC<MediaViewProps> = ({ layer, time, isPlaying }) => {
  const mediaRef = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const { src, failed, setFailed } = useMediaUrl(layer.mediaUrl!);

  const mediaTime = getMediaTime(layer, time);
  const volume = layer.baseProps.volume ?? 1;

  useEffect(() => {
    const el = mediaRef.current;
    if (!el || !src) return;
    el.volume = volume;
    if (mediaTime === null) {
      el.pause();
      return;
    }
    // While playing, only correct real drift: seeking on every frame would stutter
    if (Math.abs(el.currentTime - mediaTime) > (isPlaying ? 0.25 : 0.01)) el.currentTime = mediaTime;
    if (isPlaying && el.paused) el.play().catch(() => {});
    if (!isPlaying) el.pause();
  }, [src, mediaTime, isPlaying, volume]);

  if (failed) {
    return layer.type === 'audio' ? null : (
      <div className="w-full h-full flex items-center justify-center bg-rose-950/60 text-rose-300 text-xs p-2 text-center">
        Media not found: {layer.name}
      </div>
    );
  }
  if (!src) return null;
  if (layer.type === 'audio') return <audio ref={mediaRef} src={src} preload="auto" />;
  if (layer.type === 'video') {
    return (
      <video
        ref={mediaRef}
        src={src}
        preload="auto"
        playsInline
        className="w-full h-full object-cover"
        style={{ visibility: mediaTime === null ? 'hidden' : 'visible' }}
      />
    );
  }
  return (
    <img src={src} alt={layer.name} draggable={false} onError={() => setFailed(true)} className="w-full h-full object-cover" />
  );
};
