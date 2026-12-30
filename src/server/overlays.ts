import libraryFonts from '../../data/fonts.json';
import { RANK_NAMES } from '../shared/ranks';
import {
  DEFAULT_SETTINGS, LAYOUTS, MAX_MANUAL_RATING, MAX_TEXT_SIZE, MIN_TEXT_SIZE, SHOW_KEYS,
  type CreatedOverlay, type ErrorCode, type ImportedFont, type OwnerOverlay,
  type OverlayState, type Settings, type Show,
} from '../shared/types';
import { fetchPlayer, isRecord, readPlayer, readProfileId, seedPlayer } from './geoguessr';

export type Env = {
  DB: D1Database;
  FONTS: KVNamespace;
  ASSETS: Fetcher;
  CREATE_LIMIT: RateLimit;
  FONT_LIMIT: RateLimit;
};

export type OverlayRow = {
  id: string;
  edit_key_hash: string;
  geoguessr_id: string;
  settings: string;
  session_id: string;
  updated_at: number;
};

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: ErrorCode) {
    super(code);
  }
}

const libraryIds = new Set(libraryFonts.map((font) => font.id));

export async function readBody(request: Request, limit: number, error: ApiError): Promise<Uint8Array<ArrayBuffer>> {
  const contentLength = request.headers.get('Content-Length');
  if (contentLength !== null && Number(contentLength) > limit) throw error;
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const buffer = new Uint8Array(limit);
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return buffer.subarray(0, length);
      if (length + value.byteLength > limit) {
        void reader.cancel().catch(() => {});
        throw error;
      }
      buffer.set(value, length);
      length += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  try {
    const bytes = await readBody(request, 16 * 1024, new ApiError(400, 'invalid_request'));
    const value: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    if (isRecord(value)) return value;
  } catch {
    throw new ApiError(400, 'invalid_request');
  }
  throw new ApiError(400, 'invalid_request');
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function randomHex(bytes: number): string {
  return toHex(crypto.getRandomValues(new Uint8Array(bytes)));
}

async function hashKey(key: string): Promise<string> {
  return toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))));
}

export async function enforceLimit(limiter: RateLimit, request: Request): Promise<void> {
  const { success } = await limiter.limit({ key: request.headers.get('CF-Connecting-IP') || 'unknown' });
  if (!success) throw new ApiError(429, 'rate_limited');
}

export async function loadOverlay(db: D1Database, id: string): Promise<OverlayRow> {
  const overlay = await db.prepare('SELECT * FROM overlays WHERE id = ?').bind(id).first<OverlayRow>();
  if (!overlay) throw new ApiError(404, 'not_found');
  return overlay;
}

export async function authorize(request: Request, overlay: OverlayRow): Promise<void> {
  const key = request.headers.get('Authorization')?.match(/^Bearer ([0-9a-f]{64})$/i)?.[1];
  if (key) {
    const encode = new TextEncoder();
    const actual = encode.encode(await hashKey(key));
    const expected = encode.encode(overlay.edit_key_hash);
    if (actual.length === expected.length && crypto.subtle.timingSafeEqual(actual, expected)) return;
  }
  throw new ApiError(401, 'unauthorized');
}

async function validateSettings(db: D1Database, overlayId: string, input: unknown): Promise<Settings> {
  const invalid = new ApiError(400, 'invalid_settings');
  if (!isRecord(input)) throw invalid;
  const { background, textSize, show, font, manualRank } = input;
  const layout = LAYOUTS.find((value) => value === input.layout);
  if (!layout || typeof background !== 'number' || !Number.isFinite(background) || background < 0 || background > 1
    || typeof textSize !== 'number' || !Number.isFinite(textSize) || textSize < MIN_TEXT_SIZE || textSize > MAX_TEXT_SIZE
    || !isRecord(show) || !isRecord(font) || typeof font.id !== 'string') throw invalid;

  const visibility = {} as Show;
  for (const key of SHOW_KEYS) {
    const value = show[key];
    if (typeof value !== 'boolean') throw invalid;
    visibility[key] = value;
  }

  let rank: Settings['manualRank'] = null;
  if (manualRank !== null) {
    if (!isRecord(manualRank)) throw invalid;
    const { rankName, rating } = manualRank;
    if (typeof rankName !== 'string' || !RANK_NAMES.includes(rankName)
      || (rating !== null && (typeof rating !== 'number' || !Number.isInteger(rating) || rating < 0 || rating > MAX_MANUAL_RATING))) {
      throw invalid;
    }
    rank = { rankName, rating };
  }

  const { source, id } = font;
  if (source === 'library') {
    if (!libraryIds.has(id)) throw invalid;
  } else if (source === 'imported') {
    if (!(await db.prepare('SELECT id FROM fonts WHERE id = ? AND overlay_id = ?').bind(id, overlayId).first())) throw invalid;
  } else {
    throw invalid;
  }

  return { layout, background, textSize, show: visibility, font: { source, id }, manualRank: rank };
}

