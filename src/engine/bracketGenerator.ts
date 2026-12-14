import type {
  GameFormat,
  ScheduleSummary,
  SecretRoundPlan,
  SecretSchedule,
  TableAssignment,
  TeamAssignment,
} from '../types/tournament';

export interface BracketGenerationOptions {
  playerIds: string[];
  format: GameFormat;
  maxRounds: number;
  stopOnFullInteraction: boolean;
  /** Player IDs that MUST receive a Sitting Bye in Round 1 (e.g. late-arriving guests). */
  requiredRound1ByePlayerIds?: string[];
  /** Optional deterministic seed for reproducible tests. */
  seed?: number;
  /** Soft time budget in ms to keep smartphone UX snappy (default 320ms). */
  timeBudgetMs?: number;
}

/** All 3 perfect matchings for a 4-player table (2 teams of 2). */
const MATCHINGS_4: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  [
    [0, 1],
    [2, 3],
  ],
  [
    [0, 2],
    [1, 3],
  ],
  [
    [0, 3],
    [1, 2],
  ],
];

/** All 15 perfect matchings for a 6-player table (3 teams of 2). */
const MATCHINGS_6: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = (() => {
  const result: Array<Array<[number, number]>> = [];
  const build = (remaining: number[], acc: Array<[number, number]>) => {
    if (remaining.length === 0) {
      result.push(acc.slice());
      return;
    }
    const first = remaining[0];
    for (let i = 1; i < remaining.length; i++) {
      const partner = remaining[i];
      const next = remaining.filter((_, idx) => idx !== 0 && idx !== i);
      acc.push([first, partner]);
      build(next, acc);
      acc.pop();
    }
  };
  build([0, 1, 2, 3, 4, 5], []);
  return result;
})();

function getMatchings(format: GameFormat) {
  return format === 4 ? MATCHINGS_4 : MATCHINGS_6;
}

/** Fast Mulberry32 PRNG */
function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleInPlace<T>(arr: T[], rand: () => number): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

interface InternalRound {
  /** tables[m] = array of T player indices */
  tables: number[][];
  /** teams[m] = array of T/2 pairs of player indices */
  teams: Array<Array<[number, number]>>;
  byes: number[];
}

interface CandidateSolution {
  rounds: InternalRound[];
  repeatedPartnerCount: number;
  unmetPairs: number;
  achievedFullInteraction: boolean;
  maxOpponentRepeats: number;
  opponentRepeatSqSum: number;
}

/**
 * Evaluate the best team matching for a single table of T player indices,
 * given existing partner counts and opponent counts.
 */
function pickBestTableTeams(
  table: number[],
  format: GameFormat,
  partnerCount: Int32Array,
  oppCount: Int32Array,
  n: number,
  rand?: () => number,
): { teams: Array<[number, number]>; partnerRepeats: number; cost: number } {
  const matchings = getMatchings(format);
  let bestCost = Number.POSITIVE_INFINITY;
  let bestRepeats = 0;
  let bestMatching = matchings[0];

  for (let m = 0; m < matchings.length; m++) {
    const matching = matchings[m];
    let partnerRepeats = 0;
    let partnerSq = 0;
    let oppScore = 0;

    for (let t = 0; t < matching.length; t++) {
      const a = table[matching[t][0]];
      const b = table[matching[t][1]];
      const pc = partnerCount[a * n + b];
      if (pc > 0) {
        partnerRepeats += 1;
        partnerSq += pc * pc;
      }
    }

    // Penalize uneven opponent repeats across opposing teams in this table
    for (let t1 = 0; t1 < matching.length; t1++) {
      const a1 = table[matching[t1][0]];
      const b1 = table[matching[t1][1]];
      for (let t2 = t1 + 1; t2 < matching.length; t2++) {
        const a2 = table[matching[t2][0]];
        const b2 = table[matching[t2][1]];
        const c1 = oppCount[a1 * n + a2];
        const c2 = oppCount[a1 * n + b2];
        const c3 = oppCount[b1 * n + a2];
        const c4 = oppCount[b1 * n + b2];
        oppScore += c1 * c1 + c2 * c2 + c3 * c3 + c4 * c4;
      }
    }

    const jitter = rand ? rand() * 0.01 : 0;
    const cost = partnerRepeats * 1_000_000 + partnerSq * 100_000 + oppScore + jitter;
    if (cost < bestCost) {
      bestCost = cost;
      bestRepeats = partnerRepeats;
      bestMatching = matching;
    }
  }

  const teams: Array<[number, number]> = bestMatching.map(([i, j]) => [table[i], table[j]]);
  return { teams, partnerRepeats: bestRepeats, cost: bestCost };
}

/**
 * Cost of a single table inside a round given the prior cumulative metCount, partnerCount, oppCount.
 * Lower is better.
 */
