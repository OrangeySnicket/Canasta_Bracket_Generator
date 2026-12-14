import { describe, expect, it } from 'vitest';
import { generateTournamentSchedule } from '../bracketGenerator';
import { computeSchedulePreviewStats } from '../scheduleStats';
import type { Player } from '../../types/tournament';

function makePlayers(count: number): Player[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `p${i + 1}`,
    name: `Player ${i + 1}`,
    authUid: null,
    isGuest: true,
    requireRound1Bye: false,
    joinedAt: i + 1,
  }));
}

describe('computeSchedulePreviewStats', () => {
  it('computes accurate pairwise interaction histogram and per-player stats without leaking playing byes', () => {
    const players = makePlayers(9);
    const schedule = generateTournamentSchedule({
      playerIds: players.map((p) => p.id),
      format: 4,
      maxRounds: 8,
      stopOnFullInteraction: true,
      requiredRound1ByePlayerIds: ['p9'],
      seed: 909,
    });

    const stats = computeSchedulePreviewStats(schedule, players);

    // 9 players -> 9*8/2 = 36 unique unordered pairs
    expect(stats.totalPairs).toBe(36);
    const histSum = stats.meetingHistogram.reduce((sum, b) => sum + b.pairCount, 0);
    expect(histSum).toBe(36);
    expect(stats.unmetPairsCount).toBe(0);
    expect(stats.repeatedPartners).toHaveLength(0);

    // Player 9 was marked for Round 1 Sitting Bye
    const p9 = stats.playerSummaries.find((s) => s.playerId === 'p9');
    expect(p9?.round1SittingBye).toBe(true);
    expect(p9?.uniquePeersMet).toBe(8);

    // Confirm no playing bye fields exist on preview stats
    expect(JSON.stringify(stats)).not.toContain('playingBye');
  });

  it('flags unmet pairs and repeated teammates clearly for host review', () => {
    // 12 players with maxRounds=2 cannot reach 100% interaction -> unmet pairs flagged
    const players12 = makePlayers(12);
    const shortSched = generateTournamentSchedule({
      playerIds: players12.map((p) => p.id),
      format: 4,
      maxRounds: 2,
      stopOnFullInteraction: true,
      seed: 12,
    });
    const shortStats = computeSchedulePreviewStats(shortSched, players12);
    expect(shortStats.unmetPairsCount).toBeGreaterThan(0);
    expect(shortStats.flags.some((f) => f.title.includes('Never Share a Table'))).toBe(true);

    // 4 players with maxRounds=4 and stopOnFullInteraction=false forces repeated partnerships
    const players4 = makePlayers(4);
    const forcedRepeatSched = generateTournamentSchedule({
      playerIds: players4.map((p) => p.id),
      format: 4,
      maxRounds: 4,
      stopOnFullInteraction: false,
      seed: 44,
    });
    const repeatStats = computeSchedulePreviewStats(forcedRepeatSched, players4);
    expect(repeatStats.repeatedPartners.length).toBeGreaterThan(0);
    expect(repeatStats.flags.some((f) => f.title.includes('Repeated Partnership'))).toBe(true);
  });
});
