import type {
  Player,
  PlayerRoundBreakdown,
  PlayerStanding,
  PublicRound,
  TableAssignment,
  TableOutcome,
  TableScore,
} from '../types/tournament';

export function scoreKey(roundNumber: number, tableNumber: number): string {
  return `${roundNumber}:${tableNumber}`;
}

/**
 * Parse and validate an integer Canasta team score (supports negative numbers like -200).
 */
export function parseCanastaScore(raw: string): { valid: boolean; value: number | null; error?: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, value: null, error: 'Enter a score.' };
  }
  if (!/^-?\d+$/.test(trimmed)) {
    return { valid: false, value: null, error: 'Use whole numbers only (e.g. 5200 or -200).' };
  }
  const value = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(value) || value < -50000 || value > 100000) {
    return { valid: false, value: null, error: 'Enter a realistic Canasta score (-50,000 to 100,000).' };
  }
  return { valid: true, value };
}

/**
 * Evaluate the outcome of a single table from its team scores.
 * - Primary win: highest team score
 * - Margin of Victory (MOV): winning score minus runner-up score (algebraic; e.g., 5000 - (-200) = 5200)
 * - Exact first-place tie: split win (1 / tiedCount) and 0 MOV
 */
export function evaluateTableOutcome(
  table: TableAssignment,
  tableScore: TableScore,
): TableOutcome {
  const scores = tableScore.scores;
  if (scores.length !== table.teams.length || scores.length < 2) {
    throw new Error(
      `Table ${table.tableNumber} expected ${table.teams.length} team scores, got ${scores.length}.`,
    );
  }

  let maxScore = Number.NEGATIVE_INFINITY;
  for (const s of scores) {
    if (s > maxScore) maxScore = s;
  }

  const winningTeamIndices: number[] = [];
  for (let i = 0; i < scores.length; i++) {
    if (scores[i] === maxScore) winningTeamIndices.push(i);
  }

  const isTie = winningTeamIndices.length > 1;
  if (isTie) {
    return {
      tableNumber: table.tableNumber,
      winningTeamIndices,
      isTie: true,
      winningScore: maxScore,
      runnerUpScore: maxScore,
      marginOfVictory: 0,
      winShare: 1 / winningTeamIndices.length,
    };
  }

  let runnerUpScore = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < scores.length; i++) {
    if (i !== winningTeamIndices[0] && scores[i] > runnerUpScore) {
      runnerUpScore = scores[i];
    }
  }

  return {
    tableNumber: table.tableNumber,
    winningTeamIndices,
    isTie: false,
    winningScore: maxScore,
    runnerUpScore,
    marginOfVictory: maxScore - runnerUpScore,
    winShare: 1,
  };
}

/**
 * Compute live/final standings strictly from FINALIZED rounds whose Playing Byes have been revealed.
 * Active/in-progress rounds are NEVER included so unrevealed Playing Byes can never leak through standings.
 */
