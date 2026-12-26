import { useId } from "react";

export function SupporterCrest() {
  const gold = useId();
  return (
    <svg viewBox="0 0 170 150" fill="none" aria-hidden="true" className="pointer-events-none absolute -right-3 top-1/2 h-28 -translate-y-1/2 min-[360px]:h-36 sm:right-0 sm:h-44">
      <defs>
        <linearGradient id={gold} x1="58" y1="49" x2="105" y2="100" gradientUnits="userSpaceOnUse">
          <stop stopColor="#fffcce" /><stop offset=".48" stopColor="#ffd576" /><stop offset="1" stopColor="#cc7e2e" />
        </linearGradient>
      </defs>
      <g stroke="#ffcd75" strokeWidth=".8">
        <circle cx="85" cy="75" r="67" opacity=".12" />
        <circle cx="85" cy="75" r="55" opacity=".28" strokeDasharray="1 5" />
        <path d="M47 98a44 44 0 0 1 61-61M123 52a44 44 0 0 1-61 61" opacity=".46" />
        <ellipse cx="85" cy="75" rx="82" ry="25" transform="rotate(-28 85 75)" opacity=".26" />
      </g>
      <g fill="#ffe5a7">
        <path d="m122 27 1.7 5.3L129 34l-5.3 1.7L122 41l-1.7-5.3L115 34l5.3-1.7zM39 96l1.2 3.8L44 101l-3.8 1.2L39 106l-1.2-3.8L34 101l3.8-1.2z" />
        <circle cx="50" cy="40" r="1.5" /><circle cx="130" cy="94" r="1.8" />
      </g>
      <path d="M55 60 72 71 85 50 98 71 115 60 107 90H63Z" fill={`url(#${gold})`} />
      <path d="m55 60 17 11-9 19zm60 0L98 71l9 19z" fill="#edaa46" />
      <path d="m72 71 13-21v40z" fill="#fff1b7" />
      <path d="M63 90h44L98 71 85 90 72 71Z" fill="#c78530" />
      <path d="m85 69 5 7-5 7-5-7z" fill="#493249" stroke="#fff1b7" />
      <path d="M64 94h42l-2 5H66z" fill={`url(#${gold})`} />
    </svg>
  );
}