function scoreTableForRound(
  table: number[],
  format: GameFormat,
  metCount: Int32Array,
  partnerCount: Int32Array,
  oppCount: Int32Array,
  n: number,
  prioritizeNewMeetings: boolean,
): number {
  let newMeetings = 0;
  let repeatPenalty = 0;

  for (let i = 0; i < table.length; i++) {
    const u = table[i];
    const row = u * n;
    for (let j = i + 1; j < table.length; j++) {
      const v = table[j];
      const m = metCount[row + v];
      if (m === 0) {
        newMeetings += 1;
      } else {
        repeatPenalty += m * m;
      }
    }
  }

  const teamPick = pickBestTableTeams(table, format, partnerCount, oppCount, n);
  const newWeight = prioritizeNewMeetings ? 5_000 : 120;
  return teamPick.cost - newMeetings * newWeight + repeatPenalty * 35;
}

/**
 * Construct a single round using greedy seeding + steepest-descent 2-opt swaps between tables.
 */
function buildSingleRound(
  n: number,
  format: GameFormat,
  numTables: number,
  byeCountPerRound: number,
  sittingByes: Int32Array,
  metCount: Int32Array,
  partnerCount: Int32Array,
  oppCount: Int32Array,
  unmetPerPlayer: Int32Array,
  unmetTotal: number,
  rand: () => number,
  forcedByeIndices?: ReadonlySet<number>,
): InternalRound {
  // 1. Choose sitting byes strictly from lowest sittingByes count to guarantee |b_i - b_j| <= 1,
  // while honoring any forced Round 1 sitting byes first.
  const byes: number[] = [];
  const active: number[] = [];

  if (byeCountPerRound > 0) {
    const forcedSet = forcedByeIndices ?? new Set<number>();
    const remainingCandidates: number[] = [];

    for (let i = 0; i < n; i++) {
      if (forcedSet.has(i)) {
        byes.push(i);
      } else {
        remainingCandidates.push(i);
      }
    }

    const jitter = new Float64Array(n);
    for (let i = 0; i < n; i++) jitter[i] = rand();

    remainingCandidates.sort((a, b) => {
      if (sittingByes[a] !== sittingByes[b]) return sittingByes[a] - sittingByes[b];
      if (unmetTotal > 0 && unmetPerPlayer[a] !== unmetPerPlayer[b]) {
        return unmetPerPlayer[a] - unmetPerPlayer[b];
      }
      return jitter[a] - jitter[b];
    });

    const stillNeeded = Math.max(0, byeCountPerRound - byes.length);
    for (let i = 0; i < stillNeeded; i++) byes.push(remainingCandidates[i]);
    for (let i = stillNeeded; i < remainingCandidates.length; i++) {
      active.push(remainingCandidates[i]);
    }
  } else {
    for (let i = 0; i < n; i++) active.push(i);
  }

  shuffleInPlace(active, rand);
  const prioritizeNew = unmetTotal > 0;

  // 2. Greedy table seeding
  const remaining = active.slice();
  const tables: number[][] = [];

  for (let m = 0; m < numTables; m++) {
    // Pick seed player: highest unmetPerPlayer (with random tie-break)
    let seedIdx = 0;
    if (prioritizeNew) {
      let bestUnmet = -1;
      for (let i = 0; i < remaining.length; i++) {
        const u = remaining[i];
        if (unmetPerPlayer[u] > bestUnmet) {
          bestUnmet = unmetPerPlayer[u];
          seedIdx = i;
        }
      }
    }
    const table: number[] = [remaining[seedIdx]];
    remaining.splice(seedIdx, 1);

    while (table.length < format) {
      let bestCandidateIdx = 0;
      let bestScore = Number.POSITIVE_INFINITY;

      for (let i = 0; i < remaining.length; i++) {
        const cand = remaining[i];
        let newPairs = 0;
        let metSq = 0;
        let partnerBlocked = 0;

        for (let k = 0; k < table.length; k++) {
          const p = table[k];
          const mc = metCount[cand * n + p];
          if (mc === 0) newPairs += 1;
          else metSq += mc * mc;
          if (partnerCount[cand * n + p] > 0) partnerBlocked += 1;
        }

        // If completing the table, check exact team matching feasibility
        let completionPenalty = 0;
        if (table.length === format - 1) {
          table.push(cand);
          const pick = pickBestTableTeams(table, format, partnerCount, oppCount, n);
          completionPenalty = pick.partnerRepeats * 1_000_000;
          table.pop();
        } else if (partnerBlocked === table.length) {
          completionPenalty = 500;
        }

        const score =
          completionPenalty -
          (prioritizeNew ? newPairs * 5_000 : newPairs * 120) +
          metSq * 35 +
          rand() * 5;

        if (score < bestScore) {
          bestScore = score;
          bestCandidateIdx = i;
        }
      }

      table.push(remaining[bestCandidateIdx]);
      remaining.splice(bestCandidateIdx, 1);
    }

    tables.push(table);
  }

  // 3. Fast steepest-descent 2-opt swaps between tables
  if (numTables > 1) {
    const tableCosts = tables.map((t) =>
      scoreTableForRound(t, format, metCount, partnerCount, oppCount, n, prioritizeNew),
    );

    let improved = true;
    let passes = 0;
    while (improved && passes < 30) {
      improved = false;
      passes += 1;

      for (let m1 = 0; m1 < numTables; m1++) {
        for (let m2 = m1 + 1; m2 < numTables; m2++) {
          const t1 = tables[m1];
          const t2 = tables[m2];
          const curSum = tableCosts[m1] + tableCosts[m2];

          let bestDelta = -1e-6;
          let bestI = -1;
          let bestJ = -1;
          let bestC1 = 0;
          let bestC2 = 0;

          for (let i = 0; i < format; i++) {
            for (let j = 0; j < format; j++) {
              const tmp = t1[i];
              t1[i] = t2[j];
              t2[j] = tmp;

              const c1 = scoreTableForRound(
                t1,
                format,
                metCount,
                partnerCount,
                oppCount,
                n,
                prioritizeNew,
              );
              const c2 = scoreTableForRound(
                t2,
                format,
                metCount,
                partnerCount,
                oppCount,
                n,
                prioritizeNew,
              );
              const delta = c1 + c2 - curSum;

              if (delta < bestDelta) {
                bestDelta = delta;
                bestI = i;
                bestJ = j;
                bestC1 = c1;
                bestC2 = c2;
              }

              // Swap back
              t2[j] = t1[i];
              t1[i] = tmp;
            }
          }

          if (bestI !== -1) {
            const tmp = t1[bestI];
            t1[bestI] = t2[bestJ];
            t2[bestJ] = tmp;
            tableCosts[m1] = bestC1;
            tableCosts[m2] = bestC2;
            improved = true;
          }
        }
      }
    }
  }

  // 4. Finalize best team pairings inside each table
  const teams = tables.map(
    (t) => pickBestTableTeams(t, format, partnerCount, oppCount, n, rand).teams,
  );

  return { tables, teams, byes };
}

