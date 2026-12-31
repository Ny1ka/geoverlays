import { describe, expect, it } from 'vitest';
import { rankRose, textBetween } from '../../src/client/animate';
import { countNewGames, updateSession, type SessionSnapshot } from '../../src/client/session';

const base: SessionSnapshot = { gamesPlayed: 100, gamesWon: 60, latestGames: [true, false, true, false, true], rank: { rankName: 'Gold II', rating: 684 }, rankSource: 'public' };
const start = updateSession(null, 'a', base, 0);

describe('counting text', () => {
  it('moves every number and lands on the final text', () => {
    expect(textBetween('990', '1,010', 0.5)).toBe('1,000');
    expect(textBetween('4\u20132 (67%)', '5\u20132 (71%)', 1)).toBe('5\u20132 (71%)');
  });

  it('crosses zero with the right sign', () => {
    expect(textBetween('+10', '\u221210', 0)).toBe('+10');
    expect(textBetween('+10', '\u221210', 0.75)).toBe('\u22125');
    expect(textBetween('+10', '\u221210', 1)).toBe('\u221210');
  });

  it('leaves text without numbers to the fade', () => {
    expect(textBetween('Gold I', 'Master IV', 0.5)).toBeNull();
  });
});

describe('rank changes', () => {
  it('only celebrates a move to a better rank', () => {
    const rank = (rankName: string) => ({ rankName, rating: 700 });
    expect(rankRose(rank('Gold I'), rank('Master IV'))).toBe(true);
    expect(rankRose(rank('Master IV'), rank('Gold I'))).toBe(false);
    expect(rankRose(rank('Gold I'), rank('Gold I'))).toBe(false);
    expect(rankRose(null, rank('Gold I'))).toBe(false);
    expect(rankRose(rank('Gold I'), null)).toBe(false);
  });
});

describe('new games to animate', () => {
  it('counts one and two games', () => {
    expect(countNewGames(null, start)).toBe(0);
    expect(countNewGames(start, updateSession(start, 'a', { ...base, gamesPlayed: 101, gamesWon: 61 }, 1))).toBe(1);
    expect(countNewGames(start, updateSession(start, 'a', { ...base, gamesPlayed: 102, gamesWon: 61 }, 1))).toBe(2);
  });

  it('counts a win on a streak that leaves the list looking the same', () => {
    const streak = { ...base, latestGames: [true, true, true, true, true] };
    const before = updateSession(null, 'a', streak, 0);
    expect(countNewGames(before, updateSession(before, 'a', { ...streak, gamesPlayed: 101, gamesWon: 61 }, 1))).toBe(1);
  });

  it('does not move twice when the list arrives before the totals', () => {
    const latestGames = [false, true, false, true, false];
    const listFirst = updateSession(start, 'a', { ...base, latestGames }, 1);
    const totalsSecond = updateSession(listFirst, 'a', { ...base, latestGames, gamesPlayed: 101 }, 2);
    expect(countNewGames(start, listFirst)).toBe(1);
    expect(countNewGames(listFirst, totalsSecond)).toBe(0);
  });

  it('moves two places for a loss and a win after a run of losses', () => {
    const losing = { ...base, latestGames: [false, false, false, false, false] };
    const before = updateSession(null, 'a', losing, 0);
    expect(countNewGames(before, updateSession(before, 'a', { ...losing, gamesPlayed: 102, gamesWon: 61, latestGames: [false, false, false, false, true] }, 1))).toBe(2);
  });

  it('corrects guessed results in place, then moves once for the next game', () => {
    const streak = { ...base, latestGames: [true, true, true, true, true] };
    const before = updateSession(null, 'a', streak, 0);
    const totalsFirst = updateSession(before, 'a', { ...streak, gamesPlayed: 102, gamesWon: 61 }, 1);
    const played = { ...base, gamesPlayed: 102, gamesWon: 61, latestGames: [true, true, true, true, false] };
    const listSecond = updateSession(totalsFirst, 'a', played, 2);
    expect(totalsFirst.recentGames).toEqual([true, true, true, false, true]);
    expect(listSecond.recentGames).toEqual(played.latestGames);
    expect(countNewGames(before, totalsFirst)).toBe(2);
    expect(countNewGames(totalsFirst, listSecond)).toBe(0);
    const nextTotals = updateSession(listSecond, 'a', { ...played, gamesPlayed: 103, gamesWon: 62 }, 3);
    const nextList = updateSession(nextTotals, 'a', { ...played, gamesPlayed: 103, gamesWon: 62, latestGames: [true, true, true, false, true] }, 4);
    expect(countNewGames(listSecond, nextTotals) + countNewGames(nextTotals, nextList)).toBe(1);
  });

  it('stays still for a new session with the same games', () => {
    expect(countNewGames(start, updateSession(start, 'b', base, 1))).toBe(0);
  });
});
