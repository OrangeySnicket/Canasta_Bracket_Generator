import { useId, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  CalendarDays,
  CheckCircle2,
  Clock,
  Coffee,
  EyeOff,
  Play,
  RefreshCw,
} from 'lucide-react';
import { computeSchedulePreviewStats } from '../engine/scheduleStats';
import type { Player, SecretSchedule, Tournament } from '../types/tournament';

interface SchedulePreviewPanelProps {
  tournament: Tournament;
  players: Player[];
  schedule: SecretSchedule;
  requiredRound1ByeIds: ReadonlySet<string>;
  regenerating: boolean;
  starting: boolean;
  onBackToLobby: () => void;
  onRegenerate: () => Promise<void>;
  onLaunchTournament: () => Promise<void>;
}

/**
 * Host pre-launch schedule preview & interaction diagnostics.
 * PRIVACY GUARANTEE: Never renders or hints at where Blind Playing Byes occur.
 */
export function SchedulePreviewPanel({
  tournament,
  players,
  schedule,
  requiredRound1ByeIds,
  regenerating,
  starting,
  onBackToLobby,
  onRegenerate,
  onLaunchTournament,
}: SchedulePreviewPanelProps) {
  const [activeTab, setActiveTab] = useState<'rounds' | 'stats'>('rounds');
  const statsTableCaptionId = useId();

  const playerMap = useMemo(
    () => new Map(players.map((p) => [p.id, p.name])),
    [players],
  );

  const stats = useMemo(
    () => computeSchedulePreviewStats(schedule, players),
    [schedule, players],
  );

  const maxHistPairs = Math.max(
    1,
    ...stats.meetingHistogram.map((h) => h.pairCount),
  );

  return (
    <div className="stack-lg">
      {/* Preview Header & Actions */}
      <section className="card-felt stack">
        <div className="row-between">
          <div className="stack" style={{ gap: '0.35rem' }}>
            <div className="row-wrap">
              <span className="badge badge-gold">Schedule Preview</span>
              <span className="badge badge-dark">
                Room <span className="mono-num">{tournament.code}</span>
              </span>
              <span className="badge badge-dark">
                <EyeOff size={13} aria-hidden="true" /> Blind Playing Byes Hidden
              </span>
            </div>
            <h1 style={{ fontSize: 'clamp(1.4rem, 4vw, 2rem)' }}>
              Review Bracket Before Launching
            </h1>
            <p style={{ margin: 0, color: 'rgba(252,250,245,0.84)', fontSize: '0.92rem' }}>
              Inspect round assignments and pairwise interaction fairness. Playing Bye assignments
              stay strictly hidden so nobody—including a playing host—is spoiled.
            </p>
          </div>

          <div className="row-wrap">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={regenerating || starting}
              onClick={onBackToLobby}
            >
              <ArrowLeft size={15} aria-hidden="true" /> Back to Lobby
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={regenerating || starting}
              onClick={onRegenerate}
            >
              <RefreshCw size={16} aria-hidden="true" />
              {regenerating ? 'Regenerating...' : 'Regenerate Bracket'}
            </button>
            <button
              type="button"
              className="btn btn-gold"
              disabled={regenerating || starting}
              onClick={onLaunchTournament}
            >
              <Play size={16} aria-hidden="true" />
              {starting ? 'Launching...' : 'Launch Tournament (Start Round 1)'}
            </button>
          </div>
        </div>
      </section>

      {/* Summary KPIs */}
      <section className="kpi-grid" aria-label="Schedule summary metrics">
        <div className="kpi-card">
          <span className="hint">Total Rounds</span>
          <strong className="mono-num" style={{ fontSize: '1.45rem' }}>
            {schedule.summary.totalRounds}
          </strong>
        </div>
        <div className="kpi-card">
          <span className="hint">Scored Rounds / Player</span>
          <strong className="mono-num" style={{ fontSize: '1.45rem' }}>
            {schedule.summary.scoredRoundsPerPlayer}
          </strong>
        </div>
        <div className="kpi-card">
          <span className="hint">Pairwise Coverage</span>
          <strong className="mono-num" style={{ fontSize: '1.45rem' }}>
            {schedule.summary.interactionCoveragePct}%
          </strong>
        </div>
        <div className="kpi-card">
          <span className="hint">Repeated Teammates</span>
          <strong
            className="mono-num"
            style={{
              fontSize: '1.45rem',
              color:
                schedule.summary.repeatedPartnerCount > 0
                  ? 'var(--crimson-600)'
                  : 'var(--felt-800)',
            }}
          >
            {schedule.summary.repeatedPartnerCount}
          </strong>
        </div>
        <div className="kpi-card">
          <span className="hint">Pair Meetings (Min–Max)</span>
          <strong className="mono-num" style={{ fontSize: '1.45rem' }}>
            {stats.minPairMeetings}–{stats.maxPairMeetings}×
          </strong>
          <span className="hint" style={{ fontSize: '0.75rem' }}>
            avg {stats.avgPairMeetings}×
          </span>
        </div>
        <div className="kpi-card">
          <span className="hint">Hidden Playing Byes</span>
          <strong className="mono-num" style={{ fontSize: '1.45rem' }}>
            {schedule.summary.playingByesTotal}
          </strong>
          <span className="hint" style={{ fontSize: '0.75rem' }}>
            revealed after rounds
          </span>
        </div>
      </section>

      {/* Fairness & Discrepancy Flags */}
      {stats.flags.length === 0 ? (
        <div className="alert alert-info" role="status">
          <CheckCircle2 size={19} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <strong>Schedule Looks Great!</strong> Zero repeated partnerships, 100% pairwise
            interaction, balanced sitting byes, and smooth opponent distribution (solved in{' '}
            {schedule.summary.solveTimeMs}ms).
          </div>
        </div>
      ) : (
        <div className="stack" aria-label="Schedule discrepancy flags">
          {stats.flags.map((flag, idx) => (
            <div
              key={idx}
              className={`alert ${flag.severity === 'error' ? 'alert-error' : 'alert-warn'}`}
              role="status"
            >
              <AlertTriangle size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
              <div>
                <strong>{flag.title}:</strong> {flag.detail}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Preview Tabs */}
      <div className="row-between">
        <div className="tab-bar" role="tablist" aria-label="Schedule preview tabs">
          <button
            type="button"
            role="tab"
            className="tab-btn"
            aria-selected={activeTab === 'rounds'}
            onClick={() => setActiveTab('rounds')}
          >
            <CalendarDays size={15} aria-hidden="true" style={{ verticalAlign: '-2px', marginRight: 5 }} />
            Round-by-Round Schedule ({schedule.rounds.length})
          </button>
          <button
            type="button"
            role="tab"
            className="tab-btn"
            aria-selected={activeTab === 'stats'}
            onClick={() => setActiveTab('stats')}
          >
            <BarChart3 size={15} aria-hidden="true" style={{ verticalAlign: '-2px', marginRight: 5 }} />
            Interaction Stats ({stats.totalPairs} Pairs)
          </button>
        </div>

        <span className="hint">
          Solved in {schedule.summary.solveTimeMs}ms · Max opponent repeats: {stats.maxOpponentRepeats}×
        </span>
      </div>

      {activeTab === 'rounds' ? (
        <div className="stack">
          {schedule.rounds.map((round) => (
            <section className="card stack" key={round.roundNumber}>
              <div className="row-between">
                <h2 style={{ fontSize: '1.25rem' }}>Round {round.roundNumber}</h2>
                {round.sittingByePlayerIds.length > 0 ? (
                  <div className="row-wrap">
                    <span className="badge badge-muted">
                      <Coffee size={13} aria-hidden="true" /> Sitting Byes:
                    </span>
                    {round.sittingByePlayerIds.map((pid) => {
                      const wasRequested =
                        round.roundNumber === 1 && requiredRound1ByeIds.has(pid);
                      return (
                        <span
                          key={pid}
                          className={`badge ${wasRequested ? 'badge-gold' : 'badge-muted'}`}
                        >
                          {playerMap.get(pid) ?? 'Player'}
                          {wasRequested && (
                            <>
                              {' '}
                              <Clock size={11} aria-hidden="true" /> (Late R1)
                            </>
                          )}
                        </span>
                      );
                    })}
                  </div>
                ) : (
                  <span className="badge badge-felt">All Players Seated</span>
                )}
              </div>

              <div className="tables-grid">
                {round.tables.map((table) => (
                  <div className="table-card" key={table.tableNumber}>
                    <div className="table-card-header">
                      <strong>Table {table.tableNumber}</strong>
                      <span className="badge badge-dark">
                        {tournament.format === 4 ? '2v2' : '2v2v2'}
                      </span>
                    </div>
                    <div className="table-card-body">
                      {table.teams.map((team) => (
                        <div className="team-box" key={team.teamIndex}>
                          <span style={{ fontWeight: 700 }}>
                            {team.playerIds
                              .map((pid) => playerMap.get(pid) ?? 'Player')
                              .join(' & ')}
                          </span>
                          <span className="hint">Team {team.teamIndex + 1}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <div className="stack-lg">
          {/* Pairwise Interaction Histogram */}
          <section className="card stack">
            <h2 style={{ fontSize: '1.25rem' }}>
              Pairwise Shared-Table Distribution ({stats.totalPairs} Player Pairs)
            </h2>
            <p className="hint" style={{ margin: 0 }}>
              Shows how many times each unique pair of players shares a table (as either teammates
              or opponents) across all {schedule.rounds.length} rounds.
            </p>

            <div className="stack" style={{ gap: '0.55rem' }}>
              {stats.meetingHistogram.map((bucket) => {
                const pct = Math.round((bucket.pairCount / stats.totalPairs) * 100);
                const widthPct = Math.max(4, Math.round((bucket.pairCount / maxHistPairs) * 100));
                const isZero = bucket.count === 0;
                const isHigh = bucket.count >= Math.max(3, Math.ceil(stats.avgPairMeetings) + 1);
                return (
                  <div className="hist-row" key={bucket.count}>
                    <div className="mono-num" style={{ minWidth: '5.5rem', fontSize: '0.88rem' }}>
                      {bucket.count === 0
                        ? '0× (Never)'
                        : `${bucket.count}× ${bucket.count === 1 ? 'time' : 'times'}`}
                    </div>
                    <div className="hist-track" aria-hidden="true">
                      <div
                        className={`hist-fill ${isZero ? 'is-zero' : isHigh ? 'is-high' : ''}`}
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                    <div className="mono-num" style={{ minWidth: '6.5rem', textAlign: 'right', fontSize: '0.86rem' }}>
                      {bucket.pairCount} pair{bucket.pairCount === 1 ? '' : 's'} ({pct}%)
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Highlighted Notable Pairs (High Repeat / Unmet / Repeated Partners) */}
          {(stats.highRepeatPairs.length > 0 ||
            stats.unmetPairsSample.length > 0 ||
            stats.repeatedPartners.length > 0) && (
            <section className="card stack">
              <h2 style={{ fontSize: '1.2rem' }}>Notable Pairings to Inspect</h2>

              {stats.repeatedPartners.length > 0 && (
                <div className="stack" style={{ gap: '0.35rem' }}>
                  <strong>Repeated Teammates</strong>
                  <div className="row-wrap">
                    {stats.repeatedPartners.map((p) => (
                      <span
                        key={`${p.playerAId}-${p.playerBId}`}
                        className="badge badge-crimson"
                      >
                        {p.playerAName} &amp; {p.playerBName}: partners {p.timesAsPartners}×
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {stats.highRepeatPairs.length > 0 && (
                <div className="stack" style={{ gap: '0.35rem' }}>
                  <strong>Most Frequent Table Pairings</strong>
                  <div className="row-wrap">
                    {stats.highRepeatPairs.slice(0, 10).map((p) => (
                      <span
                        key={`${p.playerAId}-${p.playerBId}`}
                        className="badge badge-gold"
                      >
                        {p.playerAName} &amp; {p.playerBName}: {p.sharedTables}× ({p.timesAsPartners}p / {p.timesAsOpponents}o)
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {stats.unmetPairsSample.length > 0 && (
                <div className="stack" style={{ gap: '0.35rem' }}>
                  <strong>Pairs Who Never Share a Table ({stats.unmetPairsCount})</strong>
                  <div className="row-wrap">
                    {stats.unmetPairsSample.map((p) => (
                      <span
                        key={`${p.playerAId}-${p.playerBId}`}
                        className="badge badge-muted"
                      >
                        {p.playerAName} &amp; {p.playerBName}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}

          {/* Per-Player Fairness Table */}
          <section className="card stack">
            <div
              tabIndex={0}
              role="region"
              aria-labelledby={statsTableCaptionId}
              className="table-wrapper"
            >
              <table className="standings-table preview-stats-table">
                <caption id={statsTableCaptionId}>Per-Player Interaction Summary</caption>
                <thead>
                  <tr>
                    <th scope="col">Player</th>
                    <th scope="col">Unique Players Met</th>
                    <th scope="col">Sitting Byes</th>
                    <th scope="col">Most Frequent Tablemate</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.playerSummaries.map((ps) => {
                    const missingAny = ps.uniquePeersMet < ps.totalPossiblePeers;
                    return (
                      <tr className="standing-row" key={ps.playerId}>
                        <th scope="row">
                          {ps.playerName}
                          {ps.round1SittingBye && (
                            <span
                              className="badge badge-gold"
                              style={{ marginInlineStart: '0.45rem' }}
                            >
                              R1 Sitting Bye
                            </span>
                          )}
                        </th>
                        <td className="mono-num">
                          <span className={`badge ${missingAny ? 'badge-warn-pill' : 'badge-felt'}`}>
                            {ps.uniquePeersMet} / {ps.totalPossiblePeers}
                          </span>
                        </td>
                        <td className="mono-num">{ps.sittingByes}</td>
                        <td>
                          {ps.topPeerName
                            ? `${ps.topPeerName} (${ps.maxMeetingsWithOnePeer}×)`
                            : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
