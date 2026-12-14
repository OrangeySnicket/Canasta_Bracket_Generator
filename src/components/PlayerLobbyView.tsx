import { Clock, LogOut, Users } from 'lucide-react';
import type { Player, Tournament } from '../types/tournament';

interface PlayerLobbyViewProps {
  tournament: Tournament;
  players: Player[];
  currentPlayer: Player;
  onLeaveLobby: () => Promise<void>;
}

export function PlayerLobbyView({
  tournament,
  players,
  currentPlayer,
  onLeaveLobby,
}: PlayerLobbyViewProps) {
  return (
    <div className="stack-lg">
      <section className="card-felt stack" style={{ textAlign: 'center', alignItems: 'center' }}>
        <span className="badge badge-gold">
          <Clock size={14} aria-hidden="true" /> Waiting for Host to Deal Round 1
        </span>
        <h1 style={{ fontSize: 'clamp(1.6rem, 5vw, 2.2rem)' }}>
          You&apos;re in, {currentPlayer.name}!
        </h1>
        <p style={{ margin: 0, color: 'rgba(252,250,245,0.86)' }}>
          {tournament.name} · Room <strong className="mono-num">{tournament.code}</strong> ·{' '}
          {tournament.format}-Player ({tournament.format === 4 ? '2v2' : '2v2v2'})
        </p>
        <p className="hint" style={{ margin: 0, color: 'rgba(252,250,245,0.72)' }}>
          Keep this tab handy — your table and partner assignment will appear here automatically.
        </p>
      </section>

      <section className="card stack">
        <div className="row-between">
          <h2 style={{ fontSize: '1.2rem' }}>
            <Users size={18} aria-hidden="true" style={{ verticalAlign: '-3px', marginRight: 6 }} />
            Players in Lobby ({players.length})
          </h2>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onLeaveLobby}
          >
            <LogOut size={15} aria-hidden="true" /> Leave Lobby
          </button>
        </div>

        <div className="roster-grid">
          {players.map((p) => (
            <div
              className="player-chip"
              key={p.id}
              style={
                p.id === currentPlayer.id
                  ? { borderColor: 'var(--gold-500)', background: 'var(--gold-100)' }
                  : undefined
              }
            >
              <div className="row-wrap">
                <span className="player-avatar" aria-hidden="true">
                  {p.name.slice(0, 2).toUpperCase()}
                </span>
                <span style={{ fontWeight: 700 }}>
                  {p.name}
                  {p.id === currentPlayer.id && (
                    <span className="badge badge-gold" style={{ marginInlineStart: '0.45rem' }}>
                      You
                    </span>
                  )}
                </span>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
