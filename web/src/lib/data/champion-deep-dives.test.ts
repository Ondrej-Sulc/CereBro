import { expect, it } from "vitest"
import snapshot from "@cerebro/core/data/game-ascension/catalog.json"
import { championDeepDives, getChampionDeepDives } from "./champion-deep-dives"

it("binds every upload to collectible game IDs and keeps the newest guide first", () => {
  const playable = new Set(snapshot.blueprints.filter(row => row.userCollection).map(row => row.gameId))
  const uploads = new Set<string>()
  for (const [gameId, videos] of Object.entries(championDeepDives)) {
    expect(playable.has(gameId), gameId).toBe(true)
    expect(getChampionDeepDives({ gameId, isPlayable: true })).toEqual(videos)
    expect(getChampionDeepDives({ gameId, isPlayable: false })).toEqual([])
    expect(videos.length).toBeGreaterThan(0)
    expect(new Set(videos.map(v => v.videoId)).size).toBe(videos.length)
    for (const [i, video] of videos.entries()) {
      expect(video.videoId).toMatch(/^[a-zA-Z0-9_-]{11}$/)
      expect(new Date(video.publishedOn).toISOString().slice(0, 10)).toBe(video.publishedOn)
      if (i) expect(video.publishedOn <= videos[i - 1].publishedOn).toBe(true)
      if (uploads.has(video.videoId)) expect(video.topic).toBeTruthy()
      uploads.add(video.videoId)
    }
  }
  expect(uploads.size).toBeGreaterThanOrEqual(160)
})

it("keeps variant-specific and shared uploads off similar champions", () => {
  const ids = (gameId: string) => getChampionDeepDives({ gameId, isPlayable: true }).map(video => video.videoId)
  expect(ids("cyclops_90s")).toEqual(["J-sgaQG0-IQ"])
  expect(ids("cyclops")).toEqual([])
  expect(ids("blackwidow_movie")).toEqual(["THE9u6CG3ME"])
  expect(ids("blackwidow")).toEqual([])
  expect(ids("doctordoom")).toEqual(["D76UDoWYo5g"])
  expect(ids("doctordoom_doomsday")).toEqual(["9MsiLRYb-C8"])
  expect(ids("humantorch_victorious")).toEqual([])
  expect(ids("constructor")).toEqual([])
})