export function computeStandings(
  players: Player[],
  rounds: PublicRound[],
  tableScores: Record<string, TableScore>,
): PlayerStanding[] {
  const finalizedRounds = rounds
    .filter((r) => r.status === 'finalized' && r.playingByesRevealed)
    .sort((a, b) => a.roundNumber - b.roundNumber);

  const standingsMap = new Map<string, PlayerStanding>();
  for (const p of players) {
    standingsMap.set(p.id, {
      rank: 1,
      isTiedRank: false,
      playerId: p.id,
      playerName: p.name,
      wins: 0,
      marginOfVictory: 0,
      scoredGames: 0,
      playingByesCount: 0,
      sittingByesCount: 0,
      roundBreakdowns: [],
    });
  }

  for (const round of finalizedRounds) {
    const playingByeSet = new Set(round.revealedPlayingByePlayerIds);

    for (const playerId of round.sittingByePlayerIds) {
      const entry = standingsMap.get(playerId);
      if (!entry) continue;
      entry.sittingByesCount += 1;
      entry.roundBreakdowns.push({
        roundNumber: round.roundNumber,
        status: 'sitting_bye',
        isPlayingBye: false,
        isSittingBye: true,
        tableNumber: null,
        partnerId: null,
        opponentIds: [],
        teamScore: null,
        opponentScores: [],
        winsAwarded: 0,
        marginAwarded: 0,
        rawTableMargin: 0,
      });
    }

    for (const table of round.tables) {
      const tScore = tableScores[scoreKey(round.roundNumber, table.tableNumber)];
      if (!tScore) continue;
      const outcome = evaluateTableOutcome(table, tScore);

      for (const team of table.teams) {
        const teamScore = tScore.scores[team.teamIndex];
        const opponentTeams = table.teams.filter((ot) => ot.teamIndex !== team.teamIndex);
        const opponentIds = opponentTeams.flatMap((ot) => ot.playerIds);
        const opponentScores = opponentTeams.map((ot) => tScore.scores[ot.teamIndex]);
        const teamWon = outcome.winningTeamIndices.includes(team.teamIndex);

        for (let idx = 0; idx < team.playerIds.length; idx++) {
          const playerId = team.playerIds[idx];
          const partnerId = team.playerIds[1 - idx];
          const entry = standingsMap.get(playerId);
          if (!entry) continue;

          const isPlayingBye = playingByeSet.has(playerId);

          let winsAwarded = 0;
          let marginAwarded = 0;
          let status: PlayerRoundBreakdown['status'];

          if (isPlayingBye) {
            entry.playingByesCount += 1;
            if (teamWon && outcome.isTie) status = 'playing_bye_tie';
            else if (teamWon) status = 'playing_bye_win';
            else status = 'playing_bye_loss';
          } else {
            entry.scoredGames += 1;
            if (teamWon && outcome.isTie) {
              status = 'tie';
              winsAwarded = outcome.winShare;
              marginAwarded = 0;
            } else if (teamWon) {
              status = 'win';
              winsAwarded = 1;
              marginAwarded = outcome.marginOfVictory;
            } else {
              status = 'loss';
              winsAwarded = 0;
              marginAwarded = 0;
            }
            entry.wins += winsAwarded;
            entry.marginOfVictory += marginAwarded;
          }

          entry.roundBreakdowns.push({
            roundNumber: round.roundNumber,
            status,
            isPlayingBye,
            isSittingBye: false,
            tableNumber: table.tableNumber,
            partnerId,
            opponentIds,
            teamScore,
            opponentScores,
            winsAwarded,
            marginAwarded,
            rawTableMargin: teamWon ? outcome.marginOfVictory : 0,
          });
        }
      }
    }
  }

  const sorted = Array.from(standingsMap.values()).sort((a, b) => {
    if (Math.abs(b.wins - a.wins) > 1e-9) return b.wins - a.wins;
    if (b.marginOfVictory !== a.marginOfVictory) return b.marginOfVictory - a.marginOfVictory;
    return a.playerName.localeCompare(b.playerName);
  });

  // Assign competition ranks (1, 1, 3...) when wins and MOV are identical
  for (let i = 0; i < sorted.length; i++) {
    if (i === 0) {
      sorted[i].rank = 1;
    } else {
      const prev = sorted[i - 1];
      const sameRecord =
        Math.abs(sorted[i].wins - prev.wins) <= 1e-9 &&
        sorted[i].marginOfVictory === prev.marginOfVictory;
      if (sameRecord) {
        sorted[i].rank = prev.rank;
        sorted[i].isTiedRank = true;
        prev.isTiedRank = true;
      } else {
        sorted[i].rank = i + 1;
      }
    }
  }

  return sorted;
}

export function formatWins(wins: number): string {
  if (Math.abs(wins - Math.round(wins)) < 1e-9) {
    return String(Math.round(wins));
  }
  return wins.toFixed(2).replace(/0$/, '');
}

export function formatScore(score: number): string {
  return score.toLocaleString('en-US');
}
