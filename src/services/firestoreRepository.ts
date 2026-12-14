import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentReference,
  type Unsubscribe,
} from 'firebase/firestore';
import { ensureAnonymousUid, getFirebaseServices } from './firebase';
import {
  computeTournamentExpiresAt,
  generateRoomCode,
  normalizeRoomCode,
  type CreateTournamentInput,
  type JoinTournamentResult,
  type SubmitScoreResult,
  type TournamentRepository,
} from './tournamentRepository';
import { scoreKey } from '../engine/scoring';
import type {
  Player,
  PublicRound,
  SecretSchedule,
  TableScore,
  Tournament,
  TournamentSnapshot,
} from '../types/tournament';

export class FirestoreTournamentRepository implements TournamentRepository {
  readonly mode = 'firebase' as const;

  async getCurrentUid(): Promise<string> {
    return ensureAnonymousUid();
  }

  async createTournament(input: CreateTournamentInput): Promise<Tournament> {
    const uid = await ensureAnonymousUid();
    const { db } = getFirebaseServices();

    const trimmedName = input.name.trim() || 'Canasta Tournament';
    const maxRounds = Math.max(1, Math.min(50, Math.floor(input.maxRounds)));

    // Find an unused 4-char room code
    let code = '';
    for (let attempt = 0; attempt < 12; attempt++) {
      const candidate = generateRoomCode(attempt < 8 ? 4 : 5);
      const ref = doc(db, 'tournaments', candidate);
      const existing = await getDoc(ref);
      if (!existing.exists()) {
        code = candidate;
        break;
      }
    }
    if (!code) {
      throw new Error('Could not allocate a unique game code. Please try again.');
    }

    const now = Date.now();
    const tournament: Tournament = {
      code,
      name: trimmedName,
      hostUid: uid,
      status: 'lobby',
      format: input.format,
      maxRounds,
      stopOnFullInteraction: input.stopOnFullInteraction,
      currentRound: 0,
      totalRounds: 0,
      scoredRoundsPerPlayer: 0,
      scheduleSummary: null,
      createdAt: now,
      updatedAt: now,
      expiresAt: computeTournamentExpiresAt('lobby', now),
    };

    await setDoc(doc(db, 'tournaments', code), tournament);
    return tournament;
  }

  async getTournament(rawCode: string): Promise<Tournament | null> {
    await ensureAnonymousUid();
    const { db } = getFirebaseServices();
    const code = normalizeRoomCode(rawCode);
    if (!code) return null;
    const snap = await getDoc(doc(db, 'tournaments', code));
    return snap.exists() ? (snap.data() as Tournament) : null;
  }

  async updateTournamentSettings(
    rawCode: string,
    patch: Partial<Pick<Tournament, 'name' | 'format' | 'maxRounds' | 'stopOnFullInteraction'>>,
  ): Promise<void> {
    await ensureAnonymousUid();
    const { db } = getFirebaseServices();
    const code = normalizeRoomCode(rawCode);
    const now = Date.now();
    await updateDoc(doc(db, 'tournaments', code), {
      ...patch,
      updatedAt: now,
      expiresAt: computeTournamentExpiresAt('lobby', now),
    });
  }

