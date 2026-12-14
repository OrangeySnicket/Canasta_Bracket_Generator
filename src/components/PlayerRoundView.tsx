import { useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Coffee,
  Flag,
  HeartHandshake,
  Swords,
  Trophy,
} from 'lucide-react';
import { evaluateTableOutcome, formatScore, scoreKey } from '../engine/scoring';
import { ModalDialog } from './ModalDialog';
import { ScoreEntryForm } from './ScoreEntryForm';
import { StandingsTable } from './StandingsTable';
import type { SubmitScoreResult } from '../services/tournamentRepository';
import type {
  Player,
  PlayerStanding,
  PublicRound,
  TableScore,
  Tournament,
} from '../types/tournament';

interface PlayerRoundViewProps {
  tournament: Tournament;
  players: Player[];
  currentPlayer: Player;
  activeRound: PublicRound;
  tableScores: Record<string, TableScore>;
  standings: PlayerStanding[];
  onSubmitTableScore: (
    roundNumber: number,
    tableNumber: number,
    scores: number[],
  ) => Promise<SubmitScoreResult>;
  onFlagDispute: (
    roundNumber: number,
    tableNumber: number,
    note: string,
  ) => Promise<void>;
}

export function PlayerRoundView({
  tournament,
  players,
  currentPlayer,
  activeRound,
  tableScores,
  standings,
  onSubmitTableScore,
  onFlagDispute,
}: PlayerRoundViewProps) {
  const [activeTab, setActiveTab] = useState<'table' | 'standings'>('table');
  const [conflictScore, setConflictScore] = useState<TableScore | null>(null);
  const [disputeOpen, setDisputeOpen] = useState(false);
  const [disputeNote, setDisputeNote] = useState('');
  const [disputeSaving, setDisputeSaving] = useState(false);
  const [disputeError, setDisputeError] = useState<string | null>(null);

  const playerMap = new Map(players.map((p) => [p.id, p.name]));

  const isSittingBye = activeRound.sittingByePlayerIds.includes(currentPlayer.id);
  const myTable = activeRound.tables.find((t) =>
    t.teams.some((team) => team.playerIds.includes(currentPlayer.id)),
  );
  const myTeam = myTable?.teams.find((team) =>
    team.playerIds.includes(currentPlayer.id),
  );
  const partnerId = myTeam?.playerIds.find((id) => id !== currentPlayer.id) ?? null;
  const opponentTeams = myTable
    ? myTable.teams.filter((team) => team.teamIndex !== myTeam?.teamIndex)
    : [];

  const myTableScore = myTable
    ? tableScores[scoreKey(activeRound.roundNumber, myTable.tableNumber)] ?? null
    : null;

  const submittedCount = activeRound.tables.filter(
    (t) => Boolean(tableScores[scoreKey(activeRound.roundNumber, t.tableNumber)]),
  ).length;

  const handleScoreSubmit = async (scores: number[]) => {
    if (!myTable) return;
    const result = await onSubmitTableScore(
      activeRound.roundNumber,
      myTable.tableNumber,
      scores,
    );
    if (!result.saved && result.alreadySubmitted) {
      setConflictScore(result.alreadySubmitted);
    }
  };

  const handleDisputeSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!myTable) return;
    setDisputeError(null);
    setDisputeSaving(true);
    try {
      await onFlagDispute(
        activeRound.roundNumber,
        myTable.tableNumber,
        disputeNote.trim() || 'Score discrepancy — please verify with table.',
      );
      setDisputeOpen(false);
      setDisputeNote('');
    } catch (err) {
      setDisputeError(err instanceof Error ? err.message : 'Could not flag discrepancy.');
    } finally {
      setDisputeSaving(false);
    }
  };

  const outcome =
    myTable && myTableScore ? evaluateTableOutcome(myTable, myTableScore) : null;

  return (
    <div className="stack-lg">
      {/* Round Header + Tab Switcher */}
      <div className="row-between">
        <div>
          <span className="badge badge-felt">
            Round {activeRound.roundNumber} of {tournament.totalRounds}
          </span>
          <h1 style={{ fontSize: '1.45rem', marginTop: '0.35rem' }}>
            {currentPlayer.name}&apos;s Round {activeRound.roundNumber}
          </h1>
        </div>

        <div className="tab-bar" role="tablist" aria-label="Player round views">
          <button
            type="button"
            role="tab"
            className="tab-btn"
            aria-selected={activeTab === 'table'}
            onClick={() => setActiveTab('table')}
          >
            My Table
          </button>
          <button
            type="button"
            role="tab"
            className="tab-btn"
            aria-selected={activeTab === 'standings'}
            onClick={() => setActiveTab('standings')}
          >
            <Trophy size={14} aria-hidden="true" style={{ verticalAlign: '-2px', marginRight: 4 }} />
            Standings
          </button>
        </div>
      </div>

      {activeTab === 'standings' ? (
        <section className="card stack">
          <p className="hint" style={{ margin: 0 }}>
            Showing official standings through finalized rounds only. Round{' '}
            {activeRound.roundNumber} results and any Blind Playing Byes are revealed once the
            round concludes.
          </p>
          <StandingsTable
            standings={standings}
            players={players}
            currentPlayerId={currentPlayer.id}
            caption={`Standings Through Round ${Math.max(0, activeRound.roundNumber - 1)}`}
          />
        </section>
      ) : isSittingBye ? (
        /* Sitting Bye Card */
        <section className="card-felt stack" style={{ textAlign: 'center', alignItems: 'center' }}>
          <span className="badge badge-gold">
            <Coffee size={15} aria-hidden="true" /> Sitting Bye
          </span>
          <h2 style={{ fontSize: '1.8rem' }}>Take a Breather This Round!</h2>
          <p style={{ margin: 0, maxWidth: '48ch', color: 'rgba(252,250,245,0.88)' }}>
            You have a Sitting Bye for Round {activeRound.roundNumber}. Sitting byes are
            balanced evenly across all players, and everyone finishes with{' '}
            <strong>{tournament.scoredRoundsPerPlayer} equal scored rounds</strong>.
          </p>
          <span className="badge badge-dark">
            {submittedCount} of {activeRound.tables.length} tables finished
          </span>
        </section>
      ) : myTable && myTeam ? (
        /* Seated Player Assignment + Score Entry */
        <div className="stack-lg">
          <section className="card-felt stack">
            <div className="row-between">
              <span className="badge badge-gold">
                {tournament.format}-Player · {tournament.format === 4 ? '2v2' : '2v2v2'}
              </span>
              <span className="badge badge-dark">
                {submittedCount}/{activeRound.tables.length} Tables Scored
              </span>
            </div>

            <div style={{ textAlign: 'center', paddingBlock: '0.35rem' }}>
              <div
                style={{
                  fontSize: '0.82rem',
                  textTransform: 'uppercase',
                  letterSpacing: '0.12em',
                  color: 'rgba(252,250,245,0.75)',
                }}
              >
                Your Assignment
              </div>
              <div className="room-code-display" style={{ letterSpacing: '0.06em' }}>
                TABLE {myTable.tableNumber}
              </div>
            </div>

            <div className="grid-2" style={{ gap: '0.75rem' }}>
              <div
                style={{
                  background: 'rgba(226,180,79,0.18)',
                  border: '1.5px solid var(--gold-400)',
                  borderRadius: '14px',
                  padding: '0.9rem 1rem',
                }}
              >
                <div
                  style={{
                    fontSize: '0.78rem',
                    textTransform: 'uppercase',
                    letterSpacing: '0.08em',
                    color: 'var(--gold-400)',
                    fontWeight: 700,
                  }}
                >
                  <HeartHandshake
                    size={14}
                    aria-hidden="true"
                    style={{ verticalAlign: '-2px', marginRight: 5 }}
                  />
                  Your Partner
                </div>
                <div style={{ fontSize: '1.35rem', fontWeight: 800, marginTop: '0.2rem' }}>
                  {partnerId ? playerMap.get(partnerId) ?? 'Partner' : '—'}
                </div>
              </div>

              <div
                style={{
                  background: 'rgba(255,255,255,0.09)',
                  border: '1px solid rgba(255,255,255,0.2)',
                  borderRadius: '14px',
                  padding: '0.9rem 1rem',
                }}
              >
                <div
                  style={{
                    fontSize: '0.78rem',
                    textTransform: 'uppercase',
                    letterSpacing: '0.08em',
                    color: 'rgba(252,250,245,0.78)',
                    fontWeight: 700,
                  }}
                >
                  <Swords
                    size={14}
                    aria-hidden="true"
                    style={{ verticalAlign: '-2px', marginRight: 5 }}
                  />
                  Opponents
                </div>
                <div className="stack" style={{ gap: '0.3rem', marginTop: '0.25rem' }}>
                  {opponentTeams.map((ot, idx) => (
                    <div key={ot.teamIndex} style={{ fontWeight: 700, fontSize: '1.05rem' }}>
                      {opponentTeams.length > 1 ? `Team ${idx + 1}: ` : ''}
                      {ot.playerIds.map((id) => playerMap.get(id) ?? 'Player').join(' & ')}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>

          {/* Table Score Entry / Submitted Confirmation */}
          <section className="card stack" aria-labelledby="score-entry-heading">
            <h2 id="score-entry-heading" style={{ fontSize: '1.3rem' }}>
              Table {myTable.tableNumber} Final Scores
            </h2>

            {conflictScore && (
              <div className="alert alert-warn" role="alert">
                <AlertTriangle size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
                <span>
                  <strong>{conflictScore.submittedByName}</strong> already submitted Table{' '}
                  {myTable.tableNumber}&apos;s score just ahead of you. Review the recorded score
                  below and flag a discrepancy if it looks wrong.
                </span>
              </div>
            )}

            {myTableScore ? (
              <div className="stack">
                <div className="alert alert-info">
                  <CheckCircle2 size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
                  <div>
                    <strong>Score Recorded</strong> by {myTableScore.submittedByName}
                    {myTableScore.overriddenByHost ? ' (verified by Host)' : ''}. Waiting for the
                    remaining tables and host finalization.
                  </div>
                </div>

                {myTable.teams.map((team) => {
                  const isMine = team.teamIndex === myTeam.teamIndex;
                  const isWinner = outcome?.winningTeamIndices.includes(team.teamIndex);
                  return (
                    <div
                      key={team.teamIndex}
                      className={`team-box ${isWinner ? 'is-winner' : ''} ${isMine ? 'is-mine' : ''}`}
                    >
                      <div>
                        <div style={{ fontWeight: 700 }}>
                          {team.playerIds.map((id) => playerMap.get(id) ?? 'Player').join(' & ')}
                        </div>
                        {isMine && <span className="hint">Your Team</span>}
                      </div>
                      <div className="mono-num" style={{ fontSize: '1.2rem' }}>
                        {formatScore(myTableScore.scores[team.teamIndex])}
                      </div>
                    </div>
                  );
                })}

                {outcome && (
                  <div className="row-between">
                    <span className="hint">
                      {outcome.isTie
                        ? 'Exact tie — Split Win (0 MOV)'
                        : `Winning Margin: +${formatScore(outcome.marginOfVictory)}`}
                    </span>

                    {myTableScore.dispute ? (
                      <span className="badge badge-crimson">
                        <Flag size={13} aria-hidden="true" /> Discrepancy Flagged for Host
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => setDisputeOpen(true)}
                      >
                        <Flag size={14} aria-hidden="true" /> Flag Score Discrepancy
                      </button>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <ScoreEntryForm
                table={myTable}
                players={players}
                submitLabel={`Submit Table ${myTable.tableNumber} Score`}
                onSubmit={handleScoreSubmit}
              />
            )}
          </section>
        </div>
      ) : (
        <div className="alert alert-warn">
          Your player assignment for Round {activeRound.roundNumber} was not found.
        </div>
      )}

      {/* Flag Discrepancy Modal */}
      <ModalDialog
        open={disputeOpen}
        title="Flag Score Discrepancy"
        onClose={() => setDisputeOpen(false)}
      >
        <form className="stack" onSubmit={handleDisputeSubmit}>
          <p style={{ margin: 0 }}>
            Let the host know what looks off about Table {myTable?.tableNumber}&apos;s submitted
            score so they can verify and edit it.
          </p>
          <div className="field">
            <label htmlFor="dispute-note">Note for Host (optional)</label>
            <textarea
              id="dispute-note"
              rows={3}
              maxLength={200}
              className="input"
              placeholder="e.g. Our team had 5,450 instead of 5,250"
              value={disputeNote}
              onChange={(e) => setDisputeNote(e.target.value)}
            />
          </div>
          {disputeError && (
            <div className="alert alert-error" role="alert">
              {disputeError}
            </div>
          )}
          <div className="row-wrap" style={{ justifyContent: 'flex-end' }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setDisputeOpen(false)}
            >
              Cancel
            </button>
            <button type="submit" className="btn btn-crimson" disabled={disputeSaving}>
              {disputeSaving ? 'Sending...' : 'Notify Host'}
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
