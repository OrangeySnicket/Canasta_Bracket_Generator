import type {
  GameFormat,
  Player,
  SecretSchedule,
  TableScore,
  Tournament,
  TournamentSnapshot,
} from '../types/tournament';
import type { BackendMode } from './sessionStorage';

/** Easy-to-type Jackbox-style room code characters (excludes 0/O, 1/I/L). */
const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function generateRoomCode(length = 4): string {
  let code = '';
  const values = new Uint32Array(length);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(values);
  } else {
    for (let i = 0; i < length; i++) values[i] = Math.floor(Math.random() * 1e9);
  }
  for (let i = 0; i < length; i++) {
    code += ROOM_CODE_ALPHABET[values[i] % ROOM_CODE_ALPHABET.length];
  }
  return code;
}

export function normalizeRoomCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

export interface CreateTournamentInput {
  name: string;
  format: GameFormat;
  maxRounds: number;
  stopOnFullInteraction: boolean;
}

export interface SubmitScoreResult {
  saved: boolean;
  alreadySubmitted?: TableScore;
}

export type JoinTournamentResult =
  | { status: 'joined'; player: Player }
  | { status: 'confirm_takeover'; candidatePlayer: Player; tournamentName: string };

/** 24 hours in ms for completed tournaments. */
export const COMPLETED_TOURNAMENT_TTL_MS = 24 * 60 * 60 * 1000;
/** 96 hours in ms for incomplete / abandoned tournaments. */
export const INACTIVE_TOURNAMENT_TTL_MS = 96 * 60 * 60 * 1000;

export function computeTournamentExpiresAt(
  status: Tournament['status'],
  now = Date.now(),
): number {
  return status === 'finished'
    ? now + COMPLETED_TOURNAMENT_TTL_MS
    : now + INACTIVE_TOURNAMENT_TTL_MS;
}

export interface TournamentRepository {
  readonly mode: BackendMode;
  getCurrentUid(): Promise<string>;
  createTournament(input: CreateTournamentInput): Promise<Tournament>;
  getTournament(code: string): Promise<Tournament | null>;
  updateTournamentSettings(
    code: string,
    patch: Partial<Pick<Tournament, 'name' | 'format' | 'maxRounds' | 'stopOnFullInteraction'>>,
  ): Promise<void>;
  joinAsPlayer(code: string, displayName: string): Promise<JoinTournamentResult>;
  reclaimPlayerSeat(code: string, playerId: string): Promise<Player>;
  addGuestPlayer(code: string, displayName: string): Promise<Player>;
  setGuestRound1Bye(code: string, playerId: string, requireRound1Bye: boolean): Promise<void>;
  removePlayer(code: string, playerId: string): Promise<void>;
  releasePlayerSeat(code: string, playerId: string): Promise<void>;
  startTournament(code: string, schedule: SecretSchedule): Promise<void>;
  submitTableScore(
    code: string,
    roundNumber: number,
    tableNumber: number,
    scores: number[],
    submittedByName: string,
    isHost: boolean,
  ): Promise<SubmitScoreResult>;
  flagScoreDispute(
    code: string,
    roundNumber: number,
    tableNumber: number,
    flaggedByName: string,
    note: string,
  ): Promise<void>;
  finalizeRoundAndReveal(code: string, roundNumber: number): Promise<void>;
  advanceToNextRound(code: string): Promise<void>;
  /** Cascade-deletes a tournament and all of its subcollections (players, rounds, tableScores, hostSecrets). */
  deleteTournament(code: string): Promise<void>;
  /**
   * Silently sweeps expired tournaments (completed > 24h ago or inactive > 96h ago)
   * and all their subcollections. Returns the number of tournaments cleaned up.
   */
  cleanupExpiredTournaments(maxToSweep?: number): Promise<number>;
  subscribeTournament(
    code: string,
    onUpdate: (snapshot: TournamentSnapshot) => void,
    onError: (err: Error) => void,
  ): () => void;
}
