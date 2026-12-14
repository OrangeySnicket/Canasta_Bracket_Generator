import { describe, expect, it } from 'vitest';
import { generateTournamentSchedule } from '../bracketGenerator';
import type { GameFormat, SecretSchedule } from '../../types/tournament';

function makePlayerIds(count: number): string[] {
  return Array.from({ length: count }, (_, i) => `p${i + 1}`);
}

function assertScheduleInvariants(
  schedule: SecretSchedule,
  playerIds: string[],
  format: GameFormat,
) {
  const n = playerIds.length;
  const expectedTables = Math.floor(n / format);
  const expectedSittingByes = n % format;

  const gamesPlayed = new Map<string, number>();
  const sittingByes = new Map<string, number>();
  const playingByes = new Map<string, number>();
  const partnerPairs = new Map<string, number>();
  const metPairs = new Set<string>();

  for (const id of playerIds) {
    gamesPlayed.set(id, 0);
    sittingByes.set(id, 0);
    playingByes.set(id, 0);
  }

  for (const round of schedule.rounds) {
    expect(round.tables).toHaveLength(expectedTables);
    expect(round.sittingByePlayerIds).toHaveLength(expectedSittingByes);

    const seenInRound = new Set<string>();
    const activeInRound = new Set<string>();

    for (const byeId of round.sittingByePlayerIds) {
      expect(seenInRound.has(byeId)).toBe(false);
      seenInRound.add(byeId);
      sittingByes.set(byeId, (sittingByes.get(byeId) ?? 0) + 1);
    }

    for (const table of round.tables) {
      expect(table.teams).toHaveLength(format / 2);
      const tablePlayers: string[] = [];

      for (const team of table.teams) {
        expect(team.playerIds).toHaveLength(2);
        const [a, b] = team.playerIds;
        expect(a).not.toBe(b);
        const pairKey = [a, b].sort().join(':');
        partnerPairs.set(pairKey, (partnerPairs.get(pairKey) ?? 0) + 1);

        for (const pid of team.playerIds) {
          expect(seenInRound.has(pid)).toBe(false);
          seenInRound.add(pid);
          activeInRound.add(pid);
          tablePlayers.push(pid);
          gamesPlayed.set(pid, (gamesPlayed.get(pid) ?? 0) + 1);
        }
      }

      for (let i = 0; i < tablePlayers.length; i++) {
        for (let j = i + 1; j < tablePlayers.length; j++) {
          metPairs.add([tablePlayers[i], tablePlayers[j]].sort().join(':'));
        }
      }
    }

    // Every player accounted for exactly once per round
    expect(seenInRound.size).toBe(n);

    // Every Playing Bye player must be seated at a table (not sitting out!) and unique in round
    const roundPlayingByes = new Set<string>();
    for (const pbId of round.playingByePlayerIds) {
      expect(activeInRound.has(pbId)).toBe(true);
      expect(round.sittingByePlayerIds.includes(pbId)).toBe(false);
      expect(roundPlayingByes.has(pbId)).toBe(false);
      roundPlayingByes.add(pbId);
      playingByes.set(pbId, (playingByes.get(pbId) ?? 0) + 1);
    }
  }

  // Sitting byes balanced within +/- 1
  const sitCounts = Array.from(sittingByes.values());
  expect(Math.max(...sitCounts) - Math.min(...sitCounts)).toBeLessThanOrEqual(1);

  // Games played balanced within +/- 1
  const gameCounts = Array.from(gamesPlayed.values());
  expect(Math.max(...gameCounts) - Math.min(...gameCounts)).toBeLessThanOrEqual(1);

  // CRITICAL: Every player finishes with the EXACT SAME number of scored rounds!
  const scoredCounts = playerIds.map(
    (id) => (gamesPlayed.get(id) ?? 0) - (playingByes.get(id) ?? 0),
  );
  const firstScored = scoredCounts[0];
  for (const c of scoredCounts) {
    expect(c).toBe(firstScored);
  }
  expect(firstScored).toBe(schedule.summary.scoredRoundsPerPlayer);

  // Verify reported repeated partners matches actual
  let actualRepeats = 0;
  for (const count of partnerPairs.values()) {
    if (count > 1) actualRepeats += count - 1;
  }
  expect(actualRepeats).toBe(schedule.summary.repeatedPartnerCount);

  return { metPairs, actualRepeats, scoredCount: firstScored };
}

