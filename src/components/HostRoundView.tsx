import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Coffee,
  Edit3,
  Eye,
  Flag,
  Monitor,
  Smartphone,
  Trophy,
  Unlock,
} from 'lucide-react';
import { evaluateTableOutcome, formatScore, scoreKey } from '../engine/scoring';
import { ModalDialog } from './ModalDialog';
import { ScoreEntryForm } from './ScoreEntryForm';
import { StandingsTable } from './StandingsTable';
import type {
  Player,
  PlayerStanding,
  PublicRound,
  TableAssignment,
  TableScore,
  Tournament,
} from '../types/tournament';

interface HostRoundViewProps {
  tournament: Tournament;
  players: Player[];
  hostUid: string;
  activeRound: PublicRound;
  tableScores: Record<string, TableScore>;
  standings: PlayerStanding[];
  tvMode: boolean;
  onToggleTvMode: () => void;
  onHostSaveScore: (
    roundNumber: number,
    tableNumber: number,
    scores: number[],
  ) => Promise<void>;
  onFinalizeRound: (roundNumber: number) => Promise<void>;
  onReleaseSeat: (playerId: string) => Promise<void>;
}

export function HostRoundView({
  tournament,
  players,
  hostUid,
  activeRound,
  tableScores,
  standings,
  tvMode,
  onToggleTvMode,
  onHostSaveScore,
  onFinalizeRound,
  onReleaseSeat,
}: HostRoundViewProps) {
  const [editingTable, setEditingTable] = useState<TableAssignment | null>(null);
  const [showStandings, setShowStandings] = useState(false);
  const [showReconnectModal, setShowReconnectModal] = useState(false);
  const [finalizing, setFinalizing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const playerMap = new Map(players.map((p) => [p.id, p.name]));

  // Check if host is also playing in this tournament
  const hostPlayer = players.find((p) => p.authUid === hostUid) ?? null;
  const hostTable = hostPlayer
    ? activeRound.tables.find((t) =>
        t.teams.some((team) => team.playerIds.includes(hostPlayer.id)),
      ) ?? null
    : null;
  const hostTeam =
    hostPlayer && hostTable
      ? hostTable.teams.find((team) => team.playerIds.includes(hostPlayer.id)) ?? null
      : null;
  const hostPartnerId =
    hostPlayer && hostTeam
      ? hostTeam.playerIds.find((id) => id !== hostPlayer.id) ?? null
      : null;

  const scoredCount = activeRound.tables.filter((t) =>
    Boolean(tableScores[scoreKey(activeRound.roundNumber, t.tableNumber)]),
  ).length;
  const allScored = scoredCount === activeRound.tables.length;
  const disputeCount = activeRound.tables.filter(
    (t) => Boolean(tableScores[scoreKey(activeRound.roundNumber, t.tableNumber)]?.dispute),
  ).length;

  const handleFinalize = async () => {
    setError(null);
    setFinalizing(true);
    try {
      await onFinalizeRound(activeRound.roundNumber);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to finalize round.');
    } finally {
      setFinalizing(false);
    }
  };

  return (
    <div className="stack-lg">
      {/* Round Header Banner */}
      <section className="card-felt">
        <div className="row-between">
          <div className="stack" style={{ gap: '0.35rem' }}>
            <div className="row-wrap">
              <span className="badge badge-gold">
                Round {activeRound.roundNumber} of {tournament.totalRounds}
              </span>
              <span className="badge badge-dark">
                Room <span className="mono-num">{tournament.code}</span>
              </span>
              <span className="badge badge-dark">
                {scoredCount} / {activeRound.tables.length} Tables Scored
              </span>
            </div>
            <h1 style={{ fontSize: 'clamp(1.4rem, 4vw, 2rem)' }}>
              {tournament.name} — Live Tables
            </h1>
            <p style={{ margin: 0, fontSize: '0.9rem', color: 'rgba(252,250,245,0.82)' }}>
              Any Blind Playing Byes stay strictly hidden during play and are revealed after all
              scores are finalized.
            </p>
          </div>

          <div className="row-wrap">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={onToggleTvMode}
              aria-pressed={tvMode}
            >
              <Monitor size={15} aria-hidden="true" />
              {tvMode ? 'Exit TV View' : 'TV / Shared Display'}
            </button>
            {!tvMode && (
              <>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setShowStandings((v) => !v)}
                >
                  <Trophy size={15} aria-hidden="true" />
                  {showStandings ? 'Hide Standings' : 'Standings'}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setShowReconnectModal(true)}
                >
                  <Smartphone size={15} aria-hidden="true" /> Reconnect Help
                </button>
              </>
            )}
          </div>
        </div>
      </section>

      {/* Host-as-player quick seat reminder */}
      {hostPlayer && !tvMode && (
        <div className="card-gold row-between">
          <div>
            <strong>Your Seat ({hostPlayer.name}):</strong>{' '}
            {activeRound.sittingByePlayerIds.includes(hostPlayer.id)
              ? 'Sitting Bye this round!'
              : hostTable
                ? `Table ${hostTable.tableNumber} with ${hostPartnerId ? playerMap.get(hostPartnerId) : 'Partner'}`
                : 'Unassigned'}
          </div>
          {hostTable && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => setEditingTable(hostTable)}
            >
              Enter My Table Score
            </button>
          )}
        </div>
      )}

      {disputeCount > 0 && (
        <div className="alert alert-error" role="alert">
          <Flag size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
          <span>
            <strong>
              {disputeCount} table{disputeCount > 1 ? 's' : ''} flagged a score discrepancy!
            </strong>{' '}
            Review highlighted tables below and edit scores to resolve before finalizing.
          </span>
        </div>
      )}

      {error && (
        <div className="alert alert-error" role="alert">
          <AlertTriangle size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{error}</span>
        </div>
      )}

      {/* Optional Prior-Round Standings Drawer */}
      {showStandings && !tvMode && (
        <section className="card stack">
          <StandingsTable
            standings={standings}
            players={players}
            currentPlayerId={hostPlayer?.id}
            caption={`Official Standings Through Round ${Math.max(0, activeRound.roundNumber - 1)}`}
          />
        </section>
      )}

      {/* Active Tables Grid */}
      <section className="tables-grid" aria-label="Round table assignments">
        {activeRound.tables.map((table) => {
          const score = tableScores[scoreKey(activeRound.roundNumber, table.tableNumber)] ?? null;
          const outcome = score ? evaluateTableOutcome(table, score) : null;
          const hasDispute = Boolean(score?.dispute);

          return (
            <article
              key={table.tableNumber}
              className={`table-card ${hasDispute ? 'has-dispute' : ''}`}
            >
              <div className="table-card-header">
                <strong style={{ fontFamily: 'var(--font-display)', fontSize: '1.15rem' }}>
                  Table {table.tableNumber}
                </strong>
                {hasDispute ? (
                  <span className="badge badge-crimson">
                    <Flag size={12} aria-hidden="true" /> Discrepancy
                  </span>
                ) : outcome?.isTie ? (
                  <span className="badge badge-gold">Exact Tie</span>
                ) : score ? (
                  <span className="badge badge-gold">
                    <CheckCircle2 size={12} aria-hidden="true" /> Scored
                  </span>
                ) : (
                  <span className="badge badge-dark">
                    <Clock size={12} aria-hidden="true" /> Playing
                  </span>
                )}
              </div>

              <div className="table-card-body">
                {table.teams.map((team) => {
                  const isWinner = outcome?.winningTeamIndices.includes(team.teamIndex);
                  return (
                    <div
                      key={team.teamIndex}
                      className={`team-box ${isWinner ? 'is-winner' : ''}`}
                    >
                      <div style={{ fontWeight: 700 }}>
                        {team.playerIds.map((id) => playerMap.get(id) ?? 'Player').join(' & ')}
                      </div>
                      <div className="mono-num" style={{ fontSize: '1.1rem' }}>
                        {score ? formatScore(score.scores[team.teamIndex]) : '—'}
                      </div>
                    </div>
                  );
                })}

                {score?.dispute && (
                  <div className="alert alert-error" style={{ padding: '0.6rem 0.75rem', fontSize: '0.84rem' }}>
                    <div>
                      <strong>{score.dispute.flaggedByName}:</strong> {score.dispute.note}
                    </div>
                  </div>
                )}

                <div className="row-between" style={{ marginTop: 'auto', paddingTop: '0.35rem' }}>
                  <span className="hint" style={{ fontSize: '0.78rem' }}>
                    {score
                      ? outcome?.isTie
                        ? 'Split Win (0 MOV) · Edit if tiebreaker played'
                        : `By ${score.submittedByName}${score.overriddenByHost ? ' (Host edited)' : ''} · +${formatScore(outcome?.marginOfVictory ?? 0)} MOV`
                      : 'Awaiting score submission'}
                  </span>

                  {!tvMode && (
                    <button
                      type="button"
                      className={`btn btn-sm ${score ? 'btn-secondary' : 'btn-primary'}`}
                      onClick={() => setEditingTable(table)}
                    >
                      <Edit3 size={14} aria-hidden="true" />
                      {score ? 'Edit Score' : 'Enter Score'}
                    </button>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </section>

      {/* Sitting Byes Strip */}
      {activeRound.sittingByePlayerIds.length > 0 && (
        <section className="card row-between">
          <div className="row-wrap">
            <span className="badge badge-muted">
              <Coffee size={14} aria-hidden="true" /> Sitting Byes (Round {activeRound.roundNumber})
            </span>
            <strong>
              {activeRound.sittingByePlayerIds
                .map((id) => playerMap.get(id) ?? 'Player')
                .join(', ')}
            </strong>
          </div>
          <span className="hint">Sitting out this round</span>
        </section>
      )}

      {/* Finalize Round Bar */}
      {!tvMode && (
        <section className="card-gold row-between">
          <div>
            <h2 style={{ fontSize: '1.15rem' }}>
              {allScored
                ? activeRound.tables.length === 1
                  ? 'Table 1 Scored!'
                  : `All ${activeRound.tables.length} Tables Scored!`
                : `Waiting on ${activeRound.tables.length - scoredCount} Table${activeRound.tables.length - scoredCount === 1 ? '' : 's'}`}
            </h2>
            <p className="hint" style={{ margin: '0.2rem 0 0' }}>
              Finalizing locks Round {activeRound.roundNumber} scores, reveals any Blind Playing
              Byes for this round, and updates the live leaderboard.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!allScored || finalizing}
            onClick={handleFinalize}
          >
            <Eye size={17} aria-hidden="true" />
            {finalizing
              ? 'Finalizing...'
              : activeRound.roundNumber >= tournament.totalRounds
                ? 'Finalize & Reveal Final Standings'
                : `Finalize Round ${activeRound.roundNumber} & Reveal Byes`}
          </button>
        </section>
      )}

      {/* Host Score Entry / Override Modal */}
      <ModalDialog
        open={Boolean(editingTable)}
        title={
          editingTable
            ? `Table ${editingTable.tableNumber} Score (Host ${
                tableScores[scoreKey(activeRound.roundNumber, editingTable.tableNumber)]
                  ? 'Override'
                  : 'Entry'
              })`
            : 'Table Score'
        }
        onClose={() => setEditingTable(null)}
      >
        {editingTable && (
          <ScoreEntryForm
            table={editingTable}
            players={players}
            initialScore={
              tableScores[scoreKey(activeRound.roundNumber, editingTable.tableNumber)] ?? null
            }
            submitLabel="Save Host Score"
            onCancel={() => setEditingTable(null)}
            onSubmit={async (scores) => {
              await onHostSaveScore(
                activeRound.roundNumber,
                editingTable.tableNumber,
                scores,
              );
              setEditingTable(null);
            }}
          />
        )}
      </ModalDialog>

      {/* Host Reconnect / Release Seat Helper Modal */}
      <ModalDialog
        open={showReconnectModal}
        title="Help a Player Reconnect"
        onClose={() => setShowReconnectModal(false)}
      >
        <div className="stack">
          <p style={{ margin: 0 }}>
            Players who refresh or unlock their phone reconnect automatically. If someone switched
            to a different phone or cleared browser data, release their seat below and have them
            re-enter code <strong>{tournament.code}</strong> with their exact name.
          </p>
          <div className="stack" style={{ gap: '0.5rem' }}>
            {players.map((p) => (
              <div className="player-chip" key={p.id}>
                <div>
                  <div style={{ fontWeight: 700 }}>{p.name}</div>
                  <div className="hint" style={{ fontSize: '0.76rem' }}>
                    {p.authUid ? 'Linked to phone' : 'Open seat (ready to claim or guest)'}
                  </div>
                </div>
                {p.authUid && p.authUid !== hostUid && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => onReleaseSeat(p.id)}
                  >
                    <Unlock size={14} aria-hidden="true" /> Release Seat
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </ModalDialog>
    </div>
  );
}