  async joinAsPlayer(rawCode: string, displayName: string): Promise<JoinTournamentResult> {
    const uid = await ensureAnonymousUid();
    const { db } = getFirebaseServices();
    const code = normalizeRoomCode(rawCode);
    const trimmedName = displayName.trim();

    if (!trimmedName) {
      throw new Error('Please enter your display name.');
    }

    const tournamentRef = doc(db, 'tournaments', code);
    const tournamentSnap = await getDoc(tournamentRef);
    if (!tournamentSnap.exists()) {
      throw new Error(`No tournament found with code "${code}". Check the code and try again.`);
    }
    const tournament = tournamentSnap.data() as Tournament;

    // Check if this device's anonymous UID already owns a seat (seamless reconnection!)
    const playersCol = collection(db, 'tournaments', code, 'players');
    const playersSnap = await getDocs(playersCol);
    const existingPlayers = playersSnap.docs.map((d) => d.data() as Player);

    const ownSeat = existingPlayers.find((p) => p.authUid === uid || p.id === uid);
    if (ownSeat) {
      return { status: 'joined', player: ownSeat };
    }

    if (tournament.status === 'finished') {
      throw new Error('This tournament has already finished.');
    }

    if (tournament.status !== 'lobby') {
      // Check for an identical-name host-created guest (or host-released unbound seat) to offer takeover!
      const matchUnbound = existingPlayers.find(
        (p) => p.authUid === null && p.name.trim().toLowerCase() === trimmedName.toLowerCase(),
      );
      if (matchUnbound) {
        return {
          status: 'confirm_takeover',
          candidatePlayer: matchUnbound,
          tournamentName: tournament.name,
        };
      }

      const matchBound = existingPlayers.find(
        (p) => p.authUid !== null && p.name.trim().toLowerCase() === trimmedName.toLowerCase(),
      );
      if (matchBound) {
        throw new Error(
          `This tournament has already begun. "${matchBound.name}" is already linked to another phone—ask the host to release your seat if you switched devices.`,
        );
      }

      throw new Error(
        `This tournament has already begun, and no host-created guest named "${trimmedName}" was found. Double-check the spelling of your name to match how the host entered it, or ask the host for help.`,
      );
    }

    const duplicate = existingPlayers.find(
      (p) => p.name.trim().toLowerCase() === trimmedName.toLowerCase(),
    );
    if (duplicate) {
      throw new Error(`The name "${trimmedName}" is already taken in this lobby. Try adding a last initial.`);
    }

    const player: Player = {
      id: uid,
      name: trimmedName,
      authUid: uid,
      isGuest: false,
      joinedAt: Date.now(),
    };

    await setDoc(doc(db, 'tournaments', code, 'players', uid), player);
    return { status: 'joined', player };
  }

  async reclaimPlayerSeat(rawCode: string, playerId: string): Promise<Player> {
    const uid = await ensureAnonymousUid();
    const { db } = getFirebaseServices();
    const code = normalizeRoomCode(rawCode);
    const playerRef = doc(db, 'tournaments', code, 'players', playerId);

    const updated = await runTransaction(db, async (tx) => {
      const snap = await tx.get(playerRef);
      if (!snap.exists()) {
        throw new Error('Player seat not found.');
      }
      const data = snap.data() as Player;
      if (data.authUid && data.authUid !== uid) {
        throw new Error('That seat is currently linked to another phone. Ask the host to release it first.');
      }
      const next: Player = {
        ...data,
        authUid: uid,
        isGuest: false,
      };
      tx.update(playerRef, { authUid: uid, isGuest: false });
      return next;
    });

    return updated;
  }

  async addGuestPlayer(rawCode: string, displayName: string): Promise<Player> {
    await ensureAnonymousUid();
    const { db } = getFirebaseServices();
    const code = normalizeRoomCode(rawCode);
    const trimmedName = displayName.trim();
    if (!trimmedName) {
      throw new Error('Enter a name for the guest player.');
    }

    const suffix =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID().replace(/-/g, '').slice(0, 10)
        : Math.random().toString(36).slice(2, 10);
    const id = `guest_${Date.now().toString(36)}_${suffix}`;
    const guest: Player = {
      id,
      name: trimmedName,
      authUid: null,
      isGuest: true,
      joinedAt: Date.now(),
    };

    await setDoc(doc(db, 'tournaments', code, 'players', id), guest);
    return guest;
  }

  async setGuestRound1Bye(
    rawCode: string,
    playerId: string,
    requireRound1Bye: boolean,
  ): Promise<void> {
    await ensureAnonymousUid();
    const { db } = getFirebaseServices();
    const code = normalizeRoomCode(rawCode);
    await updateDoc(doc(db, 'tournaments', code, 'players', playerId), {
      requireRound1Bye,
    });
  }

  async removePlayer(rawCode: string, playerId: string): Promise<void> {
    await ensureAnonymousUid();
    const { db } = getFirebaseServices();
    const code = normalizeRoomCode(rawCode);
    await deleteDoc(doc(db, 'tournaments', code, 'players', playerId));
  }

  async releasePlayerSeat(rawCode: string, playerId: string): Promise<void> {
    await ensureAnonymousUid();
    const { db } = getFirebaseServices();
    const code = normalizeRoomCode(rawCode);
    await updateDoc(doc(db, 'tournaments', code, 'players', playerId), {
      authUid: null,
    });
  }

