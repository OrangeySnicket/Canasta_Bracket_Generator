import type { Player, SecretSchedule } from '../types/tournament';

export interface PairInteractionEntry {
  playerAId: string;
  playerAName: string;
  playerBId: string;
  playerBName: string;
  sharedTables: number;
  timesAsPartners: number;
  timesAsOpponents: number;
}

export interface PlayerInteractionSummary {
  playerId: string;
  playerName: string;
  uniquePeersMet: number;
  totalPossiblePeers: number;
  sittingByes: number;
  round1SittingBye: boolean;
  maxMeetingsWithOnePeer: number;
  topPeerName: string | null;
}

export interface DiscrepancyFlag {
  severity: 'warn' | 'error';
  title: string;
  detail: string;
}

export interface SchedulePreviewStats {
  totalPairs: number;
  unmetPairsCount: number;
  /** Histogram mapping "shared tables count" -> number of unordered player pairs */
  meetingHistogram: Array<{ count: number; pairCount: number }>;
  minPairMeetings: number;
  maxPairMeetings: number;
  avgPairMeetings: number;
  maxOpponentRepeats: number;
  repeatedPartners: PairInteractionEntry[];
  highRepeatPairs: PairInteractionEntry[];
  unmetPairsSample: PairInteractionEntry[];
  playerSummaries: PlayerInteractionSummary[];
  flags: DiscrepancyFlag[];
}

/**
 * Computes rich pairwise interaction and fairness diagnostics for the Host's pre-launch
 * schedule preview.
 *
 * PRIVACY GUARANTEE: Intentionally ignores `playingByePlayerIds` completely so Blind Playing
 * Byes are never exposed or hinted in the preview statistics.
 */