function evaluateFullSchedule(
  rounds: InternalRound[],
  n: number,
): CandidateSolution {
  const metCount = new Int32Array(n * n);
  const partnerCount = new Int32Array(n * n);
  const oppCount = new Int32Array(n * n);
  let repeatedPartnerCount = 0;

  for (const round of rounds) {
    for (let m = 0; m < round.tables.length; m++) {
      const table = round.tables[m];
      for (let i = 0; i < table.length; i++) {
        const u = table[i];
        for (let j = i + 1; j < table.length; j++) {
          const v = table[j];
          metCount[u * n + v] += 1;
          metCount[v * n + u] += 1;
        }
      }

      const teams = round.teams[m];
      for (let t = 0; t < teams.length; t++) {
        const [a, b] = teams[t];
        if (partnerCount[a * n + b] > 0) {
          repeatedPartnerCount += 1;
        }
        partnerCount[a * n + b] += 1;
        partnerCount[b * n + a] += 1;
      }

      for (let t1 = 0; t1 < teams.length; t1++) {
        const [a1, b1] = teams[t1];
        for (let t2 = t1 + 1; t2 < teams.length; t2++) {
          const [a2, b2] = teams[t2];
          oppCount[a1 * n + a2] += 1;
          oppCount[a2 * n + a1] += 1;
          oppCount[a1 * n + b2] += 1;
          oppCount[b2 * n + a1] += 1;
          oppCount[b1 * n + a2] += 1;
          oppCount[a2 * n + b1] += 1;
          oppCount[b1 * n + b2] += 1;
          oppCount[b2 * n + b1] += 1;
        }
      }
    }
  }

  let unmetPairs = 0;
  let maxOpponentRepeats = 0;
  let opponentRepeatSqSum = 0;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (metCount[i * n + j] === 0) unmetPairs += 1;
      const oc = oppCount[i * n + j];
      if (oc > maxOpponentRepeats) maxOpponentRepeats = oc;
      if (oc > 1) opponentRepeatSqSum += (oc - 1) * (oc - 1);
    }
  }

  return {
    rounds,
    repeatedPartnerCount,
    unmetPairs,
    achievedFullInteraction: unmetPairs === 0,
    maxOpponentRepeats,
    opponentRepeatSqSum,
  };
}

function isBetterCandidate(
  a: CandidateSolution,
  b: CandidateSolution,
  stopOnFullInteraction: boolean,
): boolean {
  // 1. Minimize repeated partnerships first (strictly 0 whenever feasible)
  if (a.repeatedPartnerCount !== b.repeatedPartnerCount) {
    return a.repeatedPartnerCount < b.repeatedPartnerCount;
  }
  // 2. Prefer achieving 100% interaction
  if (a.achievedFullInteraction !== b.achievedFullInteraction) {
    return a.achievedFullInteraction;
  }
  // 3. Fewer unmet pairs
  if (a.unmetPairs !== b.unmetPairs) {
    return a.unmetPairs < b.unmetPairs;
  }
  // 4. Fewer rounds when early exit is enabled
  if (stopOnFullInteraction && a.rounds.length !== b.rounds.length) {
    return a.rounds.length < b.rounds.length;
  }
  // 5. Lower maximum opponent repeats
  if (a.maxOpponentRepeats !== b.maxOpponentRepeats) {
    return a.maxOpponentRepeats < b.maxOpponentRepeats;
  }
  // 6. More balanced opponent distribution
  return a.opponentRepeatSqSum < b.opponentRepeatSqSum;
}

