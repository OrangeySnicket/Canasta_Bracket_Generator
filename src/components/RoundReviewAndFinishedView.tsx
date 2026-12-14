import { useState } from 'react';
import {
  ArrowRight,
  Award,
  CheckCircle2,
  EyeOff,
  Home,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { evaluateTableOutcome, formatScore, formatWins, scoreKey } from '../engine/scoring';
import { StandingsTable } from './StandingsTable';
import type {
  Player,
  PlayerStanding,
  PublicRound,
  TableScore,
  Tournament,
} from '../types/tournament';

interface RoundReviewAndFinishedViewProps {
  tournament: Tournament;
  players: Player[];
  rounds: PublicRound[];
  tableScores: Record<string, TableScore>;
  standings: PlayerStanding[];
  isHost: boolean;
  currentPlayerId?: string | null;
  onAdvanceNextRound?: () => Promise<void>;
  onReturnHome: () => void;
}

export function RoundReviewAndFinishedView({
  tournament,
  players,
  rounds,
  tableScores,
  standings,
  isHost,
  currentPlayerId,
  onAdvanceNextRound,
  onReturnHome,
}: RoundReviewAndFinishedViewProps) {
  const [advancing, setAdvancing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const playerMap = new Map(players.map((p) => [p.id, p.name]));
  const isFinished = tournament.status === 'finished';

  const latestRound = rounds
    .filter((r) => r.status === 'finalized')
    .sort((a, b) => b.roundNumber - a.roundNumber)[0];

  const revealedByeIds = latestRound?.revealedPlayingByePlayerIds ?? [];
  const podiumPlayers = standings.filter((s) => s.rank <= 3).slice(0, 6);

  const handleAdvance = async () => {
    if (!onAdvanceNextRound) return;
    setError(null);
    setAdvancing(true);
    try {
      await onAdvanceNextRound();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start next round.');
    } finally {
      setAdvancing(false);
    }
  };

  return (
    <div className="stack-lg">
      {/* Header Banner */}
      <section className="card-felt stack" style={{ textAlign: 'center', alignItems: 'center' }}>
        <span className="badge badge-gold">
          {isFinished ? (
            <>
              <Trophy size={15} aria-hidden="true" /> Tournament Complete
            </>
          ) : (
            <>
              <Sparkles size={15} aria-hidden="true" /> Round {latestRound?.roundNumber} Finalized
            </>
          )}
        </span>
        <h1 style={{ fontSize: 'clamp(1.7rem, 5vw, 2.5rem)' }}>
          {isFinished
            ? `${tournament.name} — Final Results`
            : `Round ${latestRound?.roundNumber} Reveal & Standings`}
        </h1>
        <p style={{ margin: 0, color: 'rgba(252,250,245,0.86)' }}>
          {tournament.totalRounds} Round{tournament.totalRounds === 1 ? '' : 's'} ·{' '}
          {tournament.scoredRoundsPerPlayer} Equal Scored Round
          {tournament.scoredRoundsPerPlayer === 1 ? '' : 's'} per Player
          {tournament.scheduleSummary
            ? ` · ${tournament.scheduleSummary.interactionCoveragePct}% Pairwise Interaction`
            : ''}
        </p>
      </section>

      {/* Blind Playing Bye Reveal Card for the Latest Finalized Round */}
      {latestRound && (
        <section className="card-gold stack">
          <div className="row-wrap">
            <span className="badge badge-crimson">
              <EyeOff size={14} aria-hidden="true" /> Round {latestRound.roundNumber} Blind Playing
              Bye Reveal
            </span>
          </div>

          {revealedByeIds.length > 0 ? (
            <>
              <h2 style={{ fontSize: '1.35rem' }}>
                {revealedByeIds.map((id) => playerMap.get(id) ?? 'Player').join(', ')}{' '}
                {revealedByeIds.length === 1 ? 'had a' : 'each had a'} Blind Playing Bye!
              </h2>
              <p style={{ margin: 0 }}>
                To keep every player at exactly{' '}
                <strong>{tournament.scoredRoundsPerPlayer} scored rounds</strong>,{' '}
                {revealedByeIds.length === 1 ? 'this player’s' : 'these players’'} Round{' '}
                {latestRound.roundNumber} game does not count toward their personal wins or Margin
                of Victory. Their partners still receive full credit!
              </p>
            </>
          ) : (
            <>
              <h2 style={{ fontSize: '1.25rem' }}>
                <CheckCircle2
                  size={20}
                  aria-hidden="true"
                  style={{ verticalAlign: '-3px', marginRight: 6, color: 'var(--felt-800)' }}
                />
                No Playing Byes in Round {latestRound.roundNumber}
              </h2>
              <p className="hint" style={{ margin: 0 }}>
                Every seated player&apos;s Round {latestRound.roundNumber} result counts toward
                standings.
              </p>
            </>
          )}
        </section>
      )}

      {/* Championship Podium (when Finished) */}
      {isFinished && podiumPlayers.length > 0 && (
        <section className="stack" aria-labelledby="podium-heading">
          <h2 id="podium-heading" style={{ fontSize: '1.4rem' }}>
            <Award size={20} aria-hidden="true" style={{ verticalAlign: '-3px', marginRight: 6 }} />
            Championship Podium
          </h2>
          <div className="podium-grid">
            {podiumPlayers.map((p) => (
              <div
                key={p.playerId}
                className={`podium-card rank-${Math.min(3, p.rank)}`}
              >
                <span className="badge badge-gold">
                  {p.rank === 1 ? 'Champion' : p.rank === 2 ? '2nd Place' : '3rd Place'}
                  {p.isTiedRank ? ' (Tied)' : ''}
                </span>
                <div style={{ fontFamily: 'var(--font-display)', fontSize: '1.45rem', fontWeight: 800 }}>
                  {p.playerName}
                </div>
                <div className="mono-num" style={{ fontSize: '1.1rem', color: 'var(--felt-900)' }}>
                  {formatWins(p.wins)} Win{p.wins === 1 ? '' : 's'}
                </div>
                <div className="hint mono-num">
                  +{formatScore(p.marginOfVictory)} Total MOV
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Host Next Round Action (when in round_review) */}
      {!isFinished && (
        <section className="card row-between">
          <div>
            <h2 style={{ fontSize: '1.15rem' }}>
              {isHost
                ? `Ready for Round ${tournament.currentRound + 1} of ${tournament.totalRounds}?`
                : `Waiting for Host to Start Round ${tournament.currentRound + 1}...`}
            </h2>
            <p className="hint" style={{ margin: '0.2rem 0 0' }}>
              New table and partner assignments will appear on every phone automatically.
            </p>
          </div>
          {isHost && (
            <button
              type="button"
              className="btn btn-gold"
              disabled={advancing}
              onClick={handleAdvance}
            >
              {advancing ? 'Dealing...' : `Start Round ${tournament.currentRound + 1}`}
              <ArrowRight size={17} aria-hidden="true" />
            </button>
          )}
        </section>
      )}

      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}

      {/* Latest Round Table Results */}
      {latestRound && (
        <section className="stack" aria-labelledby="round-results-heading">
          <h2 id="round-results-heading" style={{ fontSize: '1.3rem' }}>
            Round {latestRound.roundNumber} Table Scores
          </h2>
          <div className="tables-grid">
            {latestRound.tables.map((table) => {
              const score = tableScores[scoreKey(latestRound.roundNumber, table.tableNumber)];
              if (!score) return null;
              const outcome = evaluateTableOutcome(table, score);
              return (
                <div className="table-card" key={table.tableNumber}>
                  <div className="table-card-header">
                    <strong>Table {table.tableNumber}</strong>
                    <span className="badge badge-dark">
                      {outcome.isTie
                        ? 'Split Win (0 MOV)'
                        : `+${formatScore(outcome.marginOfVictory)} MOV`}
                    </span>
                  </div>
                  <div className="table-card-body">
                    {table.teams.map((team) => {
                      const isWinner = outcome.winningTeamIndices.includes(team.teamIndex);
                      return (
                        <div
                          key={team.teamIndex}
                          className={`team-box ${isWinner ? 'is-winner' : ''}`}
                        >
                          <div className="row-wrap" style={{ gap: '0.35rem' }}>
                            {team.playerIds.map((pid, idx) => {
                              const isPB = revealedByeIds.includes(pid);
                              return (
                                <span key={pid} style={{ fontWeight: 700 }}>
                                  {idx > 0 ? ' & ' : ''}
                                  <span className={isPB ? 'strikethrough' : ''}>
                                    {playerMap.get(pid) ?? 'Player'}
                                  </span>
                                  {isPB && (
                                    <span
                                      className="badge badge-crimson"
                                      style={{ marginInlineStart: '0.3rem', fontSize: '0.7rem' }}
                                    >
                                      Playing Bye
                                    </span>
                                  )}
                                </span>
                              );
                            })}
                          </div>
                          <div className="mono-num">
                            {formatScore(score.scores[team.teamIndex])}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Full Standings + Round-by-Round Breakdowns */}
      <section className="card stack">
        <StandingsTable
          standings={standings}
          players={players}
          currentPlayerId={currentPlayerId}
          caption={
            isFinished
              ? 'Final Tournament Standings & Round-by-Round Breakdown'
              : `Live Standings After Round ${latestRound?.roundNumber ?? 0}`
          }
          defaultExpandAll={isFinished}
        />
      </section>

      {isFinished && (
        <div className="stack" style={{ alignItems: 'center' }}>
          <p className="hint" style={{ margin: 0, textAlign: 'center' }}>
            Completed tournaments and their player records are automatically cleaned up after 24
            hours.
          </p>
          <div className="row-wrap" style={{ justifyContent: 'center' }}>
            <button type="button" className="btn btn-primary" onClick={onReturnHome}>
              <Home size={17} aria-hidden="true" /> Return Home / New Tournament
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
