import { Fragment, useId, useState } from 'react';
import { ChevronDown, ChevronUp, EyeOff, Trophy } from 'lucide-react';
import { formatScore, formatWins } from '../engine/scoring';
import type { Player, PlayerRoundBreakdown, PlayerStanding } from '../types/tournament';

interface StandingsTableProps {
  standings: PlayerStanding[];
  players: Player[];
  currentPlayerId?: string | null;
  caption?: string;
  defaultExpandAll?: boolean;
}

export function StandingsTable({
  standings,
  players,
  currentPlayerId,
  caption = 'Tournament Standings',
  defaultExpandAll = false,
}: StandingsTableProps) {
  const captionId = useId();
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() =>
    defaultExpandAll ? new Set(standings.map((s) => s.playerId)) : new Set(),
  );

  const playerNameById = new Map(players.map((p) => [p.id, p.name]));

  const toggleExpand = (playerId: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(playerId)) next.delete(playerId);
      else next.add(playerId);
      return next;
    });
  };

  const renderStatusBadge = (b: PlayerRoundBreakdown) => {
    if (b.isSittingBye) {
      return <span className="badge badge-muted">Sitting Bye</span>;
    }
    if (b.isPlayingBye) {
      const label =
        b.status === 'playing_bye_win'
          ? 'Playing Bye (Won — Not Scored)'
          : b.status === 'playing_bye_tie'
            ? 'Playing Bye (Tie — Not Scored)'
            : 'Playing Bye (Loss — Not Scored)';
      return (
        <span className="badge badge-crimson">
          <EyeOff size={12} aria-hidden="true" /> {label}
        </span>
      );
    }
    if (b.status === 'win') {
      return <span className="badge badge-felt">WIN (+{formatScore(b.marginAwarded)} MOV)</span>;
    }
    if (b.status === 'tie') {
      return <span className="badge badge-gold">SPLIT WIN (+0 MOV)</span>;
    }
    return <span className="badge badge-muted">LOSS (+0 MOV)</span>;
  };

  return (
    <div className="stack">
      <div className="row-between">
        <p className="hint" style={{ margin: 0 }}>
          Ranked by <strong>Wins</strong> across scored rounds, then <strong>Total Margin of Victory</strong> in wins (Playing Byes &amp; losses excluded).
        </p>
        {standings.some((s) => s.roundBreakdowns.length > 0) && (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              if (expandedIds.size === standings.length) {
                setExpandedIds(new Set());
              } else {
                setExpandedIds(new Set(standings.map((s) => s.playerId)));
              }
            }}
          >
            {expandedIds.size === standings.length ? 'Collapse Breakdowns' : 'Expand All Rounds'}
          </button>
        )}
      </div>

      <div
        tabIndex={0}
        role="region"
        aria-labelledby={captionId}
        className="table-wrapper"
      >
        <table className="standings-table">
          <caption id={captionId}>{caption}</caption>
          <thead>
            <tr>
              <th scope="col">Rank</th>
              <th scope="col">Player</th>
              <th scope="col">Wins</th>
              <th scope="col">Total MOV</th>
              <th scope="col">Scored</th>
              <th scope="col">Rounds</th>
            </tr>
          </thead>
          <tbody>
            {standings.map((row) => {
              const isMe = row.playerId === currentPlayerId;
              const isExpanded = expandedIds.has(row.playerId);
              return (
                <Fragment key={row.playerId}>
                  <tr className={`standing-row ${isMe ? 'is-me' : ''}`}>
                    <td className="mono-num">
                      {row.rank === 1 && row.scoredGames > 0 ? (
                        <span className="badge badge-gold">
                          <Trophy size={13} aria-hidden="true" />
                          {row.isTiedRank ? `T-${row.rank}` : `#${row.rank}`}
                        </span>
                      ) : (
                        <span>{row.isTiedRank ? `T-${row.rank}` : `#${row.rank}`}</span>
                      )}
                    </td>
                    <th scope="row">
                      <span>{row.playerName}</span>
                      {isMe && (
                        <span className="badge badge-gold" style={{ marginInlineStart: '0.5rem' }}>
                          You
                        </span>
                      )}
                      {row.playingByesCount > 0 && (
                        <span
                          className="badge badge-crimson"
                          style={{ marginInlineStart: '0.45rem' }}
                          title="Had a revealed Blind Playing Bye"
                        >
                          {row.playingByesCount} Playing Bye{row.playingByesCount > 1 ? 's' : ''}
                        </span>
                      )}
                    </th>
                    <td className="mono-num" style={{ fontSize: '1.05rem' }}>
                      {formatWins(row.wins)}
                    </td>
                    <td className="mono-num">
                      {row.marginOfVictory > 0 ? `+${formatScore(row.marginOfVictory)}` : '0'}
                    </td>
                    <td className="mono-num">{row.scoredGames}</td>
                    <td>
                      {row.roundBreakdowns.length > 0 ? (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          aria-expanded={isExpanded}
                          onClick={() => toggleExpand(row.playerId)}
                        >
                          {isExpanded ? (
                            <>
                              Hide <ChevronUp size={15} aria-hidden="true" />
                            </>
                          ) : (
                            <>
                              Details <ChevronDown size={15} aria-hidden="true" />
                            </>
                          )}
                        </button>
                      ) : (
                        <span className="hint">—</span>
                      )}
                    </td>
                  </tr>
                  {isExpanded && row.roundBreakdowns.length > 0 && (
                    <tr className="breakdown-row">
                      <td colSpan={6}>
                        <div className="breakdown-list">
                          {row.roundBreakdowns.map((b) => (
                            <div
                              key={b.roundNumber}
                              className={`breakdown-pill ${b.isPlayingBye ? 'is-playing-bye' : ''}`}
                            >
                              <div className="row-between">
                                <strong>
                                  Round {b.roundNumber}
                                  {b.tableNumber ? ` · Table ${b.tableNumber}` : ''}
                                </strong>
                                {renderStatusBadge(b)}
                              </div>
                              {!b.isSittingBye && (
                                <>
                                  <div className="hint">
                                    Partner:{' '}
                                    <strong>
                                      {b.partnerId ? playerNameById.get(b.partnerId) ?? 'Unknown' : '—'}
                                    </strong>
                                  </div>
                                  <div className="hint">
                                    vs{' '}
                                    {b.opponentIds
                                      .map((id) => playerNameById.get(id) ?? 'Unknown')
                                      .join(', ')}
                                  </div>
                                  <div className={`mono-num ${b.isPlayingBye ? 'strikethrough' : ''}`}>
                                    Score: {b.teamScore !== null ? formatScore(b.teamScore) : '—'} vs{' '}
                                    {b.opponentScores.map((s) => formatScore(s)).join(' / ')}
                                  </div>
                                </>
                              )}
                            </div>
                          ))}
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
