import { applyD1Migrations, env } from 'cloudflare:test';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import worker from '../../src/server/index';
import type { Env } from '../../src/server/overlays';
import {
  DEFAULT_SETTINGS, MAX_FONT_BYTES, MAX_FONTS_PER_OVERLAY, MAX_FONT_NAME_LENGTH, SHOW_KEYS,
  type CreatedOverlay, type ImportedFont, type OverlayState, type OwnerOverlay,
} from '../../src/shared/types';

const bindings = env as unknown as Pick<Env, 'DB' | 'FONTS'> & {
  TEST_MIGRATIONS: Parameters<typeof applyD1Migrations>[1];
};
const profileId = 'a'.repeat(24);
const otherProfileId = 'b'.repeat(24);
const ip = '192.0.2.10';
const profilePath = '/api/v3/profiles/profile/';
const progressPath = '/api/v4/ranked-system/progress/';
const fontBytes = new Uint8Array([0x77, 0x4f, 0x46, 0x32, 1, 2, 3]);
const profileData = {
  user: { nick: 'Player', countryCode: 'ke', fullBodyPin: 'pin/abc.png', pin: { url: 'pin/123.png' }, competitive: { rating: 9999 } },
  extendedStats: { duelsTotal: { numGamesPlayed: 8, numWins: 5 } },
};
const progressData = { divisionName: 'gOlD ii', rating: null, tier: 2, latestGames: [true, 'junk', false, false, true, false, true] };
const createLimit = vi.fn(async (_options: { key: string }) => ({ success: true }));
const fontLimit = vi.fn(async (_options: { key: string }) => ({ success: true }));
const assets = vi.fn(async (request: Request) => new Response(new URL(request.url).pathname));
const workerEnv: Env = {
  DB: bindings.DB,
  FONTS: bindings.FONTS,
  ASSETS: { fetch: assets } as unknown as Fetcher,
  CREATE_LIMIT: { limit: createLimit },
  FONT_LIMIT: { limit: fontLimit },
};
const upstream = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(String(input));
  expect(url.origin).toBe('https://www.geoguessr.com');
  expect([profileId, otherProfileId]).toContain(url.pathname.split('/').pop());
  expect(init?.redirect).toBe('manual');
  expect(init?.signal).toBeInstanceOf(AbortSignal);
  expect([...new Headers(init?.headers)]).toEqual([['accept', 'application/json']]);
  if (url.pathname.startsWith(profilePath)) return Response.json(profileData);
  expect(url.pathname.startsWith(progressPath)).toBe(true);
  return Response.json(progressData);
});

beforeAll(async () => {
  await applyD1Migrations(bindings.DB, bindings.TEST_MIGRATIONS);
});

