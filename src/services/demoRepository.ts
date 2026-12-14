import {
  computeTournamentExpiresAt,
  generateRoomCode,
  normalizeRoomCode,
  type CreateTournamentInput,
  type JoinTournamentResult,
  type SubmitScoreResult,
  type TournamentRepository,
} from './tournamentRepository';
import { getOrCreateDemoUid } from './sessionStorage';
import { scoreKey } from '../engine/scoring';
import type {
  Player,
  PublicRound,
  SecretSchedule,
  TableScore,
  Tournament,
  TournamentSnapshot,
} from '../types/tournament';

interface StoredDemoTournament {
  tournament: Tournament;
  players: Player[];
  rounds: PublicRound[];
  tableScores: Record<string, TableScore>;
}

const PUBLIC_PREFIX = 'canasta_demo_pub_v1_';
const SECRET_PREFIX = 'canasta_demo_secret_v1_';
const CHANNEL_NAME = 'canasta_demo_sync_v1';

/**
 * Local multi-tab demo repository backed by localStorage + BroadcastChannel.
 * Mirrors the exact public/secret split of Firestore so you can test Host + Player
 * across multiple tabs on one computer even before connecting a Firebase project.
 */
export class LocalDemoTournamentRepository implements TournamentRepository {
  readonly mode = 'demo' as const;
  private channel: BroadcastChannel | null =
    typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(CHANNEL_NAME) : null;
  private listeners = new Map<string, Set<(snap: TournamentSnapshot) => void>>();

