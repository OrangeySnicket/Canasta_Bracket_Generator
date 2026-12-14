import { isFirebaseConfigured } from './firebase';
import { FirestoreTournamentRepository } from './firestoreRepository';
import { LocalDemoTournamentRepository } from './demoRepository';
import type { BackendMode } from './sessionStorage';
import type { TournamentRepository } from './tournamentRepository';

let firestoreRepo: FirestoreTournamentRepository | null = null;
let demoRepo: LocalDemoTournamentRepository | null = null;

export function getDefaultBackendMode(): BackendMode {
  return isFirebaseConfigured ? 'firebase' : 'demo';
}

export function getRepository(mode: BackendMode): TournamentRepository {
  if (mode === 'firebase') {
    if (!firestoreRepo) firestoreRepo = new FirestoreTournamentRepository();
    return firestoreRepo;
  }
  if (!demoRepo) demoRepo = new LocalDemoTournamentRepository();
  return demoRepo;
}