function runGreedySchedule(
  n: number,
  format: GameFormat,
  maxRounds: number,
  stopOnFullInteraction: boolean,
  rand: () => number,
  forcedRound1ByeIndices: ReadonlySet<number>,
): CandidateSolution {
  const numTables = Math.floor(n / format);
  const byeCountPerRound = n % format;

  const sittingByes = new Int32Array(n);
  const metCount = new Int32Array(n * n);
  const partnerCount = new Int32Array(n * n);
  const oppCount = new Int32Array(n * n);
  const unmetPerPlayer = new Int32Array(n).fill(n - 1);
  let unmetTotal = (n * (n - 1)) / 2;

  const rounds: InternalRound[] = [];

  for (let r = 0; r < maxRounds; r++) {
    const round = buildSingleRound(
      n,
      format,
      numTables,
      byeCountPerRound,
      sittingByes,
      metCount,
      partnerCount,
      oppCount,
      unmetPerPlayer,
      unmetTotal,
      rand,
      r === 0 ? forcedRound1ByeIndices : undefined,
    );

    rounds.push(round);

    for (const b of round.byes) {
      sittingByes[b] += 1;
    }

    for (let m = 0; m < round.tables.length; m++) {
      const table = round.tables[m];
      for (let i = 0; i < table.length; i++) {
        const u = table[i];
        for (let j = i + 1; j < table.length; j++) {
          const v = table[j];
          if (metCount[u * n + v] === 0) {
            unmetTotal -= 1;
            unmetPerPlayer[u] -= 1;
            unmetPerPlayer[v] -= 1;
          }
          metCount[u * n + v] += 1;
          metCount[v * n + u] += 1;
        }
      }

      const teams = round.teams[m];
      for (let t = 0; t < teams.length; t++) {
        const [a, b] = teams[t];
        partnerCount[a * n + b] += 1;
        partnerCount[b * n + a] += 1;
      }

      for (let t1 = 0; t1 < teams.length; t1++) {
        const [a1, b1] = teams[t1];
        for (let t2 = t1 + 1; t2 < teams.length; t2++) {
          const [a2, b2] = teams[t2];
          oppCount[a1 * n + a2] += 1;
          oppCount[a2 * n + a1] += 1;
          oppCount[a1 * n + b2] += 1;
          oppCount[b2 * n + a1] += 1;
          oppCount[b1 * n + a2] += 1;
          oppCount[a2 * n + b1] += 1;
          oppCount[b1 * n + b2] += 1;
          oppCount[b2 * n + b1] += 1;
        }
      }
    }

    if (stopOnFullInteraction && unmetTotal === 0) {
      break;
    }
  }

  return evaluateFullSchedule(rounds, n);
}

/**
 * Joint multi-round simulated annealing / local search for a fixed round count R.
 * Crucial for tight constrained cases (such as N=12, T=4 in 4 rounds or N=18, T=6 in 4 rounds)
 * where round-by-round greedy can leave 1-2 unmet pairs or a forced partner repeat.
 */