  constructor() {
    if (this.channel) {
      this.channel.onmessage = (event: MessageEvent<{ code: string }>) => {
        if (event.data?.code) {
          this.notifyLocalListeners(event.data.code);
        }
      };
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', (event) => {
        if (event.key && event.key.startsWith(PUBLIC_PREFIX)) {
          const code = event.key.slice(PUBLIC_PREFIX.length);
          this.notifyLocalListeners(code);
        }
      });
    }
  }

  private readPublic(code: string): StoredDemoTournament | null {
    const raw = window.localStorage.getItem(PUBLIC_PREFIX + code);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as StoredDemoTournament;
    } catch {
      return null;
    }
  }

  private writePublic(code: string, data: StoredDemoTournament): void {
    window.localStorage.setItem(PUBLIC_PREFIX + code, JSON.stringify(data));
    this.notifyLocalListeners(code);
    this.channel?.postMessage({ code });
  }

  private readSecret(code: string): SecretSchedule | null {
    const raw = window.localStorage.getItem(SECRET_PREFIX + code);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as SecretSchedule;
    } catch {
      return null;
    }
  }

  private writeSecret(code: string, secret: SecretSchedule): void {
    window.localStorage.setItem(SECRET_PREFIX + code, JSON.stringify(secret));
  }

  private notifyLocalListeners(code: string): void {
    const subs = this.listeners.get(code);
    if (!subs || subs.size === 0) return;
    const stored = this.readPublic(code);
    const snapshot: TournamentSnapshot = stored
      ? {
          tournament: stored.tournament,
          players: stored.players,
          rounds: stored.rounds,
          tableScores: stored.tableScores,
        }
      : {
          tournament: null,
          players: [],
          rounds: [],
          tableScores: {},
        };
    for (const cb of subs) cb(snapshot);
  }

  async getCurrentUid(): Promise<string> {
    return getOrCreateDemoUid();
  }

  async createTournament(input: CreateTournamentInput): Promise<Tournament> {
    const uid = await this.getCurrentUid();
    let code = generateRoomCode(4);
    while (this.readPublic(code)) {
      code = generateRoomCode(4);
    }

    const now = Date.now();
    const tournament: Tournament = {
      code,
      name: input.name.trim() || 'Canasta Tournament',
      hostUid: uid,
      status: 'lobby',
      format: input.format,
      maxRounds: Math.max(1, Math.min(50, Math.floor(input.maxRounds))),
      stopOnFullInteraction: input.stopOnFullInteraction,
      currentRound: 0,
      totalRounds: 0,
      scoredRoundsPerPlayer: 0,
      scheduleSummary: null,
      createdAt: now,
      updatedAt: now,
      expiresAt: computeTournamentExpiresAt('lobby', now),
    };

    this.writePublic(code, {
      tournament,
      players: [],
      rounds: [],
      tableScores: {},
    });
    return tournament;
  }

  async getTournament(rawCode: string): Promise<Tournament | null> {
    const code = normalizeRoomCode(rawCode);
    return this.readPublic(code)?.tournament ?? null;
  }

  async updateTournamentSettings(
    rawCode: string,
    patch: Partial<Pick<Tournament, 'name' | 'format' | 'maxRounds' | 'stopOnFullInteraction'>>,
  ): Promise<void> {
    const code = normalizeRoomCode(rawCode);
    const data = this.readPublic(code);
    if (!data) throw new Error('Tournament not found.');
    const now = Date.now();
    data.tournament = {
      ...data.tournament,
      ...patch,
      updatedAt: now,
      expiresAt: computeTournamentExpiresAt(data.tournament.status, now),
    };
    this.writePublic(code, data);
  }

  async joinAsPlayer(rawCode: string, displayName: string): Promise<JoinTournamentResult> {
    const uid = await this.getCurrentUid();
    const code = normalizeRoomCode(rawCode);
    const trimmedName = displayName.trim();
    if (!trimmedName) throw new Error('Please enter your display name.');

    const data = this.readPublic(code);
    if (!data) {
      throw new Error(`No local demo tournament found with code "${code}".`);
    }

    const existing = data.players.find((p) => p.authUid === uid || p.id === uid);
    if (existing) return { status: 'joined', player: existing };

    if (data.tournament.status === 'finished') {
      throw new Error('This tournament has already finished.');
    }

    if (data.tournament.status !== 'lobby') {
      const unbound = data.players.find(
        (p) => p.authUid === null && p.name.trim().toLowerCase() === trimmedName.toLowerCase(),
      );
      if (unbound) {
        return {
          status: 'confirm_takeover',
          candidatePlayer: unbound,
          tournamentName: data.tournament.name,
        };
      }
      const bound = data.players.find(
        (p) => p.authUid !== null && p.name.trim().toLowerCase() === trimmedName.toLowerCase(),
      );
      if (bound) {
        throw new Error(
          `This tournament has already begun. "${bound.name}" is already linked to another phone—ask the host to release your seat if you switched devices.`,
        );
      }
      throw new Error(
        `This tournament has already begun, and no host-created guest named "${trimmedName}" was found. Double-check the spelling of your name to match how the host entered it, or ask the host for help.`,
      );
    }

    if (data.players.some((p) => p.name.trim().toLowerCase() === trimmedName.toLowerCase())) {
      throw new Error(`"${trimmedName}" is already taken in this lobby.`);
    }

    const player: Player = {
      id: uid,
      name: trimmedName,
      authUid: uid,
      isGuest: false,
      requireRound1Bye: false,
      joinedAt: Date.now(),
    };
    data.players.push(player);
    this.writePublic(code, data);
    return { status: 'joined', player };
  }

  async reclaimPlayerSeat(rawCode: string, playerId: string): Promise<Player> {
    const uid = await this.getCurrentUid();
    const code = normalizeRoomCode(rawCode);
    const data = this.readPublic(code);
    if (!data) throw new Error('Tournament not found.');
    const target = data.players.find((p) => p.id === playerId);
    if (!target) throw new Error('Player seat not found.');
    if (target.authUid && target.authUid !== uid) {
      throw new Error('Seat is linked to another device. Ask the host to release it first.');
    }
    target.authUid = uid;
    target.isGuest = false;
    this.writePublic(code, data);
    return target;
  }

  async addGuestPlayer(rawCode: string, displayName: string): Promise<Player> {
    const code = normalizeRoomCode(rawCode);
    const trimmedName = displayName.trim();
    if (!trimmedName) throw new Error('Enter a name for the guest player.');
    const data = this.readPublic(code);
    if (!data) throw new Error('Tournament not found.');
    if (data.players.some((p) => p.name.trim().toLowerCase() === trimmedName.toLowerCase())) {
      throw new Error(`"${trimmedName}" is already in the lobby.`);
    }

    const suffix =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID().replace(/-/g, '').slice(0, 10)
        : Math.random().toString(36).slice(2, 10);
    const guest: Player = {
      id: `guest_${Date.now().toString(36)}_${suffix}`,
      name: trimmedName,
      authUid: null,
      isGuest: true,
      requireRound1Bye: false,
      joinedAt: Date.now(),
    };
    data.players.push(guest);
    this.writePublic(code, data);
    return guest;
  }

  async setGuestRound1Bye(
    rawCode: string,
    playerId: string,
    requireRound1Bye: boolean,
  ): Promise<void> {
    const code = normalizeRoomCode(rawCode);
    const data = this.readPublic(code);
    if (!data) throw new Error('Tournament not found.');
    const player = data.players.find((p) => p.id === playerId);
    if (player) {
      player.requireRound1Bye = requireRound1Bye;
      this.writePublic(code, data);
    }
  }

  async removePlayer(rawCode: string, playerId: string): Promise<void> {
    const code = normalizeRoomCode(rawCode);
    const data = this.readPublic(code);
    if (!data) return;
    data.players = data.players.filter((p) => p.id !== playerId);
    this.writePublic(code, data);
  }

  async releasePlayerSeat(rawCode: string, playerId: string): Promise<void> {
    const code = normalizeRoomCode(rawCode);
    const data = this.readPublic(code);
    if (!data) return;
    const player = data.players.find((p) => p.id === playerId);
    if (player) {
      player.authUid = null;
      this.writePublic(code, data);
    }
  }

  async startTournament(rawCode: string, schedule: SecretSchedule): Promise<void> {
    const code = normalizeRoomCode(rawCode);
    const data = this.readPublic(code);
    if (!data) throw new Error('Tournament not found.');
    const first = schedule.rounds[0];
    if (!first) throw new Error('Empty schedule.');

    const now = Date.now();
    this.writeSecret(code, schedule);

    data.rounds = [
      {
        roundNumber: 1,
        status: 'active',
        tables: first.tables,
        sittingByePlayerIds: first.sittingByePlayerIds,
        playingByesRevealed: false,
        revealedPlayingByePlayerIds: [],
        startedAt: now,
        finalizedAt: null,
      },
    ];
    data.tableScores = {};
    data.tournament = {
      ...data.tournament,
      status: 'playing',
      currentRound: 1,
      totalRounds: schedule.summary.totalRounds,
      scoredRoundsPerPlayer: schedule.summary.scoredRoundsPerPlayer,
      scheduleSummary: schedule.summary,
      updatedAt: now,
      expiresAt: computeTournamentExpiresAt('playing', now),
    };
    this.writePublic(code, data);
  }

  async submitTableScore(
    rawCode: string,
    roundNumber: number,
    tableNumber: number,
    scores: number[],
    submittedByName: string,
    isHost: boolean,
  ): Promise<SubmitScoreResult> {
    const uid = await this.getCurrentUid();
    const code = normalizeRoomCode(rawCode);
    const data = this.readPublic(code);
    if (!data) throw new Error('Tournament not found.');

    const key = scoreKey(roundNumber, tableNumber);
    const existing = data.tableScores[key];
    const now = Date.now();

    if (existing) {
      if (!isHost) {
        return { saved: false, alreadySubmitted: existing };
      }
      data.tableScores[key] = {
        ...existing,
        scores,
        updatedAt: now,
        overriddenByHost: true,
        dispute: null,
      };
      this.writePublic(code, data);
      return { saved: true };
    }

    data.tableScores[key] = {
      tableNumber,
      scores,
      submittedByUid: uid,
      submittedByName: submittedByName.trim() || (isHost ? 'Host' : 'Player'),
      submittedByRole: isHost ? 'host' : 'player',
      submittedAt: now,
      updatedAt: now,
      overriddenByHost: false,
      dispute: null,
    };
    this.writePublic(code, data);
    return { saved: true };
  }

  async flagScoreDispute(
    rawCode: string,
    roundNumber: number,
    tableNumber: number,
    flaggedByName: string,
    note: string,
  ): Promise<void> {
    const uid = await this.getCurrentUid();
    const code = normalizeRoomCode(rawCode);
    const data = this.readPublic(code);
    if (!data) throw new Error('Tournament not found.');

    const key = scoreKey(roundNumber, tableNumber);
    const existing = data.tableScores[key];
    if (!existing) throw new Error('No submitted score found to flag.');

    existing.dispute = {
      flaggedByUid: uid,
      flaggedByName: flaggedByName.trim() || 'Player',
      note: note.trim().slice(0, 200) || 'Score discrepancy flagged by tablemate.',
      flaggedAt: Date.now(),
    };
    existing.updatedAt = Date.now();
    this.writePublic(code, data);
  }

  async finalizeRoundAndReveal(rawCode: string, roundNumber: number): Promise<void> {
    const code = normalizeRoomCode(rawCode);
    const data = this.readPublic(code);
    const secret = this.readSecret(code);
    if (!data || !secret) throw new Error('Tournament schedule not found.');

    const round = data.rounds.find((r) => r.roundNumber === roundNumber);
    if (!round) throw new Error(`Round ${roundNumber} not found.`);

    const missing = round.tables.filter(
      (t) => !data.tableScores[scoreKey(roundNumber, t.tableNumber)],
    );
    if (missing.length > 0) {
      throw new Error(
        `All ${round.tables.length} tables must have scores before finalizing Round ${roundNumber}.`,
      );
    }

    const secretRound = secret.rounds.find((r) => r.roundNumber === roundNumber);
    const now = Date.now();
    round.status = 'finalized';
    round.playingByesRevealed = true;
    round.revealedPlayingByePlayerIds = secretRound?.playingByePlayerIds ?? [];
    round.finalizedAt = now;

    const isFinalRound = roundNumber >= data.tournament.totalRounds;
    const nextStatus = isFinalRound ? 'finished' : 'round_review';
    data.tournament.status = nextStatus;
    data.tournament.updatedAt = now;
    data.tournament.expiresAt = computeTournamentExpiresAt(nextStatus, now);
    this.writePublic(code, data);
  }

  async advanceToNextRound(rawCode: string): Promise<void> {
    const code = normalizeRoomCode(rawCode);
    const data = this.readPublic(code);
    const secret = this.readSecret(code);
    if (!data || !secret) throw new Error('Tournament schedule not found.');

    const nextRoundNumber = data.tournament.currentRound + 1;
    const nextPlan = secret.rounds.find((r) => r.roundNumber === nextRoundNumber);
    const now = Date.now();

    if (!nextPlan) {
      data.tournament.status = 'finished';
      data.tournament.updatedAt = now;
      data.tournament.expiresAt = computeTournamentExpiresAt('finished', now);
      this.writePublic(code, data);
      return;
    }

    data.rounds.push({
      roundNumber: nextRoundNumber,
      status: 'active',
      tables: nextPlan.tables,
      sittingByePlayerIds: nextPlan.sittingByePlayerIds,
      playingByesRevealed: false,
      revealedPlayingByePlayerIds: [],
      startedAt: now,
      finalizedAt: null,
    });
    data.tournament.currentRound = nextRoundNumber;
    data.tournament.status = 'playing';
    data.tournament.updatedAt = now;
    data.tournament.expiresAt = computeTournamentExpiresAt('playing', now);
    this.writePublic(code, data);
  }

  async deleteTournament(rawCode: string): Promise<void> {
    const code = normalizeRoomCode(rawCode);
    if (!code) return;
    window.localStorage.removeItem(PUBLIC_PREFIX + code);
    window.localStorage.removeItem(SECRET_PREFIX + code);
    this.notifyLocalListeners(code);
    this.channel?.postMessage({ code });
  }

  async cleanupExpiredTournaments(maxToSweep = 5): Promise<number> {
    if (typeof window === 'undefined') return 0;
    const now = Date.now();
    let cleaned = 0;
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(PUBLIC_PREFIX)) keys.push(k);
    }
    for (const key of keys) {
      if (cleaned >= maxToSweep) break;
      const code = key.slice(PUBLIC_PREFIX.length);
      const stored = this.readPublic(code);
      if (stored?.tournament.expiresAt && stored.tournament.expiresAt <= now) {
        await this.deleteTournament(code);
        cleaned += 1;
      }
    }
    return cleaned;
  }

  subscribeTournament(
    rawCode: string,
    onUpdate: (snapshot: TournamentSnapshot) => void,
    _onError: (err: Error) => void,
  ): () => void {
    const code = normalizeRoomCode(rawCode);
    let set = this.listeners.get(code);
    if (!set) {
      set = new Set();
      this.listeners.set(code, set);
    }
    set.add(onUpdate);
    // Emit immediately
    this.notifyLocalListeners(code);

    return () => {
      const current = this.listeners.get(code);
      if (current) {
        current.delete(onUpdate);
        if (current.size === 0) this.listeners.delete(code);
      }
    };
  }
}
