'use client';

import Image from 'next/image';
import { Play } from 'lucide-react';
import { useState } from 'react';
import { getYoutubeEmbedUrl, getYoutubeVideoId } from '@/lib/youtube';
import { cn } from '@/lib/utils';
import styles from "../videos.module.css";

function VideoThumbnail({ videoId }: { videoId: string }) {
  const thumbnails = [
    `https://img.youtube.com/vi/${videoId}/maxresdefault.jpg`,
    `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
    `https://img.youtube.com/vi/${videoId}/mqdefault.jpg`,
    '/CereBro_logo_512.png',
  ];
  const [attempt, setAttempt] = useState(0);

  return (
    <Image
      src={thumbnails[attempt]}
      alt=""
      fill
      className={cn(
        'object-cover opacity-80 transition-opacity duration-300 group-hover:opacity-100',
        attempt === thumbnails.length - 1 && 'bg-slate-900 p-8 object-contain',
      )}
      priority
      unoptimized
      onError={() => setAttempt(current => Math.min(current + 1, thumbnails.length - 1))}
    />
  );
}

export default function WarVideoPlayer({ url, startSeconds, autoPlay = false }: {
  url: string | null;
  startSeconds?: number;
  autoPlay?: boolean;
}) {
  const [playing, setPlaying] = useState(autoPlay);
  const videoId = getYoutubeVideoId(url);
  const embedUrl = getYoutubeEmbedUrl(url, startSeconds);
  if (!videoId || !embedUrl) {
    return <p className={styles.unavailable}>This video can’t be played here.</p>;
  }

  return (
    <div className={styles.player}>
      {playing ? (
        <iframe
          src={embedUrl}
          title="YouTube video player"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
        />
      ) : (
        <button type="button" aria-label="Play video" onClick={() => setPlaying(true)}>
          <VideoThumbnail key={videoId} videoId={videoId} />
          <span><Play aria-hidden="true" size={28} fill="currentColor" /></span>
        </button>
      )}
    </div>
  );
}
