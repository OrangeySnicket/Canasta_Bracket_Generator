import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, LogOut, Spade, Trash2 } from 'lucide-react';
import { HomeView } from './components/HomeView';
import { HostLobbyView } from './components/HostLobbyView';
import { HostRoundView } from './components/HostRoundView';
import { ModalDialog } from './components/ModalDialog';
import { PlayerLobbyView } from './components/PlayerLobbyView';
import { PlayerRoundView } from './components/PlayerRoundView';
import { RoundReviewAndFinishedView } from './components/RoundReviewAndFinishedView';
import { computeStandings } from './engine/scoring';
import { getDefaultBackendMode, getRepository } from './services';
import {
  clearSavedSession,
  loadSavedSession,
  saveSession,
  type BackendMode,
  type SavedSession,
} from './services/sessionStorage';
import {
  normalizeRoomCode,
  type JoinTournamentResult,
} from './services/tournamentRepository';
import type {
  GameFormat,
  Player,
  SecretSchedule,
  TournamentSnapshot,
} from './types/tournament';

interface ActiveRoomState {
  code: string;
  role: 'host' | 'player';
  playerId?: string;
  mode: BackendMode;
}

export function App() {
  const [mode, setMode] = useState<BackendMode>(() => getDefaultBackendMode());
  const [savedSession, setSavedSession] = useState<SavedSession | null>(() =>
    loadSavedSession(),
  );
  const [activeRoom, setActiveRoom] = useState<ActiveRoomState | null>(() => {
    const existing = loadSavedSession();
    // Auto-reconnect on refresh if URL doesn't explicitly request a different ?code=
    const urlCode = normalizeRoomCode(
      new URLSearchParams(window.location.search).get('code') ?? '',
    );
    if (existing && (!urlCode || urlCode === existing.code)) {
      return {
        code: existing.code,
        role: existing.role,
        playerId: existing.playerId,
        mode: existing.mode,
      };
    }
    return null;
  });

  const [currentUid, setCurrentUid] = useState<string>('');
  const [snapshot, setSnapshot] = useState<TournamentSnapshot | null>(null);
  const [subError, setSubError] = useState<string | null>(null);
  const [tvMode, setTvMode] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deletingRoom, setDeletingRoom] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const sweptModesRef = useRef<Set<BackendMode>>(new Set());

  const initialUrlCode = useMemo(
    () =>
      normalizeRoomCode(
        new URLSearchParams(window.location.search).get('code') ?? '',
      ),
    [],
  );

  const activeRepo = useMemo(
    () => getRepository(activeRoom?.mode ?? mode),
    [activeRoom?.mode, mode],
  );

  // Ensure UID is initialized for the active backend mode, then run a silent
  // background sweep of expired tournaments (completed >24h or inactive >96h).
  useEffect(() => {
    let cancelled = false;
    activeRepo
      .getCurrentUid()
      .then((uid) => {
        if (!cancelled) {
          setCurrentUid(uid);
          if (!sweptModesRef.current.has(activeRepo.mode)) {
            sweptModesRef.current.add(activeRepo.mode);
            void activeRepo.cleanupExpiredTournaments(5);
          }
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setSubError(
            err instanceof Error
              ? err.message
              : 'Failed to initialize anonymous session.',
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [activeRepo]);

  // Subscribe to realtime tournament state when inside a room
  useEffect(() => {
    if (!activeRoom) {
      setSnapshot(null);
      setSubError(null);
      return;
    }
    const repo = getRepository(activeRoom.mode);
    setSubError(null);
    const unsubscribe = repo.subscribeTournament(
      activeRoom.code,
      (nextSnap) => {
        setSnapshot(nextSnap);
      },
      (err) => {
        setSubError(err.message || 'Connection error. Retrying...');
      },
    );
    return unsubscribe;
  }, [activeRoom]);

  const tournament = snapshot?.tournament ?? null;
  const players = snapshot?.players ?? [];
  const rounds = snapshot?.rounds ?? [];
  const tableScores = snapshot?.tableScores ?? {};

  // Resolve current player seat cleanly (by authUid first, then saved playerId)
  const currentPlayer = useMemo(() => {
    if (!activeRoom) return null;
    if (currentUid) {
      const byUid = players.find((p) => p.authUid === currentUid);
      if (byUid) return byUid;
    }
    if (activeRoom.playerId) {
      return players.find((p) => p.id === activeRoom.playerId) ?? null;
    }
    return null;
  }, [activeRoom, currentUid, players]);

  const isHost = Boolean(
    activeRoom?.role === 'host' &&
      tournament &&
      (!currentUid || tournament.hostUid === currentUid),
  );

  // Standings strictly from finalized rounds whose Playing Byes are revealed
  const standings = useMemo(
    () => computeStandings(players, rounds, tableScores),
    [players, rounds, tableScores],
  );

  const activeRound = useMemo(() => {
    if (!tournament || tournament.currentRound <= 0) return null;
    return rounds.find((r) => r.roundNumber === tournament.currentRound) ?? null;
  }, [rounds, tournament]);

  const handleCreateTournament = async (input: {
    name: string;
    format: GameFormat;
    maxRounds: number;
    stopOnFullInteraction: boolean;
  }) => {
    const repo = getRepository(mode);
    // Fire-and-forget cleanup of any expired tournaments whenever a new room is hosted
    void repo.cleanupExpiredTournaments(5);
    const created = await repo.createTournament(input);
    const session: SavedSession = {
      code: created.code,
      role: 'host',
      mode,
      updatedAt: Date.now(),
    };
    saveSession(session);
    setSavedSession(session);
    setActiveRoom({ code: created.code, role: 'host', mode });
  };

  const handleConfirmDeleteTournament = async () => {
    if (!tournament) return;
    setDeletingRoom(true);
    setDeleteError(null);
    try {
      await activeRepo.deleteTournament(tournament.code);
      setDeleteDialogOpen(false);
      handleExitRoom(true);
    } catch (err) {
      setDeleteError(
        err instanceof Error ? err.message : 'Could not delete tournament.',
      );
    } finally {
      setDeletingRoom(false);
    }
  };

  const enterPlayerRoom = (code: string, player: Player) => {
    const session: SavedSession = {
      code,
      role: 'player',
      playerId: player.id,
      displayName: player.name,
      mode,
      updatedAt: Date.now(),
    };
    saveSession(session);
    setSavedSession(session);
    setActiveRoom({
      code,
      role: 'player',
      playerId: player.id,
      mode,
    });
  };

  const handleJoinTournament = async (
    code: string,
    displayName: string,
  ): Promise<JoinTournamentResult> => {
    const repo = getRepository(mode);
    const result = await repo.joinAsPlayer(code, displayName);
    if (result.status === 'joined') {
      enterPlayerRoom(code, result.player);
    }
    return result;
  };

  const handleConfirmTakeover = async (code: string, candidatePlayer: Player) => {
    const repo = getRepository(mode);
    const claimed = await repo.reclaimPlayerSeat(code, candidatePlayer.id);
    enterPlayerRoom(code, claimed);
  };

  const handleExitRoom = (forgetSession = false) => {
    setActiveRoom(null);
    setTvMode(false);
    if (forgetSession) {
      clearSavedSession();
      setSavedSession(null);
    } else {
      setSavedSession(loadSavedSession());
    }
  };

  const renderRoomContent = () => {
    if (!activeRoom) return null;

    if (subError) {
      return (
        <div className="card stack">
          <div className="alert alert-error" role="alert">
            <AlertTriangle size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{subError}</span>
          </div>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => handleExitRoom(false)}
          >
            Return Home
          </button>
        </div>
      );
    }

    if (!snapshot) {
      return (
        <div className="card" style={{ textAlign: 'center', padding: '2.5rem 1.25rem' }}>
          <h1 style={{ fontSize: '1.35rem' }}>Connecting to Room {activeRoom.code}...</h1>
          <p className="hint">Syncing live tables and standings.</p>
        </div>
      );
    }

    if (!tournament) {
      return (
        <div className="card stack" style={{ textAlign: 'center', alignItems: 'center' }}>
          <h1 style={{ fontSize: '1.4rem' }}>Tournament {activeRoom.code} Not Found</h1>
          <p className="hint">
            This room may have expired or been cleared. Double-check the game code with your host.
          </p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => handleExitRoom(true)}
          >
            Back to Home
          </button>
        </div>
      );
    }

    // Lobby phase
    if (tournament.status === 'lobby') {
      if (isHost) {
        return (
          <HostLobbyView
            tournament={tournament}
            players={players}
            hostUid={currentUid}
            onAddGuest={async (name) => {
              await activeRepo.addGuestPlayer(tournament.code, name);
            }}
            onToggleGuestRound1Bye={async (playerId, requireRound1Bye) => {
              await activeRepo.setGuestRound1Bye(tournament.code, playerId, requireRound1Bye);
            }}
            onJoinHostAsPlayer={async (name) => {
              await activeRepo.joinAsPlayer(tournament.code, name);
            }}
            onRemovePlayer={async (playerId) => {
              await activeRepo.removePlayer(tournament.code, playerId);
            }}
            onUpdateSettings={async (patch) => {
              await activeRepo.updateTournamentSettings(tournament.code, patch);
            }}
            onStartTournament={async (schedule: SecretSchedule) => {
              await activeRepo.startTournament(tournament.code, schedule);
            }}
          />
        );
      }

      if (!currentPlayer) {
        return (
          <div className="card stack" style={{ textAlign: 'center', alignItems: 'center' }}>
            <h1 style={{ fontSize: '1.35rem' }}>You were removed from the lobby</h1>
            <p className="hint">You can rejoin using room code {tournament.code}.</p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => handleExitRoom(true)}
            >
              Return to Join Screen
            </button>
          </div>
        );
      }

      return (
        <PlayerLobbyView
          tournament={tournament}
          players={players}
          currentPlayer={currentPlayer}
          onLeaveLobby={async () => {
            await activeRepo.removePlayer(tournament.code, currentPlayer.id);
            handleExitRoom(true);
          }}
        />
      );
    }

    // Active gameplay round
    if (tournament.status === 'playing' && activeRound) {
      if (isHost) {
        return (
          <HostRoundView
            tournament={tournament}
            players={players}
            hostUid={currentUid}
            activeRound={activeRound}
            tableScores={tableScores}
            standings={standings}
            tvMode={tvMode}
            onToggleTvMode={() => setTvMode((v) => !v)}
            onHostSaveScore={async (roundNumber, tableNumber, scores) => {
              await activeRepo.submitTableScore(
                tournament.code,
                roundNumber,
                tableNumber,
                scores,
                'Host',
                true,
              );
            }}
            onFinalizeRound={async (roundNumber) => {
              await activeRepo.finalizeRoundAndReveal(tournament.code, roundNumber);
            }}
            onReleaseSeat={async (playerId) => {
              await activeRepo.releasePlayerSeat(tournament.code, playerId);
            }}
          />
        );
      }

      if (!currentPlayer) {
        return (
          <div className="card stack">
            <h1 style={{ fontSize: '1.35rem' }}>Seat Not Linked</h1>
            <p className="hint">
              Ask the host to click &ldquo;Reconnect Help&rdquo; and release your seat, then rejoin
              with code <strong>{tournament.code}</strong>.
            </p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => handleExitRoom(true)}
            >
              Return Home
            </button>
          </div>
        );
      }

      return (
        <PlayerRoundView
          tournament={tournament}
          players={players}
          currentPlayer={currentPlayer}
          activeRound={activeRound}
          tableScores={tableScores}
          standings={standings}
          onSubmitTableScore={(roundNumber, tableNumber, scores) =>
            activeRepo.submitTableScore(
              tournament.code,
              roundNumber,
              tableNumber,
              scores,
              currentPlayer.name,
              false,
            )
          }
          onFlagDispute={(roundNumber, tableNumber, note) =>
            activeRepo.flagScoreDispute(
              tournament.code,
              roundNumber,
              tableNumber,
              currentPlayer.name,
              note,
            )
          }
        />
      );
    }

    // End-of-round reveal or Tournament finished
    return (
      <RoundReviewAndFinishedView
        tournament={tournament}
        players={players}
        rounds={rounds}
        tableScores={tableScores}
        standings={standings}
        isHost={isHost}
        currentPlayerId={currentPlayer?.id ?? null}
        onAdvanceNextRound={
          isHost ? () => activeRepo.advanceToNextRound(tournament.code) : undefined
        }
        onReturnHome={() => handleExitRoom(true)}
      />
    );
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <button
            type="button"
            className="brand-btn"
            onClick={() => handleExitRoom(false)}
          >
            <span className="brand-emblem" aria-hidden="true">
              <Spade size={18} />
            </span>
            <span className="brand-title">Canasta Club</span>
          </button>

          <div className="topbar-meta">
            {activeRoom && (
              <>
                <span className="badge badge-gold mono-num">{activeRoom.code}</span>
                <span className="badge badge-dark">
                  {activeRoom.role === 'host' ? 'Host' : currentPlayer?.name || 'Player'}
                </span>
                {isHost && tournament && !tvMode && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                      setDeleteError(null);
                      setDeleteDialogOpen(true);
                    }}
                    aria-label="Delete tournament"
                    title="Delete this tournament and all of its player/round data now"
                  >
                    <Trash2 size={14} aria-hidden="true" /> Delete
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => handleExitRoom(false)}
                  aria-label="Leave room view"
                >
                  <LogOut size={14} aria-hidden="true" /> Home
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      <main
        className={`main-container ${
          activeRoom && !isHost ? 'narrow' : ''
        } ${tvMode ? 'tv-mode' : ''}`}
      >
        {activeRoom ? (
          renderRoomContent()
        ) : (
          <HomeView
            mode={mode}
            onModeChange={(nextMode) => setMode(nextMode)}
            initialCode={initialUrlCode}
            savedSession={savedSession}
            onResumeSession={(session) => {
              setMode(session.mode);
              setActiveRoom({
                code: session.code,
                role: session.role,
                playerId: session.playerId,
                mode: session.mode,
              });
            }}
            onDiscardSession={() => {
              clearSavedSession();
              setSavedSession(null);
            }}
            onJoinTournament={handleJoinTournament}
            onConfirmTakeover={handleConfirmTakeover}
            onCreateTournament={handleCreateTournament}
          />
        )}
      </main>
      {/* Host Delete Tournament Confirmation Modal */}
      <ModalDialog
        open={deleteDialogOpen}
        title="Delete This Tournament?"
        onClose={() => {
          if (!deletingRoom) setDeleteDialogOpen(false);
        }}
        lightDismiss={false}
      >
        <div className="stack">
          <p style={{ margin: 0 }}>
            This permanently deletes <strong>{tournament?.name ?? activeRoom?.code}</strong> (Room{' '}
            <span className="mono-num">{tournament?.code ?? activeRoom?.code}</span>) along with
            all of its player records, rounds, scores, and hidden schedule data from the database.
          </p>
          <p className="hint" style={{ margin: 0 }}>
            (Otherwise, completed tournaments auto-clean after 24 hours and inactive tournaments
            auto-clean after 96 hours.)
          </p>
          {deleteError && (
            <div className="alert alert-error" role="alert">
              <AlertTriangle size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{deleteError}</span>
            </div>
          )}
          <div className="row-wrap" style={{ justifyContent: 'flex-end' }}>
            <button
              type="button"
              className="btn btn-secondary"
              autoFocus
              disabled={deletingRoom}
              onClick={() => setDeleteDialogOpen(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-crimson"
              disabled={deletingRoom}
              onClick={handleConfirmDeleteTournament}
            >
              <Trash2 size={15} aria-hidden="true" />
              {deletingRoom ? 'Deleting...' : 'Delete Tournament Now'}
            </button>
          </div>
        </div>
      </ModalDialog>
    </div>
  );
}

export default App;