async function requirePlayer(db: D1Database, profileId: string): Promise<void> {
  if (await db.prepare('SELECT 1 FROM players WHERE geoguessr_id = ?').bind(profileId).first()) return;
  const player = await fetchPlayer(profileId);
  if (player === 'profile_not_found') throw new ApiError(404, player);
  if (player === 'geoguessr_unavailable') throw new ApiError(503, player);
  await seedPlayer(db, profileId, player, Date.now());
}

export async function ownerOverlay(db: D1Database, overlay: OverlayRow): Promise<OwnerOverlay> {
  const [snapshot, fonts] = await Promise.all([
    readPlayer(db, overlay.geoguessr_id, Date.now()),
    db.prepare('SELECT id, name, format, bytes FROM fonts WHERE overlay_id = ? ORDER BY created_at, id')
      .bind(overlay.id).all<ImportedFont>(),
  ]);
  return {
    id: overlay.id,
    profileId: overlay.geoguessr_id,
    settings: JSON.parse(overlay.settings),
    sessionId: overlay.session_id,
    player: snapshot.player,
    isStale: snapshot.isStale,
    fonts: fonts.results,
  };
}

export async function createOverlay(request: Request, env: Env): Promise<CreatedOverlay> {
  await enforceLimit(env.CREATE_LIMIT, request);
  const profileId = readProfileId((await readJson(request)).profile);
  if (!profileId) throw new ApiError(400, 'invalid_profile');
  await requirePlayer(env.DB, profileId);
  const editKey = randomHex(32);
  const overlay = {
    id: randomHex(16),
    edit_key_hash: await hashKey(editKey),
    geoguessr_id: profileId,
    settings: JSON.stringify(DEFAULT_SETTINGS),
    session_id: randomHex(16),
    updated_at: Date.now(),
  };
  await env.DB.prepare(`
    INSERT INTO overlays (id, edit_key_hash, geoguessr_id, settings, session_id, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).bind(overlay.id, overlay.edit_key_hash, profileId, overlay.settings, overlay.session_id, overlay.updated_at, overlay.updated_at).run();
  return { ...await ownerOverlay(env.DB, overlay), editKey };
}

export async function patchOverlay(request: Request, env: Env, overlay: OverlayRow): Promise<OwnerOverlay> {
  const body = await readJson(request);
  const settings = 'settings' in body ? await validateSettings(env.DB, overlay.id, body.settings) : null;
  const profileId = 'profile' in body ? readProfileId(body.profile) : overlay.geoguessr_id;
  if (!profileId) throw new ApiError(400, 'invalid_profile');
  let sessionId: string | null = null;
  if (profileId !== overlay.geoguessr_id) {
    await enforceLimit(env.CREATE_LIMIT, request);
    await requirePlayer(env.DB, profileId);
    sessionId = randomHex(16);
  }

  const importedId = settings?.font.source === 'imported' ? settings.font.id : null;
  const updated = await env.DB.prepare(`
    UPDATE overlays
    SET settings = COALESCE(?, settings), geoguessr_id = COALESCE(?, geoguessr_id),
        session_id = COALESCE(?, session_id), updated_at = ?
    WHERE id = ? AND (? IS NULL OR EXISTS (SELECT 1 FROM fonts WHERE id = ? AND overlay_id = overlays.id))
    RETURNING *
  `).bind(settings ? JSON.stringify(settings) : null, sessionId ? profileId : null, sessionId,
    Date.now(), overlay.id, importedId, importedId).first<OverlayRow>();
  if (!updated) throw new ApiError(400, 'invalid_settings');
  return ownerOverlay(env.DB, updated);
}

export async function createSession(db: D1Database, overlayId: string): Promise<{ sessionId: string }> {
  const sessionId = randomHex(16);
  await db.prepare('UPDATE overlays SET session_id = ?, updated_at = ? WHERE id = ?')
    .bind(sessionId, Date.now(), overlayId).run();
  return { sessionId };
}

export async function overlayState(db: D1Database, overlay: OverlayRow): Promise<OverlayState> {
  const now = Date.now();
  const { player, lastGameAt, isStale } = await readPlayer(db, overlay.geoguessr_id, now);
  const inactivity = now - Math.max(lastGameAt, overlay.updated_at);
  const interval = inactivity <= 30 * 60_000 ? 15 : inactivity > 4 * 60 * 60_000 ? 300 : 60;
  return {
    settings: JSON.parse(overlay.settings),
    sessionId: overlay.session_id,
    player,
    isStale,
    nextPollSeconds: isStale ? Math.max(60, interval) : interval,
  };
}
