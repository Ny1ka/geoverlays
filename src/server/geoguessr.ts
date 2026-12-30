import { RANK_NAMES } from '../shared/ranks';
import type { PlayerSnapshot } from '../shared/types';

const GEOGUESSR = 'https://www.geoguessr.com';
const PIN_PATH = /^pin\/[0-9a-f]+\.png$/;
const REFRESH_INTERVAL = 10_000;
const MISSING_PROFILE = Symbol('missing profile');

type PlayerRow = {
  snapshot: string;
  last_game_at: number;
  next_fetch_at: number;
  failure_count: number;
};

export function readProfileId(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const match = input.trim().match(/^(?:(?:https?:\/\/)?(?:www\.)?geoguessr\.com\/(?:[a-z-]+\/)?user\/)?([0-9a-f]{24})(?:[/?#].*)?$/i);
  return match ? match[1].toLowerCase() : null;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function fetchJson(path: string, signal: AbortSignal, allowMissing = false): Promise<unknown> {
  const response = await fetch(GEOGUESSR + path, {
    signal,
    redirect: 'manual',
    headers: { Accept: 'application/json' },
  });
  if (allowMissing && response.status === 404) return MISSING_PROFILE;
  const contentType = response.headers.get('Content-Type')?.split(';', 1)[0].trim().toLowerCase();
  if (response.status !== 200 || contentType !== 'application/json') {
    throw new Error('Unexpected GeoGuessr response');
  }
  return response.json();
}

export async function fetchPlayer(profileId: string): Promise<PlayerSnapshot | 'profile_not_found' | 'geoguessr_unavailable'> {
  const signal = AbortSignal.timeout(8000);
  const [profileResult, progressResult] = await Promise.allSettled([
    fetchJson(`/api/v3/profiles/profile/${profileId}`, signal, true),
    fetchJson(`/api/v4/ranked-system/progress/${profileId}`, signal),
  ]);
  if (profileResult.status === 'rejected') return 'geoguessr_unavailable';
  const profile = profileResult.value;
  if (profile === MISSING_PROFILE) return 'profile_not_found';
  if (progressResult.status === 'rejected') return 'geoguessr_unavailable';
  const progress = progressResult.value;
  if (!isRecord(profile) || !isRecord(profile.user) || typeof profile.user.nick !== 'string'
    || !isRecord(profile.extendedStats) || !isRecord(progress) || !Array.isArray(progress.latestGames)
    || progress.divisionName === undefined || progress.rating === undefined) {
    return 'geoguessr_unavailable';
  }

  const user = profile.user;
  const fullBodyPin = typeof user.fullBodyPin === 'string' ? user.fullBodyPin : '';
  const avatarIsFullBody = PIN_PATH.test(fullBodyPin);
  const fallbackPin = isRecord(user.pin) && typeof user.pin.url === 'string' ? user.pin.url : '';
  const avatarPath = avatarIsFullBody ? fullBodyPin : PIN_PATH.test(fallbackPin) ? fallbackPin : '';
  const duels = isRecord(profile.extendedStats.duelsTotal) ? profile.extendedStats.duelsTotal : {};
  const division = typeof progress.divisionName === 'string' ? progress.divisionName : '';
  const rankName = RANK_NAMES.find((name) => name.toLowerCase() === division.toLowerCase()) ?? division.slice(0, 40);

  return {
    name: profile.user.nick,
    countryCode: typeof user.countryCode === 'string' ? user.countryCode : '',
    avatarUrl: avatarPath ? `${GEOGUESSR}/images/resize:fit:512:512/gravity:ce/plain/${avatarPath}` : '',
    avatarIsFullBody,
    rank: rankName ? {
      rankName,
      rating: typeof progress.rating === 'number' && Number.isFinite(progress.rating) ? progress.rating : null,
    } : null,
    gamesPlayed: typeof duels.numGamesPlayed === 'number' && Number.isFinite(duels.numGamesPlayed) ? duels.numGamesPlayed : 0,
    gamesWon: typeof duels.numWins === 'number' && Number.isFinite(duels.numWins) ? duels.numWins : 0,
    latestGames: progress.latestGames.filter((game): game is boolean => typeof game === 'boolean').slice(0, 5).reverse(),
  };
}

export async function seedPlayer(db: D1Database, profileId: string, player: PlayerSnapshot, now: number): Promise<void> {
  await db.prepare(`
    INSERT INTO players (geoguessr_id, snapshot, last_game_at, next_fetch_at)
    VALUES (?, ?, ?, ?) ON CONFLICT(geoguessr_id) DO NOTHING
  `).bind(profileId, JSON.stringify(player), now, now + REFRESH_INTERVAL).run();
}

export async function readPlayer(db: D1Database, profileId: string, now: number) {
  const row = await db.prepare('SELECT * FROM players WHERE geoguessr_id = ?').bind(profileId).first<PlayerRow>();
  if (!row) throw new Error('Overlay player is missing');
  let player = JSON.parse(row.snapshot) as PlayerSnapshot;
  let lastGameAt = row.last_game_at;
  let failureCount = row.failure_count;
  if (row.next_fetch_at <= now) {
    const lease = now + REFRESH_INTERVAL;
    const claimed = await db.prepare(`
      UPDATE players SET next_fetch_at = ? WHERE geoguessr_id = ? AND next_fetch_at <= ?
      RETURNING snapshot, last_game_at, failure_count
    `).bind(lease, profileId, now).all<Omit<PlayerRow, 'next_fetch_at'>>();
    if (claimed.meta.changes === 1) {
      const [claim] = claimed.results;
      player = JSON.parse(claim.snapshot) as PlayerSnapshot;
      lastGameAt = claim.last_game_at;
      failureCount = claim.failure_count;
      const fresh = await fetchPlayer(profileId);
      if (typeof fresh === 'string' || (fresh.gamesPlayed === 0 && player.gamesPlayed > 0)) {
        failureCount++;
        const nextFetchAt = now + 1000 * Math.min(600, 60 * 2 ** (failureCount - 1));
        await db.prepare(`
          UPDATE players SET failure_count = ?, next_fetch_at = ? WHERE geoguessr_id = ? AND next_fetch_at = ?
        `).bind(failureCount, nextFetchAt, profileId, lease).run();
      } else {
        const snapshot = JSON.stringify(fresh);
        if (fresh.gamesPlayed > player.gamesPlayed) lastGameAt = now;
        if (snapshot !== claim.snapshot || failureCount > 0) {
          await db.prepare(`
            UPDATE players SET snapshot = ?, last_game_at = ?, failure_count = 0 WHERE geoguessr_id = ? AND next_fetch_at = ?
          `).bind(snapshot, lastGameAt, profileId, lease).run();
        }
        player = fresh;
        failureCount = 0;
      }
    }
  }
  return { player, lastGameAt, isStale: failureCount > 0 };
}