function runJointRoundOptimizer(
  n: number,
  format: GameFormat,
  targetRounds: number,
  deadlineMs: number,
  rand: () => number,
  forcedRound1ByeIndices: ReadonlySet<number>,
): CandidateSolution {
  const numTables = Math.floor(n / format);
  const byeCountPerRound = n % format;

  // Start from a fresh greedy schedule of exact length targetRounds
  const seed = runGreedySchedule(
    n,
    format,
    targetRounds,
    false,
    rand,
    forcedRound1ByeIndices,
  );
  const rounds: InternalRound[] = seed.rounds.map((r) => ({
    tables: r.tables.map((t) => t.slice()),
    teams: r.teams.map((tm) => tm.map(([a, b]) => [a, b] as [number, number])),
    byes: r.byes.slice(),
  }));

  if (numTables <= 1 && byeCountPerRound === 0) {
    return evaluateFullSchedule(rounds, n);
  }

  // Build incremental matrices
  const metCount = new Int32Array(n * n);
  const partnerCount = new Int32Array(n * n);
  const oppCount = new Int32Array(n * n);
  const sittingByes = new Int32Array(n);

  let unmetPairs = (n * (n - 1)) / 2;
  let metSqSum = 0;
  let partnerRepeats = 0;

  const addMet = (u: number, v: number) => {
    const idx1 = u * n + v;
    const idx2 = v * n + u;
    const old = metCount[idx1];
    if (old === 0) unmetPairs -= 1;
    metSqSum += 2 * old + 1;
    metCount[idx1] = old + 1;
    metCount[idx2] = old + 1;
  };

  const removeMet = (u: number, v: number) => {
    const idx1 = u * n + v;
    const idx2 = v * n + u;
    const old = metCount[idx1];
    if (old === 1) unmetPairs += 1;
    metSqSum -= 2 * old - 1;
    metCount[idx1] = old - 1;
    metCount[idx2] = old - 1;
  };

  const addPartner = (a: number, b: number) => {
    const idx1 = a * n + b;
    const idx2 = b * n + a;
    const old = partnerCount[idx1];
    if (old >= 1) partnerRepeats += 1;
    partnerCount[idx1] = old + 1;
    partnerCount[idx2] = old + 1;
  };

  const removePartner = (a: number, b: number) => {
    const idx1 = a * n + b;
    const idx2 = b * n + a;
    const old = partnerCount[idx1];
    if (old >= 2) partnerRepeats -= 1;
    partnerCount[idx1] = old - 1;
    partnerCount[idx2] = old - 1;
  };

  const addTable = (table: number[], teams: Array<[number, number]>) => {
    for (let i = 0; i < table.length; i++) {
      for (let j = i + 1; j < table.length; j++) {
        addMet(table[i], table[j]);
      }
    }
    for (let t = 0; t < teams.length; t++) {
      addPartner(teams[t][0], teams[t][1]);
    }
  };

  const removeTable = (table: number[], teams: Array<[number, number]>) => {
    for (let i = 0; i < table.length; i++) {
      for (let j = i + 1; j < table.length; j++) {
        removeMet(table[i], table[j]);
      }
    }
    for (let t = 0; t < teams.length; t++) {
      removePartner(teams[t][0], teams[t][1]);
    }
  };

  for (const r of rounds) {
    for (const b of r.byes) sittingByes[b] += 1;
    for (let m = 0; m < numTables; m++) {
      addTable(r.tables[m], r.teams[m]);
    }
  }

  const minAllowedByes = Math.floor((targetRounds * byeCountPerRound) / n);
  const maxAllowedByes = Math.ceil((targetRounds * byeCountPerRound) / n);

  const computeEnergy = () =>
    partnerRepeats * 500_000 + unmetPairs * 10_000 + metSqSum * 4;

  let currentEnergy = computeEnergy();
  let bestEnergy = currentEnergy;
  let bestRounds = rounds.map((r) => ({
    tables: r.tables.map((t) => t.slice()),
    teams: r.teams.map((tm) => tm.map(([a, b]) => [a, b] as [number, number])),
    byes: r.byes.slice(),
  }));

  const maxIterations = 25_000;
  let temp = 4_000;
  const cooling = 0.9994;

  for (let iter = 0; iter < maxIterations; iter++) {
    if ((iter & 255) === 0 && performance.now() >= deadlineMs) {
      break;
    }

    // Early exit once we hit perfection (0 partner repeats, 0 unmet pairs, low variance)
    if (partnerRepeats === 0 && unmetPairs === 0 && iter > 1_500) {
      break;
    }

    const rIdx = Math.floor(rand() * targetRounds);
    const round = rounds[rIdx];

    const doByeSwap =
      byeCountPerRound > 0 && (numTables === 1 || rand() < 0.2);

    if (doByeSwap) {
      const m = Math.floor(rand() * numTables);
      const seat = Math.floor(rand() * format);
      const bIdx = Math.floor(rand() * byeCountPerRound);
      const activePlayer = round.tables[m][seat];
      const byePlayer = round.byes[bIdx];

      // Never move a player who MUST sit out Round 1 back into an active Round 1 table
      if (rIdx === 0 && forcedRound1ByeIndices.has(byePlayer)) {
        continue;
      }

      // Preserve strict sitting-bye balance: |b_i - b_j| <= 1
      if (
        sittingByes[activePlayer] + 1 > maxAllowedByes ||
        sittingByes[byePlayer] - 1 < minAllowedByes
      ) {
        continue;
      }

      const oldTeams = round.teams[m];
      removeTable(round.tables[m], oldTeams);

      round.tables[m][seat] = byePlayer;
      round.byes[bIdx] = activePlayer;
      const picked = pickBestTableTeams(
        round.tables[m],
        format,
        partnerCount,
        oppCount,
        n,
      );
      addTable(round.tables[m], picked.teams);

      const nextEnergy = computeEnergy();
      const delta = nextEnergy - currentEnergy;

      if (delta <= 0 || rand() < Math.exp(-delta / Math.max(temp, 1))) {
        round.teams[m] = picked.teams;
        sittingByes[activePlayer] += 1;
        sittingByes[byePlayer] -= 1;
        currentEnergy = nextEnergy;

        if (currentEnergy < bestEnergy) {
          bestEnergy = currentEnergy;
          bestRounds = rounds.map((r) => ({
            tables: r.tables.map((t) => t.slice()),
            teams: r.teams.map((tm) =>
              tm.map(([a, b]) => [a, b] as [number, number]),
            ),
            byes: r.byes.slice(),
          }));
        }
      } else {
        // Revert
        removeTable(round.tables[m], picked.teams);
        round.tables[m][seat] = activePlayer;
        round.byes[bIdx] = byePlayer;
        addTable(round.tables[m], oldTeams);
      }
    } else if (numTables > 1) {
      const m1 = Math.floor(rand() * numTables);
      let m2 = Math.floor(rand() * (numTables - 1));
      if (m2 >= m1) m2 += 1;

      const s1 = Math.floor(rand() * format);
      const s2 = Math.floor(rand() * format);

      const oldTeams1 = round.teams[m1];
      const oldTeams2 = round.teams[m2];

      removeTable(round.tables[m1], oldTeams1);
      removeTable(round.tables[m2], oldTeams2);

      const p1 = round.tables[m1][s1];
      const p2 = round.tables[m2][s2];
      round.tables[m1][s1] = p2;
      round.tables[m2][s2] = p1;

      const pick1 = pickBestTableTeams(
        round.tables[m1],
        format,
        partnerCount,
        oppCount,
        n,
      );
      addTable(round.tables[m1], pick1.teams);
      const pick2 = pickBestTableTeams(
        round.tables[m2],
        format,
        partnerCount,
        oppCount,
        n,
      );
      addTable(round.tables[m2], pick2.teams);

      const nextEnergy = computeEnergy();
      const delta = nextEnergy - currentEnergy;

      if (delta <= 0 || rand() < Math.exp(-delta / Math.max(temp, 1))) {
        round.teams[m1] = pick1.teams;
        round.teams[m2] = pick2.teams;
        currentEnergy = nextEnergy;

        if (currentEnergy < bestEnergy) {
          bestEnergy = currentEnergy;
          bestRounds = rounds.map((r) => ({
            tables: r.tables.map((t) => t.slice()),
            teams: r.teams.map((tm) =>
              tm.map(([a, b]) => [a, b] as [number, number]),
            ),
            byes: r.byes.slice(),
          }));
        }
      } else {
        // Revert
        removeTable(round.tables[m2], pick2.teams);
        removeTable(round.tables[m1], pick1.teams);
        round.tables[m1][s1] = p1;
        round.tables[m2][s2] = p2;
        addTable(round.tables[m1], oldTeams1);
        addTable(round.tables[m2], oldTeams2);
      }
    }

    temp *= cooling;
    if (temp < 15 && (partnerRepeats > 0 || unmetPairs > 0)) {
      temp = 1_500;
    }
  }

  return evaluateFullSchedule(bestRounds, n);
}

