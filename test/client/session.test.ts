import { describe, expect, it } from 'vitest';
import { sessionStats, updateSession, type SessionSnapshot } from '../../src/client/session';

const HOUR = 60 * 60 * 1000;
const base: SessionSnapshot = { gamesPlayed: 100, gamesWon: 60, latestGames: [true, false, true, false, true], rank: { rankName: 'Gold II', rating: 684 }, rankSource: 'public' };

describe('session tracking', () => {
  it('starts at zero and keeps the last five games', () => {
    const session = updateSession(null, 'a', base, 0);
    expect(sessionStats(session, base.rank)).toEqual({ wins: 0, losses: 0, sessionChange: 0, recentGames: base.latestGames });
  });

  it('counts a win when only the totals move', () => {
    const start = updateSession(null, 'a', base, 0);
    const next = { ...base, gamesPlayed: 101, gamesWon: 61, rank: { rankName: 'Gold II', rating: 703 } };
    expect(sessionStats(updateSession(start, 'a', next, 1), next.rank)).toEqual({ wins: 1, losses: 0, sessionChange: 19, recentGames: [false, true, false, true, true] });
  });

  it('does not count a game twice when the list updates before or after the totals', () => {
    const start = updateSession(null, 'a', base, 0);
    const newList = [false, true, false, true, false];
    const totalsFirst = updateSession(start, 'a', { ...base, gamesPlayed: 101 }, 1);
    const listSecond = updateSession(totalsFirst, 'a', { ...base, gamesPlayed: 101, latestGames: newList }, 2);
    expect(listSecond.recentGames).toEqual(newList);
    const listFirst = updateSession(start, 'a', { ...base, latestGames: newList }, 1);
    const totalsSecond = updateSession(listFirst, 'a', { ...base, gamesPlayed: 101, latestGames: newList }, 2);
    expect(totalsSecond.recentGames).toEqual(newList);
    expect(sessionStats(totalsSecond, base.rank)).toMatchObject({ wins: 0, losses: 1 });
  });

  it('counts two games finishing between checks', () => {
    const start = updateSession(null, 'a', base, 0);
    const next = { ...base, gamesPlayed: 102, gamesWon: 61, latestGames: [true, false, true, true, false] };
    const session = updateSession(start, 'a', next, 1);
    expect(sessionStats(session, base.rank)).toMatchObject({ wins: 1, losses: 1, recentGames: next.latestGames });
  });

  it('resets for a new session id and after 12 hours without a game, but not at 11', () => {
    const start = updateSession(null, 'a', base, 0);
    const played = { ...base, gamesPlayed: 103, gamesWon: 62 };
    const session = updateSession(start, 'a', played, HOUR);
    expect(updateSession(session, 'b', played, HOUR + 1).startGames).toBe(103);
    expect(updateSession(session, 'a', played, 12 * HOUR).startGames).toBe(100);
    expect(updateSession(session, 'a', played, 14 * HOUR).startGames).toBe(103);
  });

  it('ignores totals that briefly go backwards', () => {
    const start = updateSession(null, 'a', base, 0);
    const dipped = updateSession(start, 'a', { ...base, gamesPlayed: 0, gamesWon: 0 }, 1);
    expect(sessionStats(updateSession(dipped, 'a', base, 2), base.rank)).toMatchObject({ wins: 0, losses: 0 });
  });

  it('starts counting rating once a rating appears and never jumps when the rank source changes', () => {
    const unranked = updateSession(null, 'a', { ...base, rank: null, rankSource: 'none' }, 0);
    const placed = updateSession(unranked, 'a', base, 1);
    expect(sessionStats(placed, base.rank).sessionChange).toBe(0);
    const manual = { rankName: 'Silver I', rating: 500 };
    const typed = updateSession(null, 'a', { ...base, rank: manual, rankSource: 'manual' }, 0);
    expect(sessionStats(updateSession(typed, 'a', base, 1), base.rank).sessionChange).toBe(0);
  });
});