  async startTournament(rawCode: string, schedule: SecretSchedule): Promise<void> {
    await ensureAnonymousUid();
    const { db } = getFirebaseServices();
    const code = normalizeRoomCode(rawCode);

    const firstRoundPlan = schedule.rounds[0];
    if (!firstRoundPlan) {
      throw new Error('Schedule has no rounds.');
    }

    const now = Date.now();
    // Public Round 1 NEVER includes Playing Byes!
    const publicRound1: PublicRound = {
      roundNumber: 1,
      status: 'active',
      tables: firstRoundPlan.tables,
      sittingByePlayerIds: firstRoundPlan.sittingByePlayerIds,
      playingByesRevealed: false,
      revealedPlayingByePlayerIds: [],
      startedAt: now,
      finalizedAt: null,
    };

    const batch = writeBatch(db);
    // Secret schedule (including all Blind Playing Byes & future rounds) stays in host-only subcollection
    batch.set(doc(db, 'tournaments', code, 'hostSecrets', 'schedule'), schedule);
    batch.set(doc(db, 'tournaments', code, 'rounds', '1'), publicRound1);
    batch.update(doc(db, 'tournaments', code), {
      status: 'playing',
      currentRound: 1,
      totalRounds: schedule.summary.totalRounds,
      scoredRoundsPerPlayer: schedule.summary.scoredRoundsPerPlayer,
      scheduleSummary: schedule.summary,
      updatedAt: now,
      expiresAt: computeTournamentExpiresAt('playing', now),
    });

    await batch.commit();
  }