/**
 * Assign Blind Playing Byes so every player ends the tournament with the exact same
 * number of scored rounds (minGamesPlayed). Playing Byes are distributed randomly
 * across played rounds (avoiding stacking on the same team/table) so players cannot
 * predict which round is their Playing Bye.
 */
function assignPlayingByes(
  rounds: InternalRound[],
  n: number,
  rand: () => number,
): { playingByesByRound: number[][]; scoredRoundsPerPlayer: number; minGames: number; maxGames: number } {
  const numRounds = rounds.length;
  const gamesPlayed = new Int32Array(n);
  // playedSlots[player] = list of { r, tableIdx, teamIdx }
  const playedSlots: Array<Array<{ r: number; tableIdx: number; teamIdx: number }>> =
    Array.from({ length: n }, () => []);

  for (let r = 0; r < numRounds; r++) {
    const round = rounds[r];
    for (let m = 0; m < round.teams.length; m++) {
      const tableTeams = round.teams[m];
      for (let t = 0; t < tableTeams.length; t++) {
        const [a, b] = tableTeams[t];
        gamesPlayed[a] += 1;
        gamesPlayed[b] += 1;
        playedSlots[a].push({ r, tableIdx: m, teamIdx: t });
        playedSlots[b].push({ r, tableIdx: m, teamIdx: t });
      }
    }
  }

  let minGames = Number.POSITIVE_INFINITY;
  let maxGames = 0;
  for (let i = 0; i < n; i++) {
    if (gamesPlayed[i] < minGames) minGames = gamesPlayed[i];
    if (gamesPlayed[i] > maxGames) maxGames = gamesPlayed[i];
  }

  const playingByesByRound: number[][] = Array.from({ length: numRounds }, () => []);
  const roundCounts = new Int32Array(numRounds);
  const tableCounts = new Map<string, number>();
  const teamCounts = new Map<string, number>();

  // Players who played extra games need (gamesPlayed[p] - minGames) Playing Byes
  const extraPlayers: number[] = [];
  for (let p = 0; p < n; p++) {
    const needed = gamesPlayed[p] - minGames;
    for (let k = 0; k < needed; k++) {
      extraPlayers.push(p);
    }
  }

  shuffleInPlace(extraPlayers, rand);

  for (const player of extraPlayers) {
    const usedRounds = new Set<number>();
    for (let r = 0; r < numRounds; r++) {
      if (playingByesByRound[r].includes(player)) usedRounds.add(r);
    }

    const slots = playedSlots[player].filter((s) => !usedRounds.has(s.r));
    let bestSlot = slots[0];
    let bestScore = Number.POSITIVE_INFINITY;

    for (const slot of slots) {
      const tableKey = `${slot.r}:${slot.tableIdx}`;
      const teamKey = `${slot.r}:${slot.tableIdx}:${slot.teamIdx}`;
      const sameTeam = teamCounts.get(teamKey) ?? 0;
      const sameTable = tableCounts.get(tableKey) ?? 0;
      const sameRound = roundCounts[slot.r];

      // Strongly avoid two Playing Byes on the same team or table; spread across rounds randomly
      const score =
        sameTeam * 10_000 +
        sameTable * 500 +
        sameRound * 25 +
        rand() * 20;

      if (score < bestScore) {
        bestScore = score;
        bestSlot = slot;
      }
    }

    playingByesByRound[bestSlot.r].push(player);
    roundCounts[bestSlot.r] += 1;
    const tableKey = `${bestSlot.r}:${bestSlot.tableIdx}`;
    const teamKey = `${bestSlot.r}:${bestSlot.tableIdx}:${bestSlot.teamIdx}`;
    tableCounts.set(tableKey, (tableCounts.get(tableKey) ?? 0) + 1);
    teamCounts.set(teamKey, (teamCounts.get(teamKey) ?? 0) + 1);
  }

  return {
    playingByesByRound,
    scoredRoundsPerPlayer: minGames,
    minGames,
    maxGames,
  };
}

