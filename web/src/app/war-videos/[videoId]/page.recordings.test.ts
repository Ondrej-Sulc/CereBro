import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ video: vi.fn(), fights: vi.fn(), firstFight: vi.fn(), viewer: vi.fn(), notFound: vi.fn() }));
vi.mock('@cerebro/core/services/prismaService', () => ({
  prisma: {
    warVideo: { findUnique: mocks.video },
    warFight: { findMany: mocks.fights, findFirst: mocks.firstFight },
  },
}));
vi.mock('@/lib/auth-helpers', () => ({ getUserPlayerWithAlliance: mocks.viewer }));
vi.mock('@/lib/war-video-edit-auth', () => ({ getWarVideoEditAccess: async () => ({ canEdit: false, isAdmin: false, playerIds: [] }) }));
vi.mock('next/navigation', () => ({ notFound: mocks.notFound }));
vi.mock('./WarVideoDisplay', () => ({ default: () => null }));
import WarVideoPage, { generateMetadata } from './page';

const published = { id: 'public', url: 'https://example.com/public', description: 'Public recording', visibility: 'public', status: 'PUBLISHED', submittedById: 'owner' };
const hidden = { id: 'alliance-video', url: 'https://youtu.be/dQw4w9WgXcQ?t=30s', description: 'Alliance description', visibility: 'alliance', status: 'PUBLISHED', submittedById: 'owner' };
const submittedBy = { id: 'owner', ingameName: 'Private uploader' };
const war = { allianceId: 'alliance', warTier: null, enemyAlliance: 'Private opponent' };

describe('fight recording playback', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('React', React);
    mocks.notFound.mockImplementation(() => { throw new Error('Not found'); });
    mocks.video.mockResolvedValue({ ...published, submittedBy });
    mocks.viewer.mockResolvedValue(null);
    mocks.fights.mockResolvedValue([{
      id: 'fight', playerId: 'owner', videoId: published.id, video: published,
      war,
      recordings: [{ position: 0, video: published, startSeconds: 0 }, { position: 1, video: hidden, startSeconds: 812 }],
    }]);
  });

  it('selects chapters only for this recording and linked fight', async () => {
    const open = (fight: string) => WarVideoPage({ params: Promise.resolve({ videoId: 'public' }), searchParams: Promise.resolve({ fight }) });
    const element = await open('fight');
    expect(element.props.initialFightId).toBe('fight');
    expect(element.props.warVideo.fights[0].startSeconds).toBe(0);
    expect((await open('unrelated')).props.initialFightId).toBeUndefined();
  });

  it('sends only visible recording metadata to the client player', async () => {
    const element = await WarVideoPage({ params: Promise.resolve({ videoId: 'public' }) });
    const payload = element.props.warVideo;
    expect(payload.fights[0].videos).toEqual([{ id: 'public', description: 'Public recording' }]);
    expect(payload.fights[0].recordings).toBeUndefined();
    expect(payload.fights[0].video).toBeUndefined();
    expect(JSON.stringify(payload)).not.toContain(hidden.url);
    expect(JSON.stringify(payload)).not.toContain(hidden.description);
  });

  it.each([
    { viewerType: 'signed-out viewer', viewer: null },
    { viewerType: 'player from another alliance', viewer: { id: 'visitor', allianceId: 'other' } },
  ])('shows only the linked video to a $viewerType', async ({ viewer }) => {
    mocks.video.mockResolvedValue({ ...hidden, submittedBy });
    mocks.viewer.mockResolvedValue(viewer);
    mocks.fights.mockResolvedValue([]);

    const element = await WarVideoPage({ params: Promise.resolve({ videoId: hidden.id }) });
    const html = renderToStaticMarkup(element);
    expect(html).toContain('Play video');
    expect(html).toContain(hidden.url);
    expect(html).not.toContain(hidden.description);
    expect(html).not.toContain(submittedBy.ingameName);
    expect(html).not.toContain(war.enemyAlliance);
    expect(html).not.toContain(published.url);
    if (viewer) {
      expect(mocks.fights).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({ war: { allianceId: viewer.allianceId } }),
      }));
    } else {
      expect(mocks.fights).not.toHaveBeenCalled();
    }
  });

  it('keeps the full fight view for an active alliance member', async () => {
    mocks.video.mockResolvedValue({ ...hidden, submittedBy });
    mocks.viewer.mockResolvedValue({ id: 'member', allianceId: 'alliance' });
    const element = await WarVideoPage({ params: Promise.resolve({ videoId: hidden.id }) });
    expect(element.props.warVideo.fights[0].videos).toContainEqual({ id: hidden.id, description: hidden.description });
  });

  it.each(['PLANNING', 'UPLOADED', 'REJECTED'])('keeps %s alliance videos unavailable by direct link', async status => {
    mocks.video.mockResolvedValue({ ...hidden, status, submittedBy });
    await expect(WarVideoPage({ params: Promise.resolve({ videoId: hidden.id }) })).rejects.toThrow('Not found');
  });

  it('keeps a legacy private recording unavailable by direct link', async () => {
    mocks.video.mockResolvedValue({ ...hidden, visibility: 'private', submittedBy });
    await expect(WarVideoPage({ params: Promise.resolve({ videoId: hidden.id }) })).rejects.toThrow('Not found');
  });

  it('keeps alliance video metadata generic and asks search engines to exclude it', async () => {
    mocks.video.mockResolvedValue({ ...hidden, submittedBy });

    const metadata = await generateMetadata({ params: Promise.resolve({ videoId: hidden.id }) });
    expect(metadata.robots).toMatchObject({ index: false, follow: false });
    expect(mocks.firstFight).not.toHaveBeenCalled();
    expect(JSON.stringify(metadata)).not.toContain(hidden.url);
    expect(JSON.stringify(metadata)).not.toContain(war.enemyAlliance);
    expect(JSON.stringify(metadata)).not.toContain(submittedBy.ingameName);
  });
});
