import { deleteFont, renameFont, serveFont, uploadFont } from './fonts';
import {
  ApiError, authorize, createOverlay, createSession, loadOverlay, overlayState, ownerOverlay, patchOverlay, type Env,
} from './overlays';

function json(body: unknown, status = 200, allow?: string[]): Response {
  const headers = new Headers({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  if (allow) headers.set('Allow', allow.join(', '));
  return Response.json(body, { status, headers });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;
    try {
      if (path === '/api/overlays') {
        if (method !== 'POST') return json({ error: 'invalid_request' }, 405, ['POST']);
        return json(await createOverlay(request, env), 201);
      }

      const match = path.match(/^\/api\/overlays\/([0-9a-f]{32})(?:\/(state|session|fonts)(?:\/([^/]+))?)?$/);
      if (match) {
        const [, id, action, fontId] = match;
        if (fontId && action !== 'fonts') throw new ApiError(404, 'not_found');
        const allowed = action === 'state' ? ['GET'] : !action ? ['GET', 'PATCH']
          : fontId ? ['PATCH', 'DELETE'] : ['POST'];
        if (!allowed.includes(method)) return json({ error: 'invalid_request' }, 405, allowed);

        const overlay = await loadOverlay(env.DB, id);
        if (action === 'state') return json(await overlayState(env.DB, overlay));
        await authorize(request, overlay);

        if (action === 'session') return json(await createSession(env.DB, id));
        if (action === 'fonts') {
          if (!fontId) return json(await uploadFont(request, env, id, url.searchParams.get('name') ?? ''), 201);
          if (method === 'PATCH') return json(await renameFont(request, env.DB, id, fontId));
          await deleteFont(env, id, fontId);
          return new Response(null, { status: 204 });
        }
        if (method === 'PATCH') return json(await patchOverlay(request, env, overlay));
        return json(await ownerOverlay(env.DB, overlay));
      }

      if (path === '/api' || path.startsWith('/api/')) throw new ApiError(404, 'not_found');
      const font = path.match(/^\/fonts\/([0-9a-f]{32})$/i);
      if (font) {
        if (method !== 'GET') return json({ error: 'invalid_request' }, 405, ['GET']);
        return await serveFont(env.FONTS, font[1].toLowerCase());
      }
      return await env.ASSETS.fetch(request);
    } catch (error) {
      if (error instanceof ApiError) return json({ error: error.code }, error.status);
      console.error(error);
      return json({ error: 'server_error' }, 500);
    }
  },
} satisfies ExportedHandler<Env>;