/**
 * Generates a balanced, smartphone-friendly Canasta tournament schedule.
 */
export function generateTournamentSchedule(
  options: BracketGenerationOptions,
): SecretSchedule {
  const startTime = performance.now();
  const { playerIds, format, stopOnFullInteraction } = options;
  const maxRounds = Math.max(1, Math.floor(options.maxRounds));
  const n = playerIds.length;

  if (n < format) {
    throw new Error(
      `At least ${format} players are required for ${format}-player mode (currently ${n}).`,
    );
  }

  const seed = options.seed ?? ((Date.now() ^ Math.floor(Math.random() * 1_000_000_000)) >>> 0);
  const rand = createRng(seed);
  const timeBudgetMs = options.timeBudgetMs ?? 320;
  const deadlineMs = startTime + timeBudgetMs;

  const numTables = Math.floor(n / format);
  const sittingByesPerRound = n % format;

  // Resolve and validate required Round 1 sitting byes (for late-arriving guests)
  const indexById = new Map(playerIds.map((id, idx) => [id, idx]));
  const forcedRound1ByeIndices = new Set<number>();
  for (const reqId of options.requiredRound1ByePlayerIds ?? []) {
    const idx = indexById.get(reqId);
    if (idx !== undefined) {
      forcedRound1ByeIndices.add(idx);
    }
  }
  if (forcedRound1ByeIndices.size > sittingByesPerRound) {
    throw new Error(
      `Only ${sittingByesPerRound} sitting bye${sittingByesPerRound === 1 ? '' : 's'} exist in Round 1 for ${n} players in ${format}-player mode, but ${forcedRound1ByeIndices.size} players were marked for Round 1 byes.`,
    );
  }

  const totalPairs = (n * (n - 1)) / 2;
  const pairsPerRound = numTables * ((format * (format - 1)) / 2);
  const theoreticalMinRounds = Math.ceil(totalPairs / pairsPerRound);

  // Stage 1: Multi-start greedy + per-round 2-opt
  const stage1Deadline = startTime + Math.min(110, timeBudgetMs * 0.4);
  let best = runGreedySchedule(
    n,
    format,
    maxRounds,
    stopOnFullInteraction,
    rand,
    forcedRound1ByeIndices,
  );

  const maxStarts = n <= 24 ? 28 : 12;
  for (let s = 1; s < maxStarts; s++) {
    if (performance.now() >= stage1Deadline) break;
    // If already optimal (0 repeats, full interaction at theoretical lower bound, low opp repeats)
    if (
      best.repeatedPartnerCount === 0 &&
      best.achievedFullInteraction &&
      (!stopOnFullInteraction || best.rounds.length <= theoreticalMinRounds) &&
      best.maxOpponentRepeats <= 2
    ) {
      break;
    }

    const candidate = runGreedySchedule(
      n,
      format,
      maxRounds,
      stopOnFullInteraction,
      rand,
      forcedRound1ByeIndices,
    );
    if (isBetterCandidate(candidate, best, stopOnFullInteraction)) {
      best = candidate;
    }
  }

  // Stage 2: Joint multi-round optimizer for tight/constrained cases
  const canImproveRounds =
    stopOnFullInteraction &&
    best.rounds.length > theoreticalMinRounds &&
    theoreticalMinRounds <= maxRounds;
  const needsRepair =
    best.repeatedPartnerCount > 0 ||
    (!best.achievedFullInteraction && maxRounds >= theoreticalMinRounds);

  if ((canImproveRounds || needsRepair) && performance.now() < deadlineMs) {
    const candidateRoundTargets: number[] = [];

    if (canImproveRounds) {
      for (let r = theoreticalMinRounds; r < best.rounds.length; r++) {
        candidateRoundTargets.push(r);
      }
    }
    if (needsRepair) {
      const target = Math.min(best.rounds.length, maxRounds);
      if (!candidateRoundTargets.includes(target)) {
        candidateRoundTargets.push(target);
      }
    }

    const perTargetBudget =
      (deadlineMs - performance.now()) / Math.max(1, candidateRoundTargets.length);

    for (const targetR of candidateRoundTargets) {
      const targetDeadline = Math.min(deadlineMs, performance.now() + perTargetBudget);
      if (targetDeadline <= performance.now()) break;

      const optimized = runJointRoundOptimizer(
        n,
        format,
        targetR,
        targetDeadline,
        rand,
        forcedRound1ByeIndices,
      );

      if (isBetterCandidate(optimized, best, stopOnFullInteraction)) {
        best = optimized;
        if (
          best.repeatedPartnerCount === 0 &&
          best.achievedFullInteraction &&
          (!stopOnFullInteraction || best.rounds.length === theoreticalMinRounds)
        ) {
          break;
        }
      }
    }
  }

  // Stage 3: Assign Blind Playing Byes for equal scored rounds
  const { playingByesByRound, scoredRoundsPerPlayer, minGames, maxGames } =
    assignPlayingByes(best.rounds, n, rand);

  // Convert internal numeric indices back to actual player IDs
  const secretRounds: SecretRoundPlan[] = best.rounds.map((r, idx) => {
    const tables: TableAssignment[] = r.teams.map((tableTeams, tableIdx) => {
      const teams: TeamAssignment[] = tableTeams.map(([a, b], teamIdx) => ({
        teamIndex: teamIdx,
        playerIds: [playerIds[a], playerIds[b]],
      }));
      return {
        tableNumber: tableIdx + 1,
        teams,
      };
    });

    return {
      roundNumber: idx + 1,
      tables,
      sittingByePlayerIds: r.byes.map((pIdx) => playerIds[pIdx]),
      playingByePlayerIds: playingByesByRound[idx].map((pIdx) => playerIds[pIdx]),
    };
  });

  const playingByesTotal = playingByesByRound.reduce((sum, list) => sum + list.length, 0);
  const metPairs = totalPairs - best.unmetPairs;
  const interactionCoveragePct =
    totalPairs === 0 ? 100 : Math.round((metPairs / totalPairs) * 1000) / 10;

  const warnings: string[] = [];
  if (best.repeatedPartnerCount > 0) {
    const maxUniquePartnerRounds = n - 1;
    if (secretRounds.length > maxUniquePartnerRounds) {
      warnings.push(
        `Playing ${secretRounds.length} rounds with ${n} players mathematically requires repeating teammates (at most ${maxUniquePartnerRounds} unique partners exist). Repeated partnerships were minimized to ${best.repeatedPartnerCount}.`,
      );
    } else {
      warnings.push(
        `${best.repeatedPartnerCount} repeated partnership${best.repeatedPartnerCount === 1 ? '' : 's'} occurred under the current round limit and table constraints.`,
      );
    }
  }
  if (!best.achievedFullInteraction) {
    warnings.push(
      `Round limit (${maxRounds}) reached ${interactionCoveragePct}% pairwise player interaction. Increase the max rounds to let every player share a table with everyone else.`,
    );
  }
  if (scoredRoundsPerPlayer === 0) {
    warnings.push(
      `With only 1 round and ${sittingByesPerRound} sitting bye${sittingByesPerRound === 1 ? '' : 's'}, sitting-out players have 0 scored games. Increase max rounds to at least 2 for scored standings.`,
    );
  }

  const summary: ScheduleSummary = {
    totalRounds: secretRounds.length,
    scoredRoundsPerPlayer,
    tablesPerRound: numTables,
    sittingByesPerRound,
    playingByesTotal,
    achievedFullInteraction: best.achievedFullInteraction,
    interactionCoveragePct,
    repeatedPartnerCount: best.repeatedPartnerCount,
    maxOpponentRepeats: best.maxOpponentRepeats,
    minGamesPlayed: minGames,
    maxGamesPlayed: maxGames,
    warnings,
    solveTimeMs: Math.round(performance.now() - startTime),
  };

  return {
    generatedAt: Date.now(),
    rounds: secretRounds,
    summary,
  };
}
