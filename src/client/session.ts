import type { PlayerSnapshot, Rank } from '../shared/types';

const TWELVE_HOURS = 12 * 60 * 60 * 1000;

export type SessionSnapshot = Pick<PlayerSnapshot, 'gamesPlayed' | 'gamesWon' | 'latestGames'> & { rank: Rank | null; rankSource: 'public' | 'manual' | 'none' };

export type Session = {
  sessionId: string;
  startGames: number;
  startWins: number;
  startTotal: number | null;
  rankSource: SessionSnapshot['rankSource'];
  games: number;
  wins: number;
  latestGames: boolean[];
  recentGames: boolean[];
  listIsAhead: boolean;
  lastGameAt: number;
};

export function updateSession(saved: Session | null, sessionId: string, snapshot: SessionSnapshot, now: number): Session {
  const total = snapshot.rank?.rating ?? null;
  const isExpired = saved !== null && now - saved.lastGameAt > TWELVE_HOURS;
  if (!saved || saved.sessionId !== sessionId || isExpired) {
    return {
      sessionId,
      startGames: snapshot.gamesPlayed,
      startWins: snapshot.gamesWon,
      startTotal: total,
      rankSource: snapshot.rankSource,
      games: snapshot.gamesPlayed,
      wins: snapshot.gamesWon,
      latestGames: snapshot.latestGames,
      recentGames: snapshot.latestGames,
      listIsAhead: false,
      lastGameAt: now,
    };
  }

  const newGames = Math.max(0, snapshot.gamesPlayed - saved.games);
  const newWins = Math.min(newGames, Math.max(0, snapshot.gamesWon - saved.wins));
  const listChanged = JSON.stringify(snapshot.latestGames) !== JSON.stringify(saved.latestGames);
  const newResults: boolean[] = [...Array(newGames - newWins).fill(false), ...Array(newWins).fill(true)];
  const sourceChanged = snapshot.rankSource !== 'none' && snapshot.rankSource !== saved.rankSource;
  return {
    ...saved,
    startTotal: sourceChanged ? total : saved.startTotal ?? total,
    rankSource: snapshot.rankSource === 'none' ? saved.rankSource : snapshot.rankSource,
    games: Math.max(saved.games, snapshot.gamesPlayed),
    wins: Math.max(saved.wins, snapshot.gamesWon),
    latestGames: snapshot.latestGames,
    recentGames: listChanged || saved.listIsAhead ? snapshot.latestGames : [...saved.recentGames, ...newResults].slice(-5),
    listIsAhead: newGames === 0 && (saved.listIsAhead || listChanged),
    lastGameAt: newGames > 0 ? now : saved.lastGameAt,
  };
}

export function countNewGames(previous: Session | null, next: Session) {
  if (!previous) return 0;
  const previousGames = JSON.stringify(previous.recentGames);
  const nextGames = JSON.stringify(next.recentGames);
  if (previous.sessionId === next.sessionId && !previous.listIsAhead) {
    const newGames = next.games - previous.games;
    if (newGames > 0) return Math.min(5, newGames);
    if (previousGames !== JSON.stringify(previous.latestGames)) return 0;
  }
  if (previousGames === nextGames) return 0;
  for (let count = 1; count < next.recentGames.length; count += 1) {
    if (JSON.stringify([...previous.recentGames, ...next.recentGames.slice(-count)].slice(-5)) === nextGames) return count;
  }
  return next.recentGames.length;
}

export function sessionStats(session: Session, rank: Rank | null) {
  const games = Math.max(0, session.games - session.startGames);
  const wins = Math.min(games, Math.max(0, session.wins - session.startWins));
  const total = rank?.rating ?? null;
  return {
    wins,
    losses: games - wins,
    sessionChange: total === null || session.startTotal === null ? 0 : total - session.startTotal,
    recentGames: session.recentGames,
  };
}