describe('generateTournamentSchedule', () => {
  it('solves constrained 12 players in 4-player mode with 0 partner repeats and 100% interaction quickly', () => {
    const ids = makePlayerIds(12);
    const schedule = generateTournamentSchedule({
      playerIds: ids,
      format: 4,
      maxRounds: 8,
      stopOnFullInteraction: true,
      seed: 42,
    });

    const { actualRepeats } = assertScheduleInvariants(schedule, ids, 4);
    expect(actualRepeats).toBe(0);
    expect(schedule.summary.achievedFullInteraction).toBe(true);
    expect(schedule.summary.totalRounds).toBeLessThanOrEqual(5);
    expect(schedule.summary.playingByesTotal).toBe(0);
    expect(schedule.summary.solveTimeMs).toBeLessThan(600);
  });

  it('solves constrained 18 players in 6-player mode with 0 partner repeats and 100% interaction quickly', () => {
    const ids = makePlayerIds(18);
    const schedule = generateTournamentSchedule({
      playerIds: ids,
      format: 6,
      maxRounds: 8,
      stopOnFullInteraction: true,
      seed: 99,
    });

    const { actualRepeats } = assertScheduleInvariants(schedule, ids, 6);
    expect(actualRepeats).toBe(0);
    expect(schedule.summary.achievedFullInteraction).toBe(true);
    expect(schedule.summary.totalRounds).toBeLessThanOrEqual(5);
    expect(schedule.summary.playingByesTotal).toBe(0);
    expect(schedule.summary.solveTimeMs).toBeLessThan(600);
  });

  it('handles irregular player counts with sitting byes and equalized scored rounds via Playing Byes (4-player)', () => {
    for (const n of [5, 6, 7, 9, 10, 11, 13, 14, 15]) {
      const ids = makePlayerIds(n);
      const schedule = generateTournamentSchedule({
        playerIds: ids,
        format: 4,
        maxRounds: 10,
        stopOnFullInteraction: true,
        seed: 100 + n,
      });

      const { actualRepeats } = assertScheduleInvariants(schedule, ids, 4);
      expect(actualRepeats).toBe(0);
      expect(schedule.summary.achievedFullInteraction).toBe(true);
    }
  });

  it('handles irregular player counts with sitting byes and equalized scored rounds via Playing Byes (6-player)', () => {
    for (const n of [7, 8, 9, 10, 11, 13, 14, 15, 16, 17, 19, 20]) {
      const ids = makePlayerIds(n);
      const schedule = generateTournamentSchedule({
        playerIds: ids,
        format: 6,
        maxRounds: 10,
        stopOnFullInteraction: true,
        seed: 200 + n,
      });

      const { actualRepeats } = assertScheduleInvariants(schedule, ids, 6);
      expect(actualRepeats).toBe(0);
      expect(schedule.summary.achievedFullInteraction).toBe(true);
    }
  });

  it('supports optional early-exit toggle for single-table 4-player and 6-player groups', () => {
    const ids4 = makePlayerIds(4);
    const earlyStop = generateTournamentSchedule({
      playerIds: ids4,
      format: 4,
      maxRounds: 3,
      stopOnFullInteraction: true,
      seed: 7,
    });
    expect(earlyStop.summary.totalRounds).toBe(1);
    expect(earlyStop.summary.achievedFullInteraction).toBe(true);

    const playAllThree = generateTournamentSchedule({
      playerIds: ids4,
      format: 4,
      maxRounds: 3,
      stopOnFullInteraction: false,
      seed: 7,
    });
    expect(playAllThree.summary.totalRounds).toBe(3);
    expect(playAllThree.summary.repeatedPartnerCount).toBe(0);

    // 4 rounds with 4 players mathematically requires a repeated partnership -> minimized + warning!
    const playFour = generateTournamentSchedule({
      playerIds: ids4,
      format: 4,
      maxRounds: 4,
      stopOnFullInteraction: false,
      seed: 7,
    });
    expect(playFour.summary.totalRounds).toBe(4);
    expect(playFour.summary.repeatedPartnerCount).toBe(2); // 1 table = 2 teams repeat once
    expect(playFour.summary.warnings.length).toBeGreaterThan(0);
  });

  it('scales cleanly to large tournaments (32 and 36 players) without hard caps or timeouts', () => {
    const ids32 = makePlayerIds(32);
    const schedule32 = generateTournamentSchedule({
      playerIds: ids32,
      format: 4,
      maxRounds: 8,
      stopOnFullInteraction: true,
      seed: 32,
    });
    assertScheduleInvariants(schedule32, ids32, 4);
    expect(schedule32.summary.tablesPerRound).toBe(8);
    expect(schedule32.summary.repeatedPartnerCount).toBe(0);

    const ids36 = makePlayerIds(36);
    const schedule36 = generateTournamentSchedule({
      playerIds: ids36,
      format: 6,
      maxRounds: 8,
      stopOnFullInteraction: true,
      seed: 36,
    });
    assertScheduleInvariants(schedule36, ids36, 6);
    expect(schedule36.summary.tablesPerRound).toBe(6);
    expect(schedule36.summary.repeatedPartnerCount).toBe(0);
  });

  it('strictly honors required Round 1 sitting byes for late-arriving guests up to the mathematical cap', () => {
    // 15 players in 4-player mode -> max 3 sitting byes in Round 1
    const ids15 = makePlayerIds(15);
    const lateThree = ['p2', 'p9', 'p15'];
    const sched15 = generateTournamentSchedule({
      playerIds: ids15,
      format: 4,
      maxRounds: 8,
      stopOnFullInteraction: true,
      requiredRound1ByePlayerIds: lateThree,
      seed: 1515,
    });
    assertScheduleInvariants(sched15, ids15, 4);
    expect(sched15.rounds[0].sittingByePlayerIds.sort()).toEqual(lateThree.slice().sort());
    expect(sched15.summary.repeatedPartnerCount).toBe(0);

    // 17 players in 4-player mode -> max 1 sitting bye in Round 1
    const ids17 = makePlayerIds(17);
    const sched17 = generateTournamentSchedule({
      playerIds: ids17,
      format: 4,
      maxRounds: 8,
      stopOnFullInteraction: true,
      requiredRound1ByePlayerIds: ['p17'],
      seed: 1717,
    });
    assertScheduleInvariants(sched17, ids17, 4);
    expect(sched17.rounds[0].sittingByePlayerIds).toEqual(['p17']);

    // 14 players in 6-player mode -> max 2 sitting byes in Round 1
    const ids14 = makePlayerIds(14);
    const lateTwo = ['p4', 'p12'];
    const sched14 = generateTournamentSchedule({
      playerIds: ids14,
      format: 6,
      maxRounds: 8,
      stopOnFullInteraction: true,
      requiredRound1ByePlayerIds: lateTwo,
      seed: 1414,
    });
    assertScheduleInvariants(sched14, ids14, 6);
    expect(sched14.rounds[0].sittingByePlayerIds.sort()).toEqual(lateTwo.slice().sort());
  });

  it('rejects required Round 1 sitting byes exceeding the mathematical sitting-bye cap', () => {
    // 15 players in 4p allows at most 3, not 4
    expect(() =>
      generateTournamentSchedule({
        playerIds: makePlayerIds(15),
        format: 4,
        maxRounds: 6,
        stopOnFullInteraction: true,
        requiredRound1ByePlayerIds: ['p1', 'p2', 'p3', 'p4'],
      }),
    ).toThrow(/Only 3 sitting byes exist/);

    // 16 players in 4p has 0 sitting byes
    expect(() =>
      generateTournamentSchedule({
        playerIds: makePlayerIds(16),
        format: 4,
        maxRounds: 6,
        stopOnFullInteraction: true,
        requiredRound1ByePlayerIds: ['p1'],
      }),
    ).toThrow(/Only 0 sitting byes exist/);
  });
});
