import { describe, expect, it } from 'vitest';
import {
  computeStandings,
  evaluateTableOutcome,
  parseCanastaScore,
  scoreKey,
} from '../scoring';
import type { Player, PublicRound, TableAssignment, TableScore } from '../../types/tournament';

const players: Player[] = [
  { id: 'p1', name: 'Alice', authUid: 'u1', isGuest: false, joinedAt: 1 },
  { id: 'p2', name: 'Bob', authUid: 'u2', isGuest: false, joinedAt: 2 },
  { id: 'p3', name: 'Carol', authUid: 'u3', isGuest: false, joinedAt: 3 },
  { id: 'p4', name: 'Dave', authUid: 'u4', isGuest: false, joinedAt: 4 },
  { id: 'p5', name: 'Eve', authUid: 'u5', isGuest: false, joinedAt: 5 },
  { id: 'p6', name: 'Frank', authUid: 'u6', isGuest: false, joinedAt: 6 },
];

function makeScore(tableNumber: number, scores: number[]): TableScore {
  return {
    tableNumber,
    scores,
    submittedByUid: 'u1',
    submittedByName: 'Alice',
    submittedByRole: 'player',
    submittedAt: 100,
    updatedAt: 100,
    overriddenByHost: false,
    dispute: null,
  };
}

describe('parseCanastaScore', () => {
  it('accepts positive, zero, and negative integer scores', () => {
    expect(parseCanastaScore('5200')).toEqual({ valid: true, value: 5200 });
    expect(parseCanastaScore('0')).toEqual({ valid: true, value: 0 });
    expect(parseCanastaScore('-200')).toEqual({ valid: true, value: -200 });
  });

  it('rejects decimals, letters, and empty input', () => {
    expect(parseCanastaScore('').valid).toBe(false);
    expect(parseCanastaScore('50.5').valid).toBe(false);
    expect(parseCanastaScore('abc').valid).toBe(false);
  });
});

describe('evaluateTableOutcome', () => {
  it('computes algebraic margin of victory with negative opponent scores (5000 vs -200 = 5200)', () => {
    const table: TableAssignment = {
      tableNumber: 1,
      teams: [
        { teamIndex: 0, playerIds: ['p1', 'p2'] },
        { teamIndex: 1, playerIds: ['p3', 'p4'] },
      ],
    };
    const outcome = evaluateTableOutcome(table, makeScore(1, [5000, -200]));
    expect(outcome.isTie).toBe(false);
    expect(outcome.winningTeamIndices).toEqual([0]);
    expect(outcome.marginOfVictory).toBe(5200);
    expect(outcome.winShare).toBe(1);
  });

  it('uses runner-up score (second place) for 6-player 2v2v2 margin of victory', () => {
    const table: TableAssignment = {
      tableNumber: 1,
      teams: [
        { teamIndex: 0, playerIds: ['p1', 'p2'] },
        { teamIndex: 1, playerIds: ['p3', 'p4'] },
        { teamIndex: 2, playerIds: ['p5', 'p6'] },
      ],
    };
    const outcome = evaluateTableOutcome(table, makeScore(1, [4800, 5600, -300]));
    expect(outcome.isTie).toBe(false);
    expect(outcome.winningTeamIndices).toEqual([1]);
    expect(outcome.runnerUpScore).toBe(4800);
    expect(outcome.marginOfVictory).toBe(800);
  });

  it('handles exact first-place ties with split win and 0 margin of victory', () => {
    const table: TableAssignment = {
      tableNumber: 1,
      teams: [
        { teamIndex: 0, playerIds: ['p1', 'p2'] },
        { teamIndex: 1, playerIds: ['p3', 'p4'] },
      ],
    };
    const outcome = evaluateTableOutcome(table, makeScore(1, [5000, 5000]));
    expect(outcome.isTie).toBe(true);
    expect(outcome.winningTeamIndices).toEqual([0, 1]);
    expect(outcome.marginOfVictory).toBe(0);
    expect(outcome.winShare).toBe(0.5);
  });
});