beforeEach(async () => {
  await bindings.DB.batch(['fonts', 'overlays', 'players'].map((table) => bindings.DB.prepare(`DELETE FROM ${table}`)));
  const stored = await bindings.FONTS.list();
  await Promise.all(stored.keys.map(({ name }) => bindings.FONTS.delete(name)));
  upstream.mockReset();
  createLimit.mockReset();
  fontLimit.mockReset();
  assets.mockClear();
  vi.stubGlobal('fetch', upstream);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function request(path: string, init: RequestInit = {}, key?: string, target = workerEnv) {
  const headers = new Headers(init.headers);
  headers.set('CF-Connecting-IP', ip);
  if (key !== undefined) headers.set('Authorization', `Bearer ${key}`);
  const options = { ...init, headers, duplex: 'half' } as const;
  return worker.fetch(new Request(`https://overlay.example${path}`, options), target);
}

function withJson(method: string, body: unknown): RequestInit {
  return { method, body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } };
}

async function expectError(response: Response, status: number, error: string) {
  expect(response.status).toBe(status);
  expect(response.headers.get('Cache-Control')).toBe('no-store');
  expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
  expect(response.headers.has('Access-Control-Allow-Origin')).toBe(false);
  expect(await response.json()).toEqual({ error });
}

async function create(profile = profileId): Promise<CreatedOverlay> {
  const response = await request('/api/overlays', withJson('POST', { profile }));
  expect(response.status).toBe(201);
  return response.json();
}

function upload(overlay: CreatedOverlay, name = '', body: BodyInit = fontBytes, headers?: HeadersInit) {
  return request(`/api/overlays/${overlay.id}/fonts?name=${encodeURIComponent(name)}`, { method: 'POST', body, headers }, overlay.editKey);
}

async function readState(overlay: CreatedOverlay): Promise<OverlayState> {
  const response = await request(`/api/overlays/${overlay.id}/state`);
  expect(response.status).toBe(200);
  return response.json();
}

function expirePlayer() {
  return bindings.DB.prepare('UPDATE players SET next_fetch_at = 0 WHERE geoguessr_id = ?').bind(profileId).run();
}

describe('routing and overlays', () => {
  it('creates, authorizes, and returns an explicitly public state', async () => {
    const created = await create(` https://www.geoguessr.com/en/user/${profileId.toUpperCase()}?x=y `);
    const { editKey, ...owner } = created;
    expect(createLimit).toHaveBeenCalledWith({ key: ip });
    expect(created).toMatchObject({ profileId, settings: DEFAULT_SETTINGS, fonts: [], isStale: false });
    expect(created.id).toMatch(/^[0-9a-f]{32}$/);
    expect(created.sessionId).toMatch(/^[0-9a-f]{32}$/);
    expect(editKey).toMatch(/^[0-9a-f]{64}$/);
    const hash = await bindings.DB.prepare('SELECT edit_key_hash FROM overlays WHERE id = ?').bind(created.id).first<string>('edit_key_hash');
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toBe(editKey);
    const other = await create(otherProfileId);
    const route = `/api/overlays/${created.id}`;
    for (const key of [undefined, created.id, other.editKey, 'c'.repeat(64)]) {
      await expectError(await request(route, {}, key), 401, 'unauthorized');
    }
    await expectError(await request(`/api/overlays/${'f'.repeat(32)}`, {}, editKey), 404, 'not_found');
    expect(await (await request(route, {}, editKey)).json()).toEqual(owner);
    const font = await (await upload(created, 'Private name')).json<ImportedFont>();
    await request(route, withJson('PATCH', { settings: { ...DEFAULT_SETTINGS, font: { source: 'imported', id: font.id } } }), editKey);
    const state = await readState(created);
    expect(state).toEqual({
      settings: { ...DEFAULT_SETTINGS, font: { source: 'imported', id: font.id } },
      sessionId: created.sessionId,
      isStale: false,
      nextPollSeconds: 15,
      player: {
        name: 'Player', countryCode: 'ke',
        avatarUrl: 'https://www.geoguessr.com/images/resize:fit:512:512/gravity:ce/plain/pin/abc.png',
        avatarIsFullBody: true, rank: { rankName: 'Gold II', rating: null },
        gamesPlayed: 8, gamesWon: 5, latestGames: [false, true, false, false, true],
      },
    });
    for (const secret of [profileId, editKey, hash, font.name]) expect(JSON.stringify(state)).not.toContain(secret);
  });

  it('handles wrong methods, missing paths, malformed bodies, assets, and unexpected failures', async () => {
    await expectError(await request('/api/unrecognized'), 404, 'not_found');
    await expectError(await request('/api'), 404, 'not_found');
    await expectError(await request('/api/overlays/random/state/extra'), 404, 'not_found');
    for (const path of ['/api/overlays', `/api/overlays/${'a'.repeat(32)}`, `/api/overlays/${'a'.repeat(32)}/state`, `/api/overlays/${'a'.repeat(32)}/session`,
      `/api/overlays/${'a'.repeat(32)}/fonts`, `/api/overlays/${'a'.repeat(32)}/fonts/example`, `/fonts/${'a'.repeat(32)}`]) {
      const response = await request(path, { method: 'PUT' });
      expect(response.headers.has('Allow')).toBe(true);
      await expectError(response, 405, 'invalid_request');
    }
    for (const body of ['{', 'null', '[]', ' '.repeat(16 * 1024) + '{}']) {
      await expectError(await request('/api/overlays', { method: 'POST', body }), 400, 'invalid_request');
    }
    expect(await (await request('/fonts/bad-id')).text()).toBe('/fonts/bad-id');
    expect(await (await request('/setup')).text()).toBe('/setup');
    const logger = vi.spyOn(console, 'error').mockImplementation(() => {});
    assets.mockRejectedValueOnce(new Error('private error'));
    await expectError(await request('/setup'), 500, 'server_error');
    expect(logger).toHaveBeenCalledOnce();
  });

  it('validates the profile URL and distinguishes a missing profile from a failed upstream', async () => {
    for (const profile of [42, 'invalid', `https://example.org/user/${profileId}`, `https://geoguessr.com.example.org/user/${profileId}`]) {
      await expectError(await request('/api/overlays', withJson('POST', { profile })), 400, 'invalid_profile');
    }
    expect(upstream).not.toHaveBeenCalled();
    const post = () => request('/api/overlays', withJson('POST', { profile: profileId }));
    upstream.mockImplementationOnce(async () => new Response(null, { status: 404 }));
    await expectError(await post(), 404, 'profile_not_found');
    for (const response of [
      new Response('<html>down</html>', { headers: { 'Content-Type': 'text/html' } }),
      new Response('{', { headers: { 'Content-Type': 'application/json' } }),
      Response.json('profile_not_found'),
      Response.json({ user: { nick: 1 }, extendedStats: {} }),
      Response.json({ user: { nick: 'Name' }, extendedStats: [] }),
      new Response(null, { status: 302, headers: { Location: 'https://example.org' } }),
      new Response(null, { status: 503 }),
    ]) {
      upstream.mockResolvedValueOnce(response);
      await expectError(await post(), 503, 'geoguessr_unavailable');
    }
    upstream.mockResolvedValueOnce(Response.json(profileData)).mockResolvedValueOnce(Response.json({ latestGames: {} }));
    await expectError(await post(), 503, 'geoguessr_unavailable');
    createLimit.mockResolvedValueOnce({ success: false });
    await expectError(await post(), 429, 'rate_limited');
  });

  it('updates profiles and sessions with their timestamps and rate limits', async () => {
    const created = await create();
    const route = `/api/overlays/${created.id}`;
    const patch = (profile: string) => request(route, withJson('PATCH', { profile }), created.editKey);
    const aged = () => bindings.DB.prepare('UPDATE overlays SET updated_at = 0 WHERE id = ?').bind(created.id).run();
    const updated = () => bindings.DB.prepare('SELECT updated_at FROM overlays WHERE id = ?').bind(created.id).first<number>('updated_at');
    createLimit.mockClear();
    const same = await (await patch(profileId.toUpperCase())).json<OwnerOverlay>();
    expect(same.sessionId).toBe(created.sessionId);
    expect(createLimit).not.toHaveBeenCalled();
    await expectError(await patch('invalid'), 400, 'invalid_profile');
    createLimit.mockResolvedValueOnce({ success: false });
    await expectError(await patch(otherProfileId), 429, 'rate_limited');
    upstream.mockResolvedValueOnce(new Response(null, { status: 404 }));
    await expectError(await patch(otherProfileId), 404, 'profile_not_found');
    await aged();
    const changed = await (await patch(otherProfileId)).json<OwnerOverlay>();
    expect(changed.profileId).toBe(otherProfileId);
    expect(changed.sessionId).not.toBe(created.sessionId);
    expect(await updated()).toBeGreaterThan(0);
    await aged();
    const session = await request(`${route}/session`, { method: 'POST' }, created.editKey);
    expect(session.status).toBe(200);
    const { sessionId } = await session.json<{ sessionId: string }>();
    expect(sessionId).toMatch(/^[0-9a-f]{32}$/);
    expect(sessionId).not.toBe(changed.sessionId);
    expect(await updated()).toBeGreaterThan(0);
    expect((await readState(created)).sessionId).toBe(sessionId);
  });

  it('validates each settings field and drops unknown keys at every level', async () => {
    const created = await create();
    const route = `/api/overlays/${created.id}`;
    const patch = (settings: unknown) => request(route, withJson('PATCH', { settings }), created.editKey);
    for (const change of [
      { layout: 'wide' }, { background: -0.1 }, { background: 1.1 }, { background: '1' }, { background: Infinity },
      { textSize: 0.69 }, { textSize: 1.21 }, { textSize: '1' }, { show: null },
      ...SHOW_KEYS.flatMap((key) => [{ show: { ...DEFAULT_SETTINGS.show, [key]: 1 } },
        { show: { ...DEFAULT_SETTINGS.show, [key]: undefined } }]),
      { font: { source: 'other', id: 'geist' } }, { font: { source: 'library', id: 'missing' } },
      { font: { source: 'imported', id: 'missing' } }, { font: { source: 'library', id: 8 } },
      { manualRank: {} }, { manualRank: { rankName: 'gold ii', rating: null } },
      ...[-1, 10_000, 1.1, '100', undefined].map((rating) => ({ manualRank: { rankName: 'Gold II', rating } })),
    ]) {
      await expectError(await patch({ ...DEFAULT_SETTINGS, ...change }), 400, 'invalid_settings');
    }
    await expectError(await patch(null), 400, 'invalid_settings');
    await expectError(await patch({}), 400, 'invalid_settings');
    const settings = {
      layout: 'classic', background: 0, textSize: 1.2,
      show: { ...DEFAULT_SETTINGS.show, avatar: false },
      font: { source: 'library', id: 'inter' },
      manualRank: { rankName: 'Gold II', rating: 0 },
    };
    const response = await patch({
      ...settings, extra: true, show: { ...settings.show, extra: true },
      font: { ...settings.font, extra: true }, manualRank: { ...settings.manualRank, extra: true },
    });
    expect(response.status).toBe(200);
    expect((await response.json<OwnerOverlay>()).settings).toEqual(settings);
  });
});

describe('player refresh', () => {
  it('lets only one simultaneous reader refresh and tracks new games', async () => {
    const created = await create();
    await expirePlayer();
    await bindings.DB.prepare('UPDATE players SET last_game_at = 1').run();
    upstream.mockClear();
    upstream.mockResolvedValueOnce(Response.json({
      ...profileData, extendedStats: { duelsTotal: { numGamesPlayed: 9, numWins: 6 } },
    }));
    const states = await Promise.all(Array.from({ length: 10 }, () => readState(created)));
    expect(upstream).toHaveBeenCalledTimes(2);
    expect(states.some(({ player }) => player.gamesPlayed === 9)).toBe(true);
    const { player } = await readState(created);
    expect(player.gamesPlayed).toBe(9);
    expect(player.gamesWon).toBe(6);
    expect(await bindings.DB.prepare('SELECT last_game_at FROM players').first<number>('last_game_at')).toBeGreaterThan(1);
  });

  it('keeps the last good snapshot when a response is missing its game totals', async () => {
    const created = await create();
    await expirePlayer();
    upstream.mockResolvedValueOnce(Response.json({ ...profileData, extendedStats: {} }));
    expect(await readState(created)).toMatchObject({ player: created.player, isStale: true });
  });

  it('backs off to ten minutes and recovers without losing the last good snapshot', async () => {
    const now = 2_000_000_000;
    vi.spyOn(Date, 'now').mockReturnValue(now);
    const created = await create();
    const row = () => bindings.DB.prepare('SELECT failure_count, next_fetch_at FROM players')
      .first<{ failure_count: number; next_fetch_at: number }>();
    for (const [index, seconds] of [60, 120, 240, 480, 600, 600].entries()) {
      await expirePlayer();
      upstream.mockResolvedValueOnce(index === 0 ? new Response(null, { status: 404 })
        : new Response('<html>outage</html>', { headers: { 'Content-Type': 'text/html' } }));
      const state = await readState(created);
      expect(state).toMatchObject({ player: created.player, isStale: true, nextPollSeconds: 60 });
      expect(await row()).toEqual({ failure_count: index + 1, next_fetch_at: now + seconds * 1000 });
      const calls = upstream.mock.calls.length;
      expect((await readState(created)).isStale).toBe(true);
      expect(upstream).toHaveBeenCalledTimes(calls);
    }
    await expirePlayer();
    expect(await readState(created)).toMatchObject({ player: created.player, isStale: false, nextPollSeconds: 15 });
    expect(await row()).toEqual({ failure_count: 0, next_fetch_at: now + 10_000 });
  });

  it('uses the newest activity for poll intervals, including when stale', async () => {
    const now = 2_000_000_000;
    vi.spyOn(Date, 'now').mockReturnValue(now);
    const created = await create();
    const age = async (playedMinutes: number, editedMinutes: number, failed = 0) => {
      await bindings.DB.batch([
        bindings.DB.prepare('UPDATE players SET last_game_at = ?, failure_count = ?').bind(now - playedMinutes * 60_000, failed),
        bindings.DB.prepare('UPDATE overlays SET updated_at = ?').bind(now - editedMinutes * 60_000),
      ]);
      return (await readState(created)).nextPollSeconds;
    };
    expect(await age(400, 30)).toBe(15);
    expect(await age(30, 400)).toBe(15);
    expect(await age(31, 31)).toBe(60);
    expect(await age(240, 240)).toBe(60);
    expect(await age(241, 241)).toBe(300);
    expect(await age(0, 0, 1)).toBe(60);
    expect(await age(241, 241, 1)).toBe(300);
  });

  it('uses only allowed avatar paths and safely handles missing duels and unrecognized divisions', async () => {
    upstream.mockResolvedValueOnce(Response.json({
      user: { ...profileData.user, fullBodyPin: 'invalid', pin: { url: 'https://example.org/photo.png' } },
      extendedStats: {},
    })).mockResolvedValueOnce(Response.json({ ...progressData, divisionName: 'Z'.repeat(50), rating: '12' }));
    const created = await create();
    expect(created.player).toMatchObject({
      avatarUrl: '', avatarIsFullBody: false, gamesPlayed: 0, gamesWon: 0,
      rank: { rankName: 'Z'.repeat(40), rating: null },
    });
    await expirePlayer();
    upstream.mockResolvedValueOnce(Response.json({
      ...profileData, user: { ...profileData.user, fullBodyPin: null },
    })).mockResolvedValueOnce(Response.json({ ...progressData, divisionName: null }));
    expect((await readState(created)).player).toMatchObject({
      avatarUrl: 'https://www.geoguessr.com/images/resize:fit:512:512/gravity:ce/plain/pin/123.png',
      avatarIsFullBody: false, rank: null,
    });
  });
});

describe('fonts', () => {
  it('detects every signature and serves the original bytes and content type', async () => {
    const created = await create();
    const signatures = [
      [[0x77, 0x4f, 0x46, 0x32], 'woff2', 'font/woff2'],
      [[0x77, 0x4f, 0x46, 0x46], 'woff', 'font/woff'],
      [[0x00, 0x01, 0x00, 0x00], 'truetype', 'font/ttf'],
      [[0x74, 0x72, 0x75, 0x65], 'truetype', 'font/ttf'],
      [[0x4f, 0x54, 0x54, 0x4f], 'opentype', 'font/otf'],
    ] as const;
    for (const [signature, format, mime] of signatures) {
      const bytes = Uint8Array.from([...signature, 7]);
      const response = await upload(created, '', bytes);
      expect(response.status).toBe(201);
      const font = await response.json<ImportedFont>();
      expect(font).toEqual({ id: expect.stringMatching(/^[0-9a-f]{32}$/), name: 'Imported font', format, bytes: 5 });
      const served = await request(`/fonts/${font.id}`);
      expect(served.status).toBe(200);
      expect(served.headers.get('Content-Type')).toBe(mime);
      expect(served.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable');
      expect(served.headers.get('X-Content-Type-Options')).toBe('nosniff');
      expect(new Uint8Array(await served.arrayBuffer())).toEqual(bytes);
    }
    expect(fontLimit).toHaveBeenCalledWith({ key: ip });
    await expectError(await request(`/fonts/${'b'.repeat(32)}`), 404, 'not_found');
  });

  it('rejects disguised executables and bounds the streaming body with or without a length', async () => {
    const created = await create();
    await expectError(await upload(created, 'fake.woff2', Uint8Array.of(0x4d, 0x5a, 0, 0)), 415, 'font_invalid');
    await expectError(await upload(created, '', fontBytes, { 'Content-Length': String(MAX_FONT_BYTES + 1) }), 413, 'font_too_large');
    for (const headers of [undefined, { 'Content-Length': String(fontBytes.length) }]) {
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(fontBytes);
          controller.enqueue(new Uint8Array(MAX_FONT_BYTES));
          controller.close();
        },
      });
      await expectError(await upload(created, '', stream, headers), 413, 'font_too_large');
    }
    fontLimit.mockResolvedValueOnce({ success: false });
    await expectError(await upload(created), 429, 'rate_limited');
    expect((await bindings.FONTS.list()).keys).toHaveLength(0);
  });

  it('enforces the quota atomically and cleans up rejected uploads', async () => {
    const created = await create();
    const responses = await Promise.all(Array.from({ length: MAX_FONTS_PER_OVERLAY + 3 }, () => upload(created)));
    expect(responses.filter((response) => response.status === 201)).toHaveLength(MAX_FONTS_PER_OVERLAY);
    const rejections = responses.filter((response) => response.status !== 201);
    expect(rejections).toHaveLength(3);
    for (const response of rejections) await expectError(response, 409, 'font_limit');
    expect((await bindings.FONTS.list()).keys).toHaveLength(MAX_FONTS_PER_OVERLAY);
    expect((await bindings.DB.prepare('SELECT id FROM fonts').all()).results).toHaveLength(MAX_FONTS_PER_OVERLAY);
  });

  it('never writes to storage once an overlay is full, and lets a failed deletion be retried', async () => {
    const created = await create();
    const fonts = [];
    for (let count = 0; count < MAX_FONTS_PER_OVERLAY; count++) fonts.push(await (await upload(created)).json() as { id: string });
    const put = vi.fn();
    const failing = { put, delete: async () => { throw new Error('KV is down'); } } as unknown as KVNamespace;
    await expectError(await request(`/api/overlays/${created.id}/fonts`, { method: 'POST', body: fontBytes }, created.editKey, { ...workerEnv, FONTS: failing }), 409, 'font_limit');
    expect(put).not.toHaveBeenCalled();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const route = `/api/overlays/${created.id}/fonts/${fonts[0].id}`;
    await expectError(await request(route, { method: 'DELETE' }, created.editKey, { ...workerEnv, FONTS: failing }), 500, 'server_error');
    expect((await request(route, { method: 'DELETE' }, created.editKey)).status).toBe(204);
    expect((await bindings.FONTS.list()).keys).toHaveLength(MAX_FONTS_PER_OVERLAY - 1);
  });

  it('compensates for both a failed KV write and a failed D1 insert', async () => {
    const created = await create();
    const route = `/api/overlays/${created.id}/fonts`;
    const logger = vi.spyOn(console, 'error').mockImplementation(() => {});
    const failedKV = {
      put: async (id: string, data: ArrayBufferView, options: KVNamespacePutOptions) => {
        await bindings.FONTS.put(id, data, options);
        throw new Error('KV write reported a failure');
      },
      delete: (id: string) => bindings.FONTS.delete(id),
    } as unknown as KVNamespace;
    await expectError(await request(route, { method: 'POST', body: fontBytes }, created.editKey,
      { ...workerEnv, FONTS: failedKV }), 500, 'server_error');
    await bindings.DB.prepare(`
      CREATE TRIGGER fail_font_insert BEFORE INSERT ON fonts BEGIN SELECT RAISE(ABORT, 'test'); END
    `).run();
    try {
      await expectError(await upload(created), 500, 'server_error');
    } finally {
      await bindings.DB.prepare('DROP TRIGGER fail_font_insert').run();
    }
    expect(logger).toHaveBeenCalledTimes(2);
    expect((await bindings.FONTS.list()).keys).toHaveLength(0);
    expect((await bindings.DB.prepare('SELECT id FROM fonts').all()).results).toHaveLength(0);
  });

  it('scopes font use, rename, and deletion and resets an in-use font to Geist', async () => {
    const owner = await create();
    const other = await create(otherProfileId);
    const uploaded = await (await upload(owner, '  A\u0001 Font  ')).json<ImportedFont>();
    expect(uploaded.name).toBe('A Font');
    const fontPath = (overlay: CreatedOverlay) => `/api/overlays/${overlay.id}/fonts/${uploaded.id}`;
    const settings = { ...DEFAULT_SETTINGS, font: { source: 'imported', id: uploaded.id } };
    const patch = (overlay: CreatedOverlay) => request(`/api/overlays/${overlay.id}`, withJson('PATCH', { settings }), overlay.editKey);
    await expectError(await patch(other), 400, 'invalid_settings');
    await expectError(await request(fontPath(other), { method: 'DELETE' }, other.editKey), 404, 'not_found');
    await expectError(await request(fontPath(other), withJson('PATCH', { name: 'new' }), other.editKey), 404, 'not_found');
    await expectError(await request(fontPath(owner), withJson('PATCH', { name: 5 }), owner.editKey), 400, 'invalid_request');
    await expectError(await request(fontPath(owner), { method: 'DELETE' }, other.editKey), 401, 'unauthorized');
    const rename = await request(fontPath(owner), withJson('PATCH', { name: ` \u0085${'A'.repeat(90)} ` }), owner.editKey);
    expect(rename.status).toBe(200);
    expect(await rename.json()).toEqual({ ...uploaded, name: 'A'.repeat(MAX_FONT_NAME_LENGTH) });
    expect((await patch(owner)).status).toBe(200);
    expect((await readState(owner)).settings.font).toEqual(settings.font);
    await bindings.DB.prepare('UPDATE overlays SET updated_at = 0 WHERE id = ?').bind(owner.id).run();
    const removed = await request(fontPath(owner), { method: 'DELETE' }, owner.editKey);
    expect(removed.status).toBe(204);
    expect(await removed.text()).toBe('');
    expect((await readState(owner)).settings.font).toEqual(DEFAULT_SETTINGS.font);
    expect(await bindings.DB.prepare('SELECT updated_at FROM overlays WHERE id = ?').bind(owner.id)
      .first<number>('updated_at')).toBeGreaterThan(0);
    await expectError(await request(`/fonts/${uploaded.id}`), 404, 'not_found');
    await expectError(await request(fontPath(owner), { method: 'DELETE' }, owner.editKey), 404, 'not_found');
  });
});
