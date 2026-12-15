'use client';

import Image from 'next/image';
import { Play } from 'lucide-react';
import { useState } from 'react';
import { getYoutubeEmbedUrl, getYoutubeVideoId } from '@/lib/youtube';
import { cn } from '@/lib/utils';
import { formatFightTime } from '@/lib/war-video-time';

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

type Chapter = { id: string; node: number; defender?: string; startSeconds: number };

export default function WarVideoPlayer({ url, chapters = [], initialFightId }: {
  url: string | null; chapters?: Chapter[]; initialFightId?: string;
}) {
  const [play, setPlay] = useState({ fight: initialFightId, attempt: 0 });
  const chapter = chapters.find(item => item.id === play.fight);
  const videoId = getYoutubeVideoId(url);
  const embedUrl = getYoutubeEmbedUrl(url, chapter?.startSeconds);
  if (!videoId || !embedUrl) return null;

  return (
    <>
    <div className="relative aspect-video overflow-hidden rounded-xl border border-slate-800/50 bg-black shadow-2xl">
      {play.attempt ? (
        <iframe
          key={play.attempt}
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
          onClick={() => setPlay({ ...play, attempt: 1 })}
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
    {!!chapters.length && <nav aria-label="Fight timestamps" className="flex flex-wrap gap-2">
      {chapters.map(item => (
        <button key={item.id} type="button" aria-pressed={item === chapter}
          onClick={() => setPlay({ fight: item.id, attempt: play.attempt + 1 })}
          className="flex min-h-11 items-center gap-2 rounded-lg border border-slate-600 bg-slate-900 px-3 text-sm text-slate-100 hover:border-sky-400 aria-pressed:border-sky-300 aria-pressed:bg-sky-950">
          <Play size={14} aria-hidden="true" />
          <span>Node {item.node}{item.defender && ` · ${item.defender}`}</span>
          <strong className="text-sky-300 tabular-nums">{formatFightTime(item.startSeconds)}</strong>
        </button>
      ))}
    </nav>}
    </>
  );
}
