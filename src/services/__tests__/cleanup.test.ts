import { describe, expect, it } from 'vitest';
import {
  COMPLETED_TOURNAMENT_TTL_MS,
  INACTIVE_TOURNAMENT_TTL_MS,
  computeTournamentExpiresAt,
} from '../tournamentRepository';

describe('tournament expiration calculation', () => {
  it('sets 24-hour expiration for completed tournaments', () => {
    const now = 1_700_000_000_000;
    expect(COMPLETED_TOURNAMENT_TTL_MS).toBe(24 * 60 * 60 * 1000);
    expect(computeTournamentExpiresAt('finished', now)).toBe(now + 24 * 60 * 60 * 1000);
  });

  it('sets 96-hour inactivity expiration for incomplete tournaments (lobby, playing, round_review)', () => {
    const now = 1_700_000_000_000;
    expect(INACTIVE_TOURNAMENT_TTL_MS).toBe(96 * 60 * 60 * 1000);
    expect(computeTournamentExpiresAt('lobby', now)).toBe(now + 96 * 60 * 60 * 1000);
    expect(computeTournamentExpiresAt('playing', now)).toBe(now + 96 * 60 * 60 * 1000);
    expect(computeTournamentExpiresAt('round_review', now)).toBe(now + 96 * 60 * 60 * 1000);
  });
});
