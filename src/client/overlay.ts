import type { OverlayState } from '../shared/types';
import { FULL_SIZES } from './cards';
import { drawCard } from './compose';
import { applyFont } from './fonts';
import { sessionStats, updateSession, type Session } from './session';

const FOUR_HOURS = 4 * 60 * 60 * 1000;
const overlayId = new URLSearchParams(location.search).get('id') ?? '';
const overlay = document.getElementById('overlay')!;
const sessionKey = `rank-overlay-session-${overlayId}`;
const stateKey = `rank-overlay-state-${overlayId}`;
const openedAt = Date.now();

let layout: OverlayState['settings']['layout'] = 'halo';
let session: Session | null = null;
let drawnCard = '';
let drawnFont = 'library:geist';
let failures = 0;

function fitToSource() {
  overlay.style.zoom = '1';
  const [fullWidth, fullHeight] = FULL_SIZES[layout];
  overlay.style.zoom = String(Math.min(innerWidth / Math.max(fullWidth, overlay.offsetWidth), innerHeight / Math.max(fullHeight, overlay.offsetHeight)));
}

async function showState(state: OverlayState, isLive: boolean) {
  const { settings, player } = state;
  const rank = player.rank ?? settings.manualRank;
  const previousSession = session;
  const nextSession = updateSession(session, state.sessionId, { ...player, rank, rankSource: player.rank ? 'public' : settings.manualRank ? 'manual' : 'none' }, Date.now());
  if (isLive) {
    session = nextSession;
    try {
      localStorage.setItem(sessionKey, JSON.stringify(session));
    } catch {}
  }

  const font = `${settings.font.source}:${settings.font.id}`;
  if (font !== drawnFont) {
    try {
      await applyFont(overlay, settings.font);
      drawnFont = font;
      fitToSource();
    } catch {
      await applyFont(overlay, { source: 'library', id: 'geist' });
      drawnFont = 'library:geist';
    }
  }

  const stats = sessionStats(nextSession, rank);
  const { gamesPlayed, gamesWon, latestGames, ...profile } = player;
  const nextCard = JSON.stringify([settings, profile, stats]);
  if (nextCard === drawnCard) return;

  if (player.avatarUrl) {
    const picture = new Image();
    picture.src = player.avatarUrl;
    await Promise.race([picture.decode().catch(() => {}), new Promise((resolve) => setTimeout(resolve, 5000))]);
  }

  const hasNewGame = drawnCard !== '' && layout === settings.layout && previousSession?.sessionId === nextSession.sessionId && nextSession.games > previousSession.games;
  layout = settings.layout;
  drawCard(overlay, settings, profile, rank, stats);
  drawnCard = nextCard;
  fitToSource();

  if (hasNewGame && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const timing = { duration: 400, easing: 'ease-out' };
    overlay.querySelector('.halo .ring > svg')?.animate([{ transform: 'rotate(72deg)' }, { transform: 'rotate(0deg)' }], timing);
    overlay.querySelector('.climb .graph svg')?.animate([{ clipPath: `inset(-20px ${5 + 90 / stats.recentGames.length}% -20px -20px)` }, { clipPath: 'inset(-20px -20px -20px -20px)' }], timing);
    overlay.querySelector('.climb .dot.latest')?.animate([{ opacity: 0 }, { opacity: 0, offset: 0.6 }, { opacity: 1 }], timing);
    overlay.querySelector('.classic .pill.latest')?.animate([{ transform: 'scaleX(0)', transformOrigin: 'left' }, { transform: 'scaleX(1)', transformOrigin: 'left' }], timing);
  }
}

async function poll() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  let waitSeconds: number;
  try {
    const response = await fetch(`/api/overlays/${encodeURIComponent(overlayId)}/state`, { cache: 'no-store', signal: controller.signal });
    if (!response.ok) throw new Error(`State request failed with ${response.status}`);
    const state = (await response.json()) as OverlayState;
    await showState(state, true);
    try {
      localStorage.setItem(stateKey, JSON.stringify(state));
    } catch {}
    failures = 0;
    waitSeconds = Date.now() - openedAt < FOUR_HOURS ? Math.min(60, state.nextPollSeconds) : state.nextPollSeconds;
  } catch (error) {
    console.warn(error);
    waitSeconds = Math.min(600, (drawnCard ? 60 : 5) * 2 ** failures);
    failures += 1;
  }
  clearTimeout(timeout);
  setTimeout(poll, waitSeconds * 1000);
}

async function start() {
  try {
    session = JSON.parse(localStorage.getItem(sessionKey) ?? 'null');
    const lastState = JSON.parse(localStorage.getItem(stateKey) ?? 'null') as OverlayState | null;
    if (lastState) await showState(lastState, false);
  } catch (error) {
    console.warn(error);
  }
  await poll();
}

addEventListener('resize', fitToSource);
document.fonts.ready.then(fitToSource);
if (overlayId) start();
