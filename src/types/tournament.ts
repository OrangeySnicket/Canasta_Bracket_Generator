export type GameFormat = 4 | 6;

export type TournamentStatus = 'lobby' | 'playing' | 'round_review' | 'finished';

export interface Player {
  id: string;
  name: string;
  /** Firebase Anonymous Auth UID bound to this player seat, or null for host-managed guests. */
  authUid: string | null;
  isGuest: boolean;
  /** Optional host flag requesting a Round 1 sitting bye for a late-arriving guest. */
  requireRound1Bye?: boolean;
  joinedAt: number;
}

export interface TeamAssignment {
  teamIndex: number;
  playerIds: [string, string];
}

export interface TableAssignment {
  tableNumber: number;
  teams: TeamAssignment[];
}

export interface ScoreDispute {
  flaggedByUid: string;
  flaggedByName: string;
  note: string;
  flaggedAt: number;
}

export interface TableScore {
  tableNumber: number;
  /** Integer Canasta scores aligned with table.teams order; negative numbers allowed. */
  scores: number[];
  submittedByUid: string;
  submittedByName: string;
  submittedByRole: 'player' | 'host';
  submittedAt: number;
  updatedAt: number;
  overriddenByHost: boolean;
  dispute: ScoreDispute | null;
}

export interface PublicRound {
  roundNumber: number;
  status: 'active' | 'finalized';
  tables: TableAssignment[];
  sittingByePlayerIds: string[];
  playingByesRevealed: boolean;
  /**
   * Populated ONLY when the host finalizes the round.
   * Always empty while status === 'active' so Blind Playing Byes are never leaked.
   */
  revealedPlayingByePlayerIds: string[];
  startedAt: number;
  finalizedAt: number | null;
}

export interface SecretRoundPlan {
  roundNumber: number;
  tables: TableAssignment[];
  sittingByePlayerIds: string[];
  playingByePlayerIds: string[];
}

export interface ScheduleSummary {
  totalRounds: number;
  scoredRoundsPerPlayer: number;
  tablesPerRound: number;
  sittingByesPerRound: number;
  playingByesTotal: number;
  achievedFullInteraction: boolean;
  interactionCoveragePct: number;
  repeatedPartnerCount: number;
  maxOpponentRepeats: number;
  minGamesPlayed: number;
  maxGamesPlayed: number;
  warnings: string[];
  solveTimeMs: number;
}

export interface SecretSchedule {
  generatedAt: number;
  rounds: SecretRoundPlan[];
  summary: ScheduleSummary;
}

export interface Tournament {
  code: string;
  name: string;
  hostUid: string;
  status: TournamentStatus;
  format: GameFormat;
  maxRounds: number;
  stopOnFullInteraction: boolean;
  currentRound: number;
  totalRounds: number;
  scoredRoundsPerPlayer: number;
  scheduleSummary: ScheduleSummary | null;
  createdAt: number;
  updatedAt: number;
  /**
   * Epoch ms when this tournament and its subcollections become eligible for automatic cleanup:
   * - Incomplete (lobby/playing/round_review): 96 hours after last activity
   * - Finished: 24 hours after completion
   */
  expiresAt?: number;
}

export interface TableOutcome {
  tableNumber: number;
  winningTeamIndices: number[];
  isTie: boolean;
  winningScore: number;
  runnerUpScore: number;
  marginOfVictory: number;
  winShare: number;
}

export type RoundBreakdownStatus =
  | 'win'
  | 'loss'
  | 'tie'
  | 'sitting_bye'
  | 'playing_bye_win'
  | 'playing_bye_loss'
  | 'playing_bye_tie';

export interface PlayerRoundBreakdown {
  roundNumber: number;
  status: RoundBreakdownStatus;
  isPlayingBye: boolean;
  isSittingBye: boolean;
  tableNumber: number | null;
  partnerId: string | null;
  opponentIds: string[];
  teamScore: number | null;
  opponentScores: number[];
  winsAwarded: number;
  marginAwarded: number;
  rawTableMargin: number;
}

export interface PlayerStanding {
  rank: number;
  isTiedRank: boolean;
  playerId: string;
  playerName: string;
  wins: number;
  marginOfVictory: number;
  scoredGames: number;
  playingByesCount: number;
  sittingByesCount: number;
  roundBreakdowns: PlayerRoundBreakdown[];
}

export interface TournamentSnapshot {
  tournament: Tournament | null;
  players: Player[];
  rounds: PublicRound[];
  /** Keyed by `${roundNumber}:${tableNumber}` */
  tableScores: Record<string, TableScore>;
}
