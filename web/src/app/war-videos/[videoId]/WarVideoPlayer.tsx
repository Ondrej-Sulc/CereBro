'use client';

import Image from 'next/image';
import { Play } from 'lucide-react';
import { useState } from 'react';
import { getYoutubeEmbedUrl, getYoutubeVideoId } from '@/lib/youtube';
import { cn } from '@/lib/utils';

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

export default function WarVideoPlayer({ url }: { url: string | null }) {
  const [isPlaying, setIsPlaying] = useState(false);
  const videoId = getYoutubeVideoId(url);
  const embedUrl = getYoutubeEmbedUrl(url);
  if (!videoId || !embedUrl) return null;

  return (
    <div className="relative aspect-video overflow-hidden rounded-xl border border-slate-800/50 bg-black shadow-2xl">
      {isPlaying ? (
        <iframe
          src={embedUrl}
          title="YouTube video player"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
          className="h-full w-full border-0"
        />
      ) : (
        <button
          type="button"
          aria-label="Play video"
          onClick={() => setIsPlaying(true)}
          className="group absolute inset-0 w-full cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-sky-400"
        >
          <VideoThumbnail key={videoId} videoId={videoId} />
          <span className="absolute inset-0 flex items-center justify-center">
            <span className="rounded-full bg-red-600/90 p-4 text-white shadow-lg transition-transform duration-300 group-hover:scale-110">
              <Play aria-hidden="true" className="h-8 w-8 fill-white" />
            </span>
          </span>
        </button>
      )}
    </div>
  );
}