  async submitTableScore(
    rawCode: string,
    roundNumber: number,
    tableNumber: number,
    scores: number[],
    submittedByName: string,
    isHost: boolean,
  ): Promise<SubmitScoreResult> {
    const uid = await ensureAnonymousUid();
    const { db } = getFirebaseServices();
    const code = normalizeRoomCode(rawCode);
    const scoreRef = doc(
      db,
      'tournaments',
      code,
      'rounds',
      String(roundNumber),
      'tableScores',
      String(tableNumber),
    );

    return runTransaction(db, async (tx) => {
      const existingSnap = await tx.get(scoreRef);
      const now = Date.now();

      if (existingSnap.exists()) {
        const existing = existingSnap.data() as TableScore;
        if (!isHost) {
          // Protect against accidental duplicate/conflicting submissions from players at the same table
          return { saved: false, alreadySubmitted: existing };
        }
        const overridden: TableScore = {
          tableNumber,
          scores,
          submittedByUid: existing.submittedByUid,
          submittedByName: existing.submittedByName,
          submittedByRole: existing.submittedByRole,
          submittedAt: existing.submittedAt,
          updatedAt: now,
          overriddenByHost: true,
          dispute: null,
        };
        tx.set(scoreRef, overridden);
        return { saved: true };
      }

      const fresh: TableScore = {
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
      tx.set(scoreRef, fresh);
      return { saved: true };
    });
  }

  async flagScoreDispute(
    rawCode: string,
    roundNumber: number,
    tableNumber: number,
    flaggedByName: string,
    note: string,
  ): Promise<void> {
    const uid = await ensureAnonymousUid();
    const { db } = getFirebaseServices();
    const code = normalizeRoomCode(rawCode);
    const scoreRef = doc(
      db,
      'tournaments',
      code,
      'rounds',
      String(roundNumber),
      'tableScores',
      String(tableNumber),
    );

    await updateDoc(scoreRef, {
      dispute: {
        flaggedByUid: uid,
        flaggedByName: flaggedByName.trim() || 'Player',
        note: note.trim().slice(0, 200) || 'Score discrepancy flagged by tablemate.',
        flaggedAt: Date.now(),
      },
      updatedAt: Date.now(),
    });
  }

  async finalizeRoundAndReveal(rawCode: string, roundNumber: number): Promise<void> {
    await ensureAnonymousUid();
    const { db } = getFirebaseServices();
    const code = normalizeRoomCode(rawCode);

    const [tSnap, secretSnap, roundSnap, scoresSnap] = await Promise.all([
      getDoc(doc(db, 'tournaments', code)),
      getDoc(doc(db, 'tournaments', code, 'hostSecrets', 'schedule')),
      getDoc(doc(db, 'tournaments', code, 'rounds', String(roundNumber))),
      getDocs(collection(db, 'tournaments', code, 'rounds', String(roundNumber), 'tableScores')),
    ]);

    if (!tSnap.exists() || !secretSnap.exists() || !roundSnap.exists()) {
      throw new Error('Could not load tournament schedule to finalize this round.');
    }

    const tournament = tSnap.data() as Tournament;
    const secret = secretSnap.data() as SecretSchedule;
    const round = roundSnap.data() as PublicRound;

    if (scoresSnap.size < round.tables.length) {
      throw new Error(
        `All ${round.tables.length} tables must have scores before finalizing Round ${roundNumber}.`,
      );
    }

    const secretRound = secret.rounds.find((r) => r.roundNumber === roundNumber);
    const revealedPlayingByes = secretRound?.playingByePlayerIds ?? [];
    const now = Date.now();
    const isFinalRound = roundNumber >= tournament.totalRounds;

    const batch = writeBatch(db);
    batch.update(doc(db, 'tournaments', code, 'rounds', String(roundNumber)), {
      status: 'finalized',
      playingByesRevealed: true,
      revealedPlayingByePlayerIds: revealedPlayingByes,
      finalizedAt: now,
    });
    const nextStatus = isFinalRound ? 'finished' : 'round_review';
    batch.update(doc(db, 'tournaments', code), {
      status: nextStatus,
      updatedAt: now,
      expiresAt: computeTournamentExpiresAt(nextStatus, now),
    });

    await batch.commit();
  }

  async advanceToNextRound(rawCode: string): Promise<void> {
    await ensureAnonymousUid();
    const { db } = getFirebaseServices();
    const code = normalizeRoomCode(rawCode);

    const [tSnap, secretSnap] = await Promise.all([
      getDoc(doc(db, 'tournaments', code)),
      getDoc(doc(db, 'tournaments', code, 'hostSecrets', 'schedule')),
    ]);

    if (!tSnap.exists() || !secretSnap.exists()) {
      throw new Error('Tournament schedule not found.');
    }

    const tournament = tSnap.data() as Tournament;
    const secret = secretSnap.data() as SecretSchedule;
    const nextRoundNumber = tournament.currentRound + 1;
    const nextPlan = secret.rounds.find((r) => r.roundNumber === nextRoundNumber);

    if (!nextPlan) {
      const now = Date.now();
      await updateDoc(doc(db, 'tournaments', code), {
        status: 'finished',
        updatedAt: now,
        expiresAt: computeTournamentExpiresAt('finished', now),
      });
      return;
    }

    const now = Date.now();
    const publicNextRound: PublicRound = {
      roundNumber: nextRoundNumber,
      status: 'active',
      tables: nextPlan.tables,
      sittingByePlayerIds: nextPlan.sittingByePlayerIds,
      playingByesRevealed: false,
      revealedPlayingByePlayerIds: [],
      startedAt: now,
      finalizedAt: null,
    };

    const batch = writeBatch(db);
    batch.set(doc(db, 'tournaments', code, 'rounds', String(nextRoundNumber)), publicNextRound);
    batch.update(doc(db, 'tournaments', code), {
      status: 'playing',
      currentRound: nextRoundNumber,
      updatedAt: now,
      expiresAt: computeTournamentExpiresAt('playing', now),
    });
    await batch.commit();
  }

  async deleteTournament(rawCode: string): Promise<void> {
    await ensureAnonymousUid();
    const { db } = getFirebaseServices();
    const code = normalizeRoomCode(rawCode);
    if (!code) return;

    const subdocRefs: DocumentReference[] = [];

    // 1. Collect all players, rounds, and nested tableScores
    const [playersSnap, roundsSnap] = await Promise.all([
      getDocs(collection(db, 'tournaments', code, 'players')),
      getDocs(collection(db, 'tournaments', code, 'rounds')),
    ]);

    for (const pDoc of playersSnap.docs) {
      subdocRefs.push(pDoc.ref);
    }

    const scoreSnaps = await Promise.all(
      roundsSnap.docs.map((rDoc) =>
        getDocs(collection(db, 'tournaments', code, 'rounds', rDoc.id, 'tableScores')),
      ),
    );
    for (const sSnap of scoreSnaps) {
      for (const sDoc of sSnap.docs) {
        subdocRefs.push(sDoc.ref);
      }
    }
    for (const rDoc of roundsSnap.docs) {
      subdocRefs.push(rDoc.ref);
    }

    // Also delete hostSecrets/schedule by known path (no read needed, preserving secret privacy!)
    subdocRefs.push(doc(db, 'tournaments', code, 'hostSecrets', 'schedule'));

    // 2. Delete all subcollection docs FIRST in chunks <= 400 so parent tournament
    //    exists while Firestore rules verify host ownership or expiration.
    const CHUNK_SIZE = 400;
    for (let i = 0; i < subdocRefs.length; i += CHUNK_SIZE) {
      const batch = writeBatch(db);
      for (const ref of subdocRefs.slice(i, i + CHUNK_SIZE)) {
        batch.delete(ref);
      }
      await batch.commit();
    }

    // 3. Finally delete the parent tournament document itself
    await deleteDoc(doc(db, 'tournaments', code));
  }

  async cleanupExpiredTournaments(maxToSweep = 5): Promise<number> {
    try {
      await ensureAnonymousUid();
      const { db } = getFirebaseServices();
      // 10-minute buffer below client clock prevents normal clock skew from failing
      // Firestore's authoritative `expiresAt <= request.time.toMillis()` rule check.
      const safeCutoff = Date.now() - 10 * 60 * 1000;
      const capped = Math.max(1, Math.min(10, Math.floor(maxToSweep)));
      const expiredQuery = query(
        collection(db, 'tournaments'),
        where('expiresAt', '<=', safeCutoff),
        limit(capped),
      );
      const snap = await getDocs(expiredQuery);
      let cleaned = 0;
      for (const tDoc of snap.docs) {
        try {
          await this.deleteTournament(tDoc.id);
          cleaned += 1;
        } catch {
          // Ignore individual failures (e.g., another client cleaned it simultaneously)
        }
      }
      return cleaned;
    } catch {
      // Never surface background cleanup errors to users
      return 0;
    }
  }

  subscribeTournament(
    rawCode: string,
    onUpdate: (snapshot: TournamentSnapshot) => void,
    onError: (err: Error) => void,
  ): () => void {
    const code = normalizeRoomCode(rawCode);
    const { db } = getFirebaseServices();

    let tournament: Tournament | null = null;
    let players: Player[] = [];
    let rounds: PublicRound[] = [];
    const tableScoresByRound = new Map<number, Record<string, TableScore>>();
    const scoreUnsubs = new Map<number, Unsubscribe>();

    const emit = () => {
      const mergedScores: Record<string, TableScore> = {};
      for (const map of tableScoresByRound.values()) {
        Object.assign(mergedScores, map);
      }
      onUpdate({
        tournament,
        players,
        rounds,
        tableScores: mergedScores,
      });
    };

    const unsubTournament = onSnapshot(
      doc(db, 'tournaments', code),
      (snap) => {
        tournament = snap.exists() ? (snap.data() as Tournament) : null;
        emit();
      },
      (err) => onError(err),
    );

    const unsubPlayers = onSnapshot(
      query(collection(db, 'tournaments', code, 'players'), orderBy('joinedAt', 'asc')),
      (snap) => {
        players = snap.docs.map((d) => d.data() as Player);
        emit();
      },
      (err) => onError(err),
    );

    const unsubRounds = onSnapshot(
      query(collection(db, 'tournaments', code, 'rounds'), orderBy('roundNumber', 'asc')),
      (snap) => {
        rounds = snap.docs.map((d) => d.data() as PublicRound);

        // Subscribe to tableScores subcollection for every newly published round
        const activeRoundNums = new Set(rounds.map((r) => r.roundNumber));
        for (const [rNum, unsub] of scoreUnsubs.entries()) {
          if (!activeRoundNums.has(rNum)) {
            unsub();
            scoreUnsubs.delete(rNum);
            tableScoresByRound.delete(rNum);
          }
        }

        for (const round of rounds) {
          if (!scoreUnsubs.has(round.roundNumber)) {
            const unsubScore = onSnapshot(
              collection(db, 'tournaments', code, 'rounds', String(round.roundNumber), 'tableScores'),
              (scoreSnap) => {
                const map: Record<string, TableScore> = {};
                for (const d of scoreSnap.docs) {
                  const s = d.data() as TableScore;
                  map[scoreKey(round.roundNumber, s.tableNumber)] = s;
                }
                tableScoresByRound.set(round.roundNumber, map);
                emit();
              },
              (err) => onError(err),
            );
            scoreUnsubs.set(round.roundNumber, unsubScore);
          }
        }

        emit();
      },
      (err) => onError(err),
    );

    return () => {
      unsubTournament();
      unsubPlayers();
      unsubRounds();
      for (const unsub of scoreUnsubs.values()) unsub();
      scoreUnsubs.clear();
    };
  }
}