export function computeSchedulePreviewStats(
  schedule: SecretSchedule,
  players: Player[],
): SchedulePreviewStats {
  const n = players.length;
  const idxById = new Map(players.map((p, i) => [p.id, i]));
  const sharedCount = new Int32Array(n * n);
  const partnerCount = new Int32Array(n * n);
  const oppCount = new Int32Array(n * n);
  const sittingByes = new Int32Array(n);
  const round1ByeSet = new Set<string>(schedule.rounds[0]?.sittingByePlayerIds ?? []);

  for (const round of schedule.rounds) {
    for (const byeId of round.sittingByePlayerIds) {
      const idx = idxById.get(byeId);
      if (idx !== undefined) sittingByes[idx] += 1;
    }

    for (const table of round.tables) {
      const seatIndices: number[] = [];
      for (const team of table.teams) {
        const a = idxById.get(team.playerIds[0]);
        const b = idxById.get(team.playerIds[1]);
        if (a !== undefined && b !== undefined) {
          partnerCount[a * n + b] += 1;
          partnerCount[b * n + a] += 1;
        }
        if (a !== undefined) seatIndices.push(a);
        if (b !== undefined) seatIndices.push(b);
      }

      for (let i = 0; i < seatIndices.length; i++) {
        for (let j = i + 1; j < seatIndices.length; j++) {
          const u = seatIndices[i];
          const v = seatIndices[j];
          sharedCount[u * n + v] += 1;
          sharedCount[v * n + u] += 1;
        }
      }

      for (let t1 = 0; t1 < table.teams.length; t1++) {
        for (let t2 = t1 + 1; t2 < table.teams.length; t2++) {
          for (const p1 of table.teams[t1].playerIds) {
            const u = idxById.get(p1);
            if (u === undefined) continue;
            for (const p2 of table.teams[t2].playerIds) {
              const v = idxById.get(p2);
              if (v === undefined) continue;
              oppCount[u * n + v] += 1;
              oppCount[v * n + u] += 1;
            }
          }
        }
      }
    }
  }

  const totalPairs = (n * (n - 1)) / 2;
  const histMap = new Map<number, number>();
  let minPairMeetings = totalPairs > 0 ? Number.POSITIVE_INFINITY : 0;
  let maxPairMeetings = 0;
  let sumPairMeetings = 0;
  let maxOpponentRepeats = 0;

  const allPairs: PairInteractionEntry[] = [];
  const repeatedPartners: PairInteractionEntry[] = [];
  const unmetPairs: PairInteractionEntry[] = [];

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const shared = sharedCount[i * n + j];
      const part = partnerCount[i * n + j];
      const opp = oppCount[i * n + j];

      histMap.set(shared, (histMap.get(shared) ?? 0) + 1);
      if (shared < minPairMeetings) minPairMeetings = shared;
      if (shared > maxPairMeetings) maxPairMeetings = shared;
      sumPairMeetings += shared;
      if (opp > maxOpponentRepeats) maxOpponentRepeats = opp;

      const entry: PairInteractionEntry = {
        playerAId: players[i].id,
        playerAName: players[i].name,
        playerBId: players[j].id,
        playerBName: players[j].name,
        sharedTables: shared,
        timesAsPartners: part,
        timesAsOpponents: opp,
      };
      allPairs.push(entry);
      if (part > 1) repeatedPartners.push(entry);
      if (shared === 0) unmetPairs.push(entry);
    }
  }

  const avgPairMeetings =
    totalPairs === 0 ? 0 : Math.round((sumPairMeetings / totalPairs) * 100) / 100;

  // Pairs that share a table disproportionately often (more than 1 above average and >= 3, or >= min + 2 when multi-table)
  const isSingleTable = schedule.summary.tablesPerRound === 1 && schedule.summary.sittingByesPerRound === 0;
  const highThreshold = Math.max(3, Math.ceil(avgPairMeetings) + 1);
  const highRepeatPairs = isSingleTable
    ? []
    : allPairs
        .filter((p) => p.sharedTables >= highThreshold)
        .sort((a, b) => b.sharedTables - a.sharedTables);

  const meetingHistogram = Array.from(histMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([count, pairCount]) => ({ count, pairCount }));

  const playerSummaries: PlayerInteractionSummary[] = players.map((p, i) => {
    let uniquePeersMet = 0;
    let maxWithOne = 0;
    let topPeerName: string | null = null;

    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const shared = sharedCount[i * n + j];
      if (shared > 0) uniquePeersMet += 1;
      if (shared > maxWithOne) {
        maxWithOne = shared;
        topPeerName = players[j].name;
      }
    }

    return {
      playerId: p.id,
      playerName: p.name,
      uniquePeersMet,
      totalPossiblePeers: Math.max(0, n - 1),
      sittingByes: sittingByes[i],
      round1SittingBye: round1ByeSet.has(p.id),
      maxMeetingsWithOnePeer: maxWithOne,
      topPeerName,
    };
  });

  // Automated discrepancy flags to guide host's Regenerate decision
  const flags: DiscrepancyFlag[] = [];

  if (repeatedPartners.length > 0) {
    const sample = repeatedPartners
      .slice(0, 4)
      .map((p) => `${p.playerAName} & ${p.playerBName} (${p.timesAsPartners}×)`)
      .join(', ');
    const mathematicallyForced = schedule.rounds.length > n - 1;
    flags.push({
      severity: mathematicallyForced ? 'warn' : 'error',
      title: `${schedule.summary.repeatedPartnerCount} Repeated Partnership${schedule.summary.repeatedPartnerCount === 1 ? '' : 's'}`,
      detail: mathematicallyForced
        ? `Playing ${schedule.rounds.length} rounds with ${n} players mathematically requires repeating teammates (${sample}).`
        : `These teammates are paired more than once: ${sample}. Try regenerating to eliminate repeats.`,
    });
  }

  if (unmetPairs.length > 0) {
    const sample = unmetPairs
      .slice(0, 4)
      .map((p) => `${p.playerAName} & ${p.playerBName}`)
      .join(', ');
    flags.push({
      severity: 'warn',
      title: `${unmetPairs.length} Player Pair${unmetPairs.length === 1 ? '' : 's'} Never Share a Table`,
      detail: `Interaction coverage is ${schedule.summary.interactionCoveragePct}%. Unmet pairs include: ${sample}${unmetPairs.length > 4 ? ', ...' : ''}. Increase Max Rounds or regenerate for higher coverage.`,
    });
  }

  if (!isSingleTable && maxPairMeetings - minPairMeetings >= 3) {
    const sample = highRepeatPairs
      .slice(0, 3)
      .map((p) => `${p.playerAName} & ${p.playerBName} (${p.sharedTables}×)`)
      .join(', ');
    flags.push({
      severity: 'warn',
      title: `Wide Pairwise Meeting Spread (${minPairMeetings}× to ${maxPairMeetings}×)`,
      detail: sample
        ? `Some pairs share a table noticeably more often than average (${avgPairMeetings}×): ${sample}. Regenerating may smooth this out.`
        : `Pair meetings range from ${minPairMeetings}× to ${maxPairMeetings}× (average ${avgPairMeetings}×). Regenerating may smooth this out.`,
    });
  } else if (!isSingleTable && highRepeatPairs.length > 0) {
    const sample = highRepeatPairs
      .slice(0, 3)
      .map((p) => `${p.playerAName} & ${p.playerBName} (${p.sharedTables}×)`)
      .join(', ');
    flags.push({
      severity: 'warn',
      title: `High Repeat Table Pairings (${maxPairMeetings}×)`,
      detail: `Pairs meeting most frequently: ${sample} (average is ${avgPairMeetings}×).`,
    });
  }

  if (schedule.summary.scoredRoundsPerPlayer === 0) {
    flags.push({
      severity: 'error',
      title: 'Zero Scored Rounds for Sitting-Out Players',
      detail:
        'With only 1 round and sitting byes, players who sit out finish with 0 scored games. Increase Max Rounds to at least 2.',
    });
  }

  return {
    totalPairs,
    unmetPairsCount: unmetPairs.length,
    meetingHistogram,
    minPairMeetings,
    maxPairMeetings,
    avgPairMeetings,
    maxOpponentRepeats,
    repeatedPartners,
    highRepeatPairs,
    unmetPairsSample: unmetPairs.slice(0, 8),
    playerSummaries,
    flags,
  };
}
