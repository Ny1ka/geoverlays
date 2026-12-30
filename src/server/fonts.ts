import {
  DEFAULT_SETTINGS, MAX_FONT_BYTES, MAX_FONT_NAME_LENGTH, MAX_FONTS_PER_OVERLAY, type ImportedFont,
} from '../shared/types';
import { ApiError, enforceLimit, randomHex, readBody, readJson, type Env } from './overlays';

const signatures: Record<string, ImportedFont['format']> = {
  '774f4632': 'woff2',
  '774f4646': 'woff',
  '00010000': 'truetype',
  '74727565': 'truetype',
  '4f54544f': 'opentype',
};

const mimeTypes: Record<ImportedFont['format'], string> = {
  woff2: 'font/woff2',
  woff: 'font/woff',
  truetype: 'font/ttf',
  opentype: 'font/otf',
};

export function detectFontFormat(bytes: Uint8Array): ImportedFont['format'] | null {
  const signature = Array.from(bytes.subarray(0, 4), (byte) => byte.toString(16).padStart(2, '0')).join('');
  return signatures[signature] ?? null;
}

function cleanName(name: string): string {
  return Array.from(name.replace(/\p{Cc}/gu, '').trim()).slice(0, MAX_FONT_NAME_LENGTH).join('') || 'Imported font';
}

export async function uploadFont(request: Request, env: Env, overlayId: string, name: string): Promise<ImportedFont> {
  await enforceLimit(env.FONT_LIMIT, request);
  const body = await readBody(request, MAX_FONT_BYTES, new ApiError(413, 'font_too_large'));
  const format = detectFontFormat(body);
  if (!format) throw new ApiError(415, 'font_invalid');

  const font = { id: randomHex(16), name: cleanName(name), format, bytes: body.byteLength };
  const reservation = await env.DB.prepare(`
    INSERT INTO fonts (id, overlay_id, name, format, bytes, created_at)
    SELECT ?, ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM fonts WHERE overlay_id = ?) < ?
  `).bind(font.id, overlayId, font.name, format, font.bytes, Date.now(), overlayId, MAX_FONTS_PER_OVERLAY).run();
  if (reservation.meta.changes !== 1) throw new ApiError(409, 'font_limit');
  try {
    await env.FONTS.put(font.id, body, { metadata: { format } });
  } catch (error) {
    await env.FONTS.delete(font.id);
    await env.DB.prepare('DELETE FROM fonts WHERE id = ? AND overlay_id = ?').bind(font.id, overlayId).run();
    throw error;
  }
  return font;
}

export async function renameFont(request: Request, db: D1Database, overlayId: string, fontId: string): Promise<ImportedFont> {
  const { name } = await readJson(request);
  if (typeof name !== 'string') throw new ApiError(400, 'invalid_request');
  const font = await db.prepare(`
    UPDATE fonts SET name = ? WHERE id = ? AND overlay_id = ? RETURNING id, name, format, bytes
  `).bind(cleanName(name), fontId, overlayId).first<ImportedFont>();
  if (!font) throw new ApiError(404, 'not_found');
  return font;
}

export async function deleteFont(env: Env, overlayId: string, fontId: string): Promise<void> {
  const owned = await env.DB.prepare('SELECT 1 FROM fonts WHERE id = ? AND overlay_id = ?').bind(fontId, overlayId).first();
  if (!owned) throw new ApiError(404, 'not_found');
  await env.FONTS.delete(fontId);
  await env.DB.batch([
    env.DB.prepare(`
      UPDATE overlays SET settings = json_set(settings, '$.font', json(?)), updated_at = ?
      WHERE id = ? AND json_extract(settings, '$.font.source') = 'imported'
        AND json_extract(settings, '$.font.id') = ?
        AND EXISTS (SELECT 1 FROM fonts WHERE id = ? AND overlay_id = overlays.id)
    `).bind(JSON.stringify(DEFAULT_SETTINGS.font), Date.now(), overlayId, fontId, fontId),
    env.DB.prepare('DELETE FROM fonts WHERE id = ? AND overlay_id = ?').bind(fontId, overlayId),
  ]);
}

export async function serveFont(kv: KVNamespace, fontId: string): Promise<Response> {
  const { value, metadata } = await kv.getWithMetadata<{ format: ImportedFont['format'] }>(fontId, 'arrayBuffer');
  if (!value || !metadata || !Object.hasOwn(mimeTypes, metadata.format)) throw new ApiError(404, 'not_found');
  return new Response(value, {
    headers: {
      'Content-Type': mimeTypes[metadata.format],
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  });
}
