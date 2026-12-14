import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CalendarSearch,
  Check,
  Clock,
  Copy,
  Settings,
  Smartphone,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { generateTournamentScheduleAsync } from '../engine/runBracketGenerator';
import { SchedulePreviewPanel } from './SchedulePreviewPanel';
import type { GameFormat, Player, SecretSchedule, Tournament } from '../types/tournament';

interface HostLobbyViewProps {
  tournament: Tournament;
  players: Player[];
  hostUid: string;
  onAddGuest: (name: string) => Promise<void>;
  onToggleGuestRound1Bye: (playerId: string, requireRound1Bye: boolean) => Promise<void>;
  onJoinHostAsPlayer: (name: string) => Promise<void>;
  onRemovePlayer: (playerId: string) => Promise<void>;
  onUpdateSettings: (
    patch: Partial<Pick<Tournament, 'format' | 'maxRounds' | 'stopOnFullInteraction'>>,
  ) => Promise<void>;
  onStartTournament: (schedule: SecretSchedule) => Promise<void>;
}

export function HostLobbyView({
  tournament,
  players,
  hostUid,
  onAddGuest,
  onToggleGuestRound1Bye,
  onJoinHostAsPlayer,
  onRemovePlayer,
  onUpdateSettings,
  onStartTournament,
}: HostLobbyViewProps) {
  const [guestName, setGuestName] = useState('');
  const [addingGuest, setAddingGuest] = useState(false);
  const [guestError, setGuestError] = useState<string | null>(null);
  const guestInputRef = useRef<HTMLInputElement>(null);

  const [hostPlayerName, setHostPlayerName] = useState('');
  const [joiningHost, setJoiningHost] = useState(false);
  const [lobbyError, setLobbyError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Free-editable text state for Maximum Rounds so users can clear the field before typing
  const [maxRoundsText, setMaxRoundsText] = useState(() => String(tournament.maxRounds));
  const [maxRoundsFocused, setMaxRoundsFocused] = useState(false);

  // Schedule Preview state
  const [generating, setGenerating] = useState(false);
  const [previewSchedule, setPreviewSchedule] = useState<SecretSchedule | null>(null);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    if (!maxRoundsFocused) {
      setMaxRoundsText(String(tournament.maxRounds));
    }
  }, [tournament.maxRounds, maxRoundsFocused]);

  const hostIsPlaying = players.some((p) => p.authUid === hostUid);
  const minPlayers = tournament.format;
  const canStart = players.length >= minPlayers;
  const fullTables = Math.floor(players.length / tournament.format);
  const sittingByesPerRound = players.length >= minPlayers ? players.length % tournament.format : 0;
  const isSingleTable = players.length === tournament.format;

  const markedR1ByePlayers = useMemo(
    () => players.filter((p) => p.isGuest && Boolean(p.requireRound1Bye)),
    [players],
  );
  const markedR1ByeIds = useMemo(
    () => new Set(markedR1ByePlayers.map((p) => p.id)),
    [markedR1ByePlayers],
  );
  const excessR1Byes = Math.max(0, markedR1ByePlayers.length - sittingByesPerRound);

  // Invalidate any open schedule preview if roster, format, round limit, or R1 bye flags change
  const scheduleInputKey = useMemo(() => {
    const ids = players.map((p) => `${p.id}:${p.requireRound1Bye ? '1' : '0'}`).join(',');
    return `${tournament.format}|${tournament.maxRounds}|${tournament.stopOnFullInteraction}|${ids}`;
  }, [players, tournament.format, tournament.maxRounds, tournament.stopOnFullInteraction]);

  const lastPreviewKeyRef = useRef<string>('');
  useEffect(() => {
    if (previewSchedule && lastPreviewKeyRef.current !== scheduleInputKey) {
      setPreviewSchedule(null);
    }
  }, [previewSchedule, scheduleInputKey]);

  const joinUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}?code=${tournament.code}`
      : `?code=${tournament.code}`;

  const copyJoinLink = async () => {
    try {
      await navigator.clipboard.writeText(joinUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleAddGuest = async (e: FormEvent) => {
    e.preventDefault();
    if (addingGuest) return;
    setGuestError(null);
    setLobbyError(null);

    const trimmed = guestName.trim();
    if (!trimmed) {
      setGuestError('Enter a display name for the guest.');
      guestInputRef.current?.focus();
      return;
    }
    if (players.some((p) => p.name.trim().toLowerCase() === trimmed.toLowerCase())) {
      setGuestError(`"${trimmed}" is already in the lobby.`);
      guestInputRef.current?.focus();
      return;
    }

    setAddingGuest(true);
    try {
      await onAddGuest(trimmed);
      setGuestName('');
    } catch (err) {
      setGuestError(err instanceof Error ? err.message : 'Could not add guest.');
    } finally {
      setAddingGuest(false);
      // Keep focus in the input so the host can rapidly add many guests without re-clicking
      window.requestAnimationFrame(() => guestInputRef.current?.focus());
    }
  };

  const handleHostJoin = async (e: FormEvent) => {
    e.preventDefault();
    if (joiningHost) return;
    setLobbyError(null);
    const trimmed = hostPlayerName.trim();
    if (!trimmed) return;
    setJoiningHost(true);
    try {
      await onJoinHostAsPlayer(trimmed);
      setHostPlayerName('');
    } catch (err) {
      setLobbyError(err instanceof Error ? err.message : 'Could not join as player.');
    } finally {
      setJoiningHost(false);
    }
  };

  const handleTrimExcessR1Byes = async () => {
    setLobbyError(null);
    const toClear = markedR1ByePlayers.slice(sittingByesPerRound);
    try {
      await Promise.all(toClear.map((p) => onToggleGuestRound1Bye(p.id, false)));
    } catch (err) {
      setLobbyError(err instanceof Error ? err.message : 'Could not update Round 1 byes.');
    }
  };

  const runScheduleGeneration = async () => {
    setLobbyError(null);
    if (excessR1Byes > 0) {
      setLobbyError(
        `Too many guests are marked for Round 1 sitting byes (${markedR1ByePlayers.length} marked, max ${sittingByesPerRound} for ${players.length} players).`,
      );
      return;
    }

    setGenerating(true);
    try {
      const schedule = await generateTournamentScheduleAsync({
        playerIds: players.map((p) => p.id),
        format: tournament.format,
        maxRounds: tournament.maxRounds,
        stopOnFullInteraction: tournament.stopOnFullInteraction,
        requiredRound1ByePlayerIds: markedR1ByePlayers.map((p) => p.id),
      });
      lastPreviewKeyRef.current = scheduleInputKey;
      setPreviewSchedule(schedule);
    } catch (err) {
      setLobbyError(err instanceof Error ? err.message : 'Failed to generate bracket.');
    } finally {
      setGenerating(false);
    }
  };

  const handleLaunchPreviewedSchedule = async () => {
    if (!previewSchedule) return;
    setLobbyError(null);
    setStarting(true);
    try {
      await onStartTournament(previewSchedule);
    } catch (err) {
      setLobbyError(err instanceof Error ? err.message : 'Failed to start tournament.');
      setStarting(false);
    }
  };

  if (previewSchedule) {
    return (
      <div className="stack-lg">
        {lobbyError && (
          <div className="alert alert-error" role="alert">
            <AlertTriangle size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{lobbyError}</span>
          </div>
        )}
        <SchedulePreviewPanel
          tournament={tournament}
          players={players}
          schedule={previewSchedule}
          requiredRound1ByeIds={markedR1ByeIds}
          regenerating={generating}
          starting={starting}
          onBackToLobby={() => setPreviewSchedule(null)}
          onRegenerate={runScheduleGeneration}
          onLaunchTournament={handleLaunchPreviewedSchedule}
        />
      </div>
    );
  }

  return (
    <div className="stack-lg">
      {/* Big Jackbox Room Code Banner */}
      <section className="card-felt">
        <div className="row-between" style={{ alignItems: 'flex-start' }}>
          <div className="stack" style={{ gap: '0.4rem' }}>
            <div className="row-wrap">
              <span className="badge badge-gold">Host Lobby</span>
              <span className="badge badge-dark">
                {tournament.format}-Player ({tournament.format === 4 ? '2v2' : '2v2v2'})
              </span>
            </div>
            <h1 style={{ fontSize: 'clamp(1.4rem, 4vw, 2rem)' }}>{tournament.name}</h1>
            <p style={{ margin: 0, color: 'rgba(252,250,245,0.85)' }}>
              Tell players to open this site on their phone and enter the game code:
            </p>
          </div>

          <div
            style={{
              textAlign: 'center',
              background: 'rgba(0,0,0,0.24)',
              padding: '0.9rem 1.4rem',
              borderRadius: '16px',
              border: '1.5px solid rgba(226,180,79,0.55)',
            }}
          >
            <div
              style={{
                fontSize: '0.75rem',
                textTransform: 'uppercase',
                letterSpacing: '0.12em',
                color: 'rgba(252,250,245,0.75)',
              }}
            >
              Room Code
            </div>
            <div className="room-code-display" aria-label={`Room code ${tournament.code}`}>
              {tournament.code}
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ marginTop: '0.5rem' }}
              onClick={copyJoinLink}
            >
              {copied ? (
                <>
                  <Check size={15} aria-hidden="true" /> Link Copied!
                </>
              ) : (
                <>
                  <Copy size={15} aria-hidden="true" /> Copy Join Link
                </>
              )}
            </button>
          </div>
        </div>
      </section>

      {lobbyError && (
        <div className="alert alert-error" role="alert">
          <AlertTriangle size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{lobbyError}</span>
        </div>
      )}

      <div className="grid-2" style={{ alignItems: 'start' }}>
        {/* Live Player Roster + Guest Controls */}
        <section className="card stack" aria-labelledby="roster-heading">
          <div className="row-between">
            <h2 id="roster-heading" style={{ fontSize: '1.3rem' }}>
              <Users size={20} aria-hidden="true" style={{ verticalAlign: '-3px', marginRight: 6 }} />
              Players Joined ({players.length})
            </h2>
            {canStart ? (
              <span className="badge badge-felt">
                {fullTables} Table{fullTables > 1 ? 's' : ''}
                {sittingByesPerRound > 0
                  ? ` · ${sittingByesPerRound} Sitting Bye${sittingByesPerRound > 1 ? 's' : ''}/rd`
                  : ' · No Sitting Byes'}
              </span>
            ) : (
              <span className="badge badge-gold">
                Need {minPlayers - players.length} more
              </span>
            )}
          </div>

          {/* Add Guest Form kept near top so adding 15+ guests never scrolls errors/controls away */}
          <form className="stack" onSubmit={handleAddGuest} style={{ gap: '0.45rem' }}>
            <label htmlFor="guest-name" style={{ fontWeight: 700, fontSize: '0.9rem' }}>
              <UserPlus size={15} aria-hidden="true" style={{ verticalAlign: '-2px', marginRight: 5 }} />
              Add Guest (No Phone / Arriving Late)
            </label>
            <div className="row-wrap">
              <input
                ref={guestInputRef}
                id="guest-name"
                type="text"
                className="input"
                style={{ flex: 1, minWidth: 160 }}
                placeholder="Guest name (e.g. Grandma Rose)"
                maxLength={40}
                value={guestName}
                onChange={(e) => {
                  setGuestName(e.target.value);
                  setGuestError(null);
                }}
              />
              <button
                type="submit"
                className="btn btn-secondary"
                disabled={addingGuest}
              >
                {addingGuest ? 'Adding...' : 'Add Guest'}
              </button>
            </div>
            {guestError && (
              <div className="alert alert-error" role="alert" style={{ padding: '0.55rem 0.75rem' }}>
                <AlertTriangle size={16} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
                <span>{guestError}</span>
              </div>
            )}
          </form>

          {/* Round 1 Late-Arrival Bye status banner */}
          {canStart && players.some((p) => p.isGuest) && (
            <div className={`alert ${excessR1Byes > 0 ? 'alert-error' : 'alert-info'}`} style={{ padding: '0.65rem 0.85rem' }}>
              <Clock size={16} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
              <div className="stack" style={{ gap: '0.35rem', flex: 1 }}>
                <div>
                  <strong>Late-Arrival Round 1 Sitting Byes:</strong>{' '}
                  {sittingByesPerRound === 0 ? (
                    <>
                      None available ({players.length} players fill {fullTables} table
                      {fullTables === 1 ? '' : 's'} evenly in {tournament.format}-player mode).
                    </>
                  ) : (
                    <>
                      {markedR1ByePlayers.length} of {sittingByesPerRound} slot
                      {sittingByesPerRound === 1 ? '' : 's'} assigned. Toggle{' '}
                      <strong>R1 Bye</strong> on any guest arriving late.
                    </>
                  )}
                </div>
                {excessR1Byes > 0 && (
                  <div className="row-between">
                    <span>
                      Remove {excessR1Byes} R1 Bye mark{excessR1Byes === 1 ? '' : 's'} before
                      generating the schedule.
                    </span>
                    <button
                      type="button"
                      className="btn btn-crimson btn-sm"
                      onClick={handleTrimExcessR1Byes}
                    >
                      Clear Excess ({excessR1Byes})
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {players.length === 0 ? (
            <p className="hint" style={{ margin: 0 }}>
              Waiting for players to join with code <strong>{tournament.code}</strong>...
            </p>
          ) : (
            <div className="roster-grid">
              {players.map((p) => {
                const isR1Bye = Boolean(p.requireRound1Bye);
                const disableR1Toggle =
                  !isR1Bye &&
                  (!canStart ||
                    sittingByesPerRound === 0 ||
                    markedR1ByePlayers.length >= sittingByesPerRound);

                return (
                  <div className="player-chip" key={p.id}>
                    <div className="row-wrap" style={{ minWidth: 0, flex: 1 }}>
                      <span className="player-avatar" aria-hidden="true">
                        {p.name.slice(0, 2).toUpperCase()}
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 700, overflowWrap: 'anywhere' }}>{p.name}</div>
                        <div className="hint" style={{ fontSize: '0.76rem' }}>
                          {p.authUid === hostUid ? (
                            'Host · Playing'
                          ) : p.isGuest ? (
                            'Host-managed guest'
                          ) : (
                            <>
                              <Smartphone size={11} aria-hidden="true" style={{ verticalAlign: '-1px' }} /> Phone
                              connected
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="row-wrap" style={{ gap: '0.35rem', flexShrink: 0 }}>
                      {p.isGuest && (
                        <button
                          type="button"
                          className={`r1-bye-toggle ${isR1Bye ? 'is-active' : ''}`}
                          aria-pressed={isR1Bye}
                          disabled={disableR1Toggle}
                          title={
                            isR1Bye
                              ? 'Guaranteed Round 1 Sitting Bye (click to clear)'
                              : sittingByesPerRound === 0
                                ? `No Round 1 sitting byes available for ${players.length} players`
                                : markedR1ByePlayers.length >= sittingByesPerRound
                                  ? `All ${sittingByesPerRound} Round 1 sitting bye slot(s) are already assigned`
                                  : 'Mark guest as arriving late (guaranteed Round 1 Sitting Bye)'
                          }
                          onClick={async () => {
                            setLobbyError(null);
                            try {
                              await onToggleGuestRound1Bye(p.id, !isR1Bye);
                            } catch (err) {
                              setLobbyError(
                                err instanceof Error
                                  ? err.message
                                  : 'Could not update Round 1 bye flag.',
                              );
                            }
                          }}
                        >
                          <Clock size={12} aria-hidden="true" /> R1 Bye
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        aria-label={`Remove ${p.name}`}
                        onClick={() => onRemovePlayer(p.id)}
                        style={{ padding: '0.35rem 0.5rem' }}
                      >
                        <Trash2 size={15} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Host Also Playing Quick Form */}
          {!hostIsPlaying && (
            <form className="stack" onSubmit={handleHostJoin} style={{ paddingTop: '0.5rem', borderTop: '1px solid var(--ivory-200)' }}>
              <label htmlFor="host-player-name" style={{ fontWeight: 700, fontSize: '0.9rem' }}>
                Playing too? Add yourself as a player
              </label>
              <div className="row-wrap">
                <input
                  id="host-player-name"
                  type="text"
                  className="input"
                  style={{ flex: 1, minWidth: 160 }}
                  placeholder="Your display name"
                  maxLength={40}
                  value={hostPlayerName}
                  onChange={(e) => setHostPlayerName(e.target.value)}
                />
                <button type="submit" className="btn btn-secondary" disabled={joiningHost}>
                  {joiningHost ? 'Joining...' : 'Join as Player'}
                </button>
              </div>
              <span className="hint">
                Blind Playing Byes stay hidden on your screen during preview and active rounds too!
              </span>
            </form>
          )}
        </section>

        {/* Tournament Rules & Preview Trigger */}
        <section className="card stack" aria-labelledby="settings-heading">
          <h2 id="settings-heading" style={{ fontSize: '1.3rem' }}>
            <Settings size={19} aria-hidden="true" style={{ verticalAlign: '-3px', marginRight: 6 }} />
            Tournament Settings
          </h2>

          <fieldset className="fieldset-clean">
            <legend>Table Size</legend>
            <div className="radio-cards">
              <label className="radio-card">
                <input
                  type="radio"
                  name="lobbyFormat"
                  checked={tournament.format === 4}
                  onChange={() => onUpdateSettings({ format: 4 as GameFormat })}
                />
                <div>
                  <div style={{ fontWeight: 700 }}>4-Player</div>
                  <div className="hint">2v2</div>
                </div>
              </label>
              <label className="radio-card">
                <input
                  type="radio"
                  name="lobbyFormat"
                  checked={tournament.format === 6}
                  onChange={() => onUpdateSettings({ format: 6 as GameFormat })}
                />
                <div>
                  <div style={{ fontWeight: 700 }}>6-Player</div>
                  <div className="hint">2v2v2</div>
                </div>
              </label>
            </div>
          </fieldset>

          <div className="field">
            <label htmlFor="lobby-max-rounds">Maximum Rounds</label>
            <span id="lobby-max-rounds-hint" className="hint">
              Enter a number from 1 to 50.
            </span>
            <input
              id="lobby-max-rounds"
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              aria-describedby="lobby-max-rounds-hint"
              className="input"
              value={maxRoundsText}
              onFocus={() => setMaxRoundsFocused(true)}
              onChange={(e) => {
                const digitsOnly = e.target.value.replace(/[^0-9]/g, '').slice(0, 2);
                setMaxRoundsText(digitsOnly);
                if (digitsOnly !== '') {
                  const parsed = Number.parseInt(digitsOnly, 10);
                  if (parsed >= 1 && parsed <= 50) {
                    onUpdateSettings({ maxRounds: parsed });
                  }
                }
              }}
              onBlur={() => {
                setMaxRoundsFocused(false);
                const parsed = Number.parseInt(maxRoundsText, 10);
                if (!Number.isFinite(parsed) || parsed < 1) {
                  setMaxRoundsText(String(tournament.maxRounds));
                } else {
                  const clamped = Math.min(50, Math.max(1, parsed));
                  setMaxRoundsText(String(clamped));
                  if (clamped !== tournament.maxRounds) {
                    onUpdateSettings({ maxRounds: clamped });
                  }
                }
              }}
            />
          </div>

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={tournament.stopOnFullInteraction}
              onChange={(e) =>
                onUpdateSettings({ stopOnFullInteraction: e.target.checked })
              }
            />
            <div>
              <div style={{ fontWeight: 700, fontSize: '0.92rem' }}>
                Stop early once everyone shares a table
              </div>
              <div className="hint">
                Automatically ends the schedule as soon as 100% pairwise interaction is achieved.
              </div>
            </div>
          </label>

          {isSingleTable && tournament.stopOnFullInteraction && (
            <div className="alert alert-warn">
              <AlertTriangle size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
              <span>
                <strong>Single-Table Group ({players.length} players):</strong> Everyone meets in
                Round 1! Uncheck &ldquo;Stop early&rdquo; above if you&apos;d like to play{' '}
                {tournament.format === 4 ? 'up to 3 rounds' : 'up to 5 rounds'} with unique
                partners.
              </span>
            </div>
          )}

          <div className="alert alert-info">
            <div>
              <strong>Equal Scored Rounds Guarantee:</strong> Whenever total active seats across
              rounds aren&apos;t evenly divisible among all players, Blind Playing Byes are
              automatically assigned in secret and revealed only after each round finishes.
            </div>
          </div>

          <button
            type="button"
            className="btn btn-gold btn-block"
            style={{ fontSize: '1.05rem', paddingBlock: '0.85rem' }}
            disabled={!canStart || excessR1Byes > 0 || generating || starting}
            onClick={runScheduleGeneration}
          >
            <CalendarSearch size={18} aria-hidden="true" />
            {generating
              ? 'Generating Balanced Bracket...'
              : excessR1Byes > 0
                ? `Fix ${excessR1Byes} Excess R1 Bye${excessR1Byes === 1 ? '' : 's'} First`
                : canStart
                  ? `Preview & Generate Schedule (${players.length} Players)`
                  : `Need at least ${minPlayers} Players to Start`}
          </button>
        </section>
      </div>
    </div>
  );
}