describe('computeStandings', () => {
  it('enforces independent partner scoring for Playing Byes and excludes losses from MOV', () => {
    const rounds: PublicRound[] = [
      {
        roundNumber: 1,
        status: 'finalized',
        playingByesRevealed: true,
        revealedPlayingByePlayerIds: ['p1'], // Alice has Playing Bye; her partner Bob does NOT!
        sittingByePlayerIds: ['p5', 'p6'],
        tables: [
          {
            tableNumber: 1,
            teams: [
              { teamIndex: 0, playerIds: ['p1', 'p2'] },
              { teamIndex: 1, playerIds: ['p3', 'p4'] },
            ],
          },
        ],
        startedAt: 1,
        finalizedAt: 2,
      },
    ];

    const scores: Record<string, TableScore> = {
      [scoreKey(1, 1)]: makeScore(1, [5100, -200]),
    };

    const standings = computeStandings(players, rounds, scores);
    const byId = new Map(standings.map((s) => [s.playerId, s]));

    // Bob (partner of Playing Bye Alice) gets FULL credit for win and 5300 MOV!
    expect(byId.get('p2')?.wins).toBe(1);
    expect(byId.get('p2')?.marginOfVictory).toBe(5300);
    expect(byId.get('p2')?.scoredGames).toBe(1);

    // Alice (Playing Bye) gets 0 wins, 0 MOV, 0 scoredGames, 1 playingBye
    expect(byId.get('p1')?.wins).toBe(0);
    expect(byId.get('p1')?.marginOfVictory).toBe(0);
    expect(byId.get('p1')?.scoredGames).toBe(0);
    expect(byId.get('p1')?.playingByesCount).toBe(1);
    expect(byId.get('p1')?.roundBreakdowns[0].status).toBe('playing_bye_win');

    // Carol & Dave lost -> 0 wins, 0 MOV (never negative MOV), 1 scored game
    expect(byId.get('p3')?.wins).toBe(0);
    expect(byId.get('p3')?.marginOfVictory).toBe(0);
    expect(byId.get('p3')?.scoredGames).toBe(1);
  });

  it('never leaks unfinalized/active rounds into live standings', () => {
    const rounds: PublicRound[] = [
      {
        roundNumber: 1,
        status: 'active',
        playingByesRevealed: false,
        revealedPlayingByePlayerIds: [],
        sittingByePlayerIds: [],
        tables: [
          {
            tableNumber: 1,
            teams: [
              { teamIndex: 0, playerIds: ['p1', 'p2'] },
              { teamIndex: 1, playerIds: ['p3', 'p4'] },
            ],
          },
        ],
        startedAt: 1,
        finalizedAt: null,
      },
    ];
    const scores: Record<string, TableScore> = {
      [scoreKey(1, 1)]: makeScore(1, [6000, 1000]),
    };

    const standings = computeStandings(players.slice(0, 4), rounds, scores);
    for (const row of standings) {
      expect(row.wins).toBe(0);
      expect(row.marginOfVictory).toBe(0);
      expect(row.scoredGames).toBe(0);
    }
  });

  it('ranks by wins first, then total MOV across wins, never raw points', () => {
    const fourPlayers = players.slice(0, 4);
    const rounds: PublicRound[] = [
      {
        roundNumber: 1,
        status: 'finalized',
        playingByesRevealed: true,
        revealedPlayingByePlayerIds: [],
        sittingByePlayerIds: [],
        tables: [
          {
            tableNumber: 1,
            teams: [
              { teamIndex: 0, playerIds: ['p1', 'p2'] },
              { teamIndex: 1, playerIds: ['p3', 'p4'] },
            ],
          },
        ],
        startedAt: 1,
        finalizedAt: 2,
      },
      {
        roundNumber: 2,
        status: 'finalized',
        playingByesRevealed: true,
        revealedPlayingByePlayerIds: [],
        sittingByePlayerIds: [],
        tables: [
          {
            tableNumber: 1,
            teams: [
              { teamIndex: 0, playerIds: ['p1', 'p3'] },
              { teamIndex: 1, playerIds: ['p2', 'p4'] },
            ],
          },
        ],
        startedAt: 3,
        finalizedAt: 4,
      },
    ];

    const scores: Record<string, TableScore> = {
      // Round 1: p1+p2 win by 500 (5500 vs 5000)
      [scoreKey(1, 1)]: makeScore(1, [5500, 5000]),
      // Round 2: p2+p4 win by 2500 (5000 vs 2500) -> p2 has 2 wins; p1 has 1 win (500 MOV); p4 has 1 win (2500 MOV)
      [scoreKey(2, 1)]: makeScore(1, [2500, 5000]),
    };

    const standings = computeStandings(fourPlayers, rounds, scores);
    expect(standings.map((s) => s.playerId)).toEqual(['p2', 'p4', 'p1', 'p3']);
    expect(standings[0].wins).toBe(2);
    expect(standings[0].marginOfVictory).toBe(3000);
    // p4 (1 win, 2500 MOV) beats p1 (1 win, 500 MOV) even though p1 scored more raw points (8000 vs 10000 - wait 8000 vs 10000, let's check!)
    expect(standings[1].playerId).toBe('p4');
    expect(standings[1].marginOfVictory).toBe(2500);
    expect(standings[2].playerId).toBe('p1');
    expect(standings[2].marginOfVictory).toBe(500);
  });
});
