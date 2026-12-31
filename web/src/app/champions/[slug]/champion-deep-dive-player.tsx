"use client"

import { useLayoutEffect, useRef, useState } from "react"
import { Play, X } from "lucide-react"
import { scrollToChampionSection } from "@/lib/champion-page-navigation"
import type { ChampionDeepDive } from "@/lib/data/champion-deep-dives"
import styles from "./champion-dossier.module.css"

const publicationDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })

export function ChampionDeepDivePlayer({ championName, deepDives, onClose }: {
  championName: string
  deepDives: readonly ChampionDeepDive[]
  onClose: () => void
}) {
  const playerRef = useRef<HTMLElement>(null)
  const [selectedId, setSelectedId] = useState(deepDives[0].videoId)
  const { videoId, publishedOn, topic } = deepDives.find(dive => dive.videoId === selectedId) ?? deepDives[0]
  const date = publicationDate.format(new Date(publishedOn))

  useLayoutEffect(() => {
    const player = playerRef.current
    const layout = player?.parentElement
    if (!player || !layout) return
    const measure = () => layout.style.setProperty("--deep-dive-height", `${player.getBoundingClientRect().height}px`)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(player)
    scrollToChampionSection(player, true)
    return () => {
      observer.disconnect()
      layout.style.removeProperty("--deep-dive-height")
    }
  }, [])

  return (
    <aside id="champion-deep-dive" ref={playerRef} className={styles.deepDivePlayer}
      aria-label={`Deep Dive for ${championName}`} tabIndex={-1}>
      <div className={styles.deepDiveHeader}>
        <div className={styles.deepDiveTitle}>
          <h2>{topic ? "Shared" : "Official"} Deep Dive</h2>
          <p>{topic ?? championName}<span> · <time dateTime={publishedOn}>{date}</time></span></p>
        </div>
        {deepDives.length > 1 && <div role="group" aria-label="Deep Dive releases" className={styles.deepDiveReleases}>
          {deepDives.map(dive => (
            <button type="button" key={dive.videoId} aria-pressed={dive.videoId === videoId}
              aria-label={`Deep Dive from ${publicationDate.format(new Date(dive.publishedOn))}`}
              onClick={() => setSelectedId(dive.videoId)}>
              {dive.videoId === videoId && <Play aria-hidden size={10} fill="currentColor" />}
              {dive.publishedOn.slice(0, 4)}
            </button>
          ))}
        </div>}
        <button type="button" aria-label="Close Deep Dive" className={styles.deepDiveClose} onClick={onClose}>
          <X size={18} aria-hidden />
        </button>
      </div>
      <iframe
        key={videoId}
        title={`${topic ?? championName} Deep Dive · ${date}`}
        src={`https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&playsinline=1&rel=0`}
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
        referrerPolicy="strict-origin-when-cross-origin"
        allowFullScreen
      />
    </aside>
  )
}
