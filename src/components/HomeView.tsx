import { useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Crown,
  Info,
  RotateCcw,
  Sparkles,
  UserCheck,
  Users,
} from 'lucide-react';
import { ModalDialog } from './ModalDialog';
import {
  normalizeRoomCode,
  type JoinTournamentResult,
} from '../services/tournamentRepository';
import { isFirebaseConfigured } from '../services/firebase';
import type { BackendMode, SavedSession } from '../services/sessionStorage';
import type { GameFormat, Player } from '../types/tournament';

interface PendingTakeover {
  code: string;
  tournamentName: string;
  candidatePlayer: Player;
}

interface HomeViewProps {
  mode: BackendMode;
  onModeChange: (mode: BackendMode) => void;
  initialCode?: string;
  savedSession: SavedSession | null;
  onResumeSession: (session: SavedSession) => void;
  onDiscardSession: () => void;
  onJoinTournament: (code: string, displayName: string) => Promise<JoinTournamentResult>;
  onConfirmTakeover: (code: string, candidatePlayer: Player) => Promise<void>;
  onCreateTournament: (input: {
    name: string;
    format: GameFormat;
    maxRounds: number;
    stopOnFullInteraction: boolean;
  }) => Promise<void>;
}

export function HomeView({
  mode,
  onModeChange,
  initialCode = '',
  savedSession,
  onResumeSession,
  onDiscardSession,
  onJoinTournament,
  onConfirmTakeover,
  onCreateTournament,
}: HomeViewProps) {
  // Join form
  const [joinCode, setJoinCode] = useState(() => normalizeRoomCode(initialCode));
  const [joinName, setJoinName] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);

  // Late-arrival guest takeover confirmation modal
  const [pendingTakeover, setPendingTakeover] = useState<PendingTakeover | null>(null);
  const [takingOver, setTakingOver] = useState(false);

  // Create form — maxRoundsText allows clearing the field completely before typing a new number
  const [tourneyName, setTourneyName] = useState('Canasta Night');
  const [format, setFormat] = useState<GameFormat>(4);
  const [maxRoundsText, setMaxRoundsText] = useState('6');
  const [stopOnFullInteraction, setStopOnFullInteraction] = useState(true);
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const [showSetupInfo, setShowSetupInfo] = useState(false);

  const handleJoinSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setJoinError(null);
    const cleaned = normalizeRoomCode(joinCode);
    if (cleaned.length < 4) {
      setJoinError('Enter the 4-character game code from the host screen.');
      return;
    }
    if (!joinName.trim()) {
      setJoinError('Enter your display name so players can find you at the table.');
      return;
    }

    setJoining(true);
    try {
      const result = await onJoinTournament(cleaned, joinName.trim());
      if (result.status === 'confirm_takeover') {
        setPendingTakeover({
          code: cleaned,
          tournamentName: result.tournamentName,
          candidatePlayer: result.candidatePlayer,
        });
      }
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : 'Unable to join tournament.');
    } finally {
      setJoining(false);
    }
  };

  const handleConfirmTakeover = async () => {
    if (!pendingTakeover) return;
    setTakingOver(true);
    setJoinError(null);
    try {
      await onConfirmTakeover(pendingTakeover.code, pendingTakeover.candidatePlayer);
      setPendingTakeover(null);
    } catch (err) {
      setPendingTakeover(null);
      setJoinError(
        err instanceof Error ? err.message : 'Could not take over that guest seat.',
      );
    } finally {
      setTakingOver(false);
    }
  };

  const handleCreateSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    if (!tourneyName.trim()) {
      setCreateError('Give your tournament a name.');
      return;
    }
    const parsedMaxRounds = Number.parseInt(maxRoundsText.trim(), 10);
    if (!Number.isFinite(parsedMaxRounds) || parsedMaxRounds < 1 || parsedMaxRounds > 50) {
      setCreateError('Enter a maximum round count between 1 and 50.');
      return;
    }

    setCreating(true);
    try {
      await onCreateTournament({
        name: tourneyName.trim(),
        format,
        maxRounds: parsedMaxRounds,
        stopOnFullInteraction,
      });
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Unable to create tournament.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="stack-lg">
      {/* Hero Banner */}
      <section className="card-felt stack" style={{ gap: '0.75rem' }}>
        <div className="row-between">
          <span className="badge badge-gold">
            <Sparkles size={14} aria-hidden="true" /> No Accounts · Instant Phone Join
          </span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setShowSetupInfo(true)}
          >
            <Info size={15} aria-hidden="true" />
            {mode === 'firebase' ? 'Firebase Live' : 'Local Multi-Tab Demo'}
          </button>
        </div>
        <h1 style={{ fontSize: 'clamp(1.75rem, 5vw, 2.5rem)' }}>
          Deal Balanced Canasta Tournaments Live
        </h1>
        <p style={{ margin: 0, maxWidth: '64ch', color: 'rgba(252,250,245,0.88)' }}>
          Host sets the room code, players join right from their phones, and everyone gets unique
          partners, balanced tables, blind Playing Byes, and live Margin-of-Victory standings.
        </p>
      </section>

      {/* Seamless Reconnect Banner */}
      {savedSession && (
        <section className="card-gold row-between" aria-label="Resume active tournament">
          <div>
            <div className="badge badge-felt" style={{ marginBottom: '0.35rem' }}>
              Active Seat Found
            </div>
            <h2 style={{ fontSize: '1.15rem' }}>
              Reconnect to Room <span className="mono-num">{savedSession.code}</span>
            </h2>
            <p className="hint" style={{ margin: '0.2rem 0 0' }}>
              Signed in as{' '}
              <strong>
                {savedSession.role === 'host'
                  ? 'Tournament Host'
                  : savedSession.displayName || 'Player'}
              </strong>{' '}
              ({savedSession.mode === 'firebase' ? 'Firebase Live' : 'Local Demo'})
            </p>
          </div>
          <div className="row-wrap">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => onResumeSession(savedSession)}
            >
              <RotateCcw size={16} aria-hidden="true" /> Rejoin Now
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={onDiscardSession}
            >
              Dismiss
            </button>
          </div>
        </section>
      )}

      {/* Mode Banner if Firebase env isn't configured yet */}
      {!isFirebaseConfigured && (
        <div className="alert alert-info" role="status">
          <Info size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <strong>Running in Local Multi-Tab Demo Mode:</strong> Add your Firebase Spark Plan
            config to <code>.env.local</code> for cross-device live play. Meanwhile, you can open
            this page in two browser tabs to test Host and Player live right now!
          </div>
        </div>
      )}

      {/* Dual Action Grid: Join vs Host */}
      <div className="grid-2">
        {/* Join Card */}
        <section className="card stack" aria-labelledby="join-heading">
          <div className="row-wrap">
            <span className="badge badge-felt">
              <Users size={14} aria-hidden="true" /> Player
            </span>
          </div>
          <div>
            <h2 id="join-heading" style={{ fontSize: '1.45rem' }}>
              Join a Tournament
            </h2>
            <p className="hint" style={{ margin: '0.25rem 0 0' }}>
              Enter the 4-letter game code shown on the host&apos;s screen. Arriving late? Enter
              your name as the host added it to take over your guest seat.
            </p>
          </div>

          <form
            className="stack"
            onSubmit={handleJoinSubmit}
            aria-labelledby="join-heading"
            noValidate
          >
            <div className="field">
              <label htmlFor="join-code">Game Code</label>
              <input
                id="join-code"
                name="gameCode"
                type="text"
                className="input input-code"
                placeholder="K4MT"
                maxLength={8}
                required
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="characters"
                spellCheck={false}
                enterKeyHint="next"
                value={joinCode}
                onChange={(e) => {
                  setJoinCode(normalizeRoomCode(e.target.value));
                  setJoinError(null);
                }}
              />
            </div>

            <div className="field">
              <label htmlFor="join-name">Your Name</label>
              <input
                id="join-name"
                name="displayName"
                type="text"
                className="input"
                placeholder="e.g. Jordan"
                maxLength={40}
                required
                autoComplete="nickname"
                enterKeyHint="go"
                value={joinName}
                onChange={(e) => {
                  setJoinName(e.target.value);
                  setJoinError(null);
                }}
              />
            </div>

            {joinError && (
              <div className="alert alert-error" role="alert">
                <AlertTriangle size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
                <span>{joinError}</span>
              </div>
            )}

            <button
              type="submit"
              className="btn btn-primary btn-block"
              disabled={joining}
            >
              {joining ? 'Joining...' : 'Join Tournament'}
              <ArrowRight size={18} aria-hidden="true" />
            </button>
          </form>
        </section>

        {/* Host Setup Card */}
        <section className="card stack" aria-labelledby="host-heading">
          <div className="row-wrap">
            <span className="badge badge-gold">
              <Crown size={14} aria-hidden="true" /> Host
            </span>
          </div>
          <div>
            <h2 id="host-heading" style={{ fontSize: '1.45rem' }}>
              Host a New Tournament
            </h2>
            <p className="hint" style={{ margin: '0.25rem 0 0' }}>
              Configure table size and round limits — you can still adjust these in the lobby.
            </p>
          </div>

          <form
            className="stack"
            onSubmit={handleCreateSubmit}
            aria-labelledby="host-heading"
            noValidate
          >
            <div className="field">
              <label htmlFor="tourney-name">Tournament Name</label>
              <input
                id="tourney-name"
                name="tournamentName"
                type="text"
                className="input"
                placeholder="Friday Night Canasta"
                maxLength={80}
                required
                value={tourneyName}
                onChange={(e) => {
                  setTourneyName(e.target.value);
                  setCreateError(null);
                }}
              />
            </div>

            <fieldset className="fieldset-clean">
              <legend>Game Format (2-Player Partnerships)</legend>
              <div className="radio-cards">
                <label className="radio-card">
                  <input
                    type="radio"
                    name="gameFormat"
                    value="4"
                    checked={format === 4}
                    onChange={() => setFormat(4)}
                  />
                  <div>
                    <div style={{ fontWeight: 700 }}>4-Player (2v2)</div>
                    <div className="hint">2 teams of 2 per table</div>
                  </div>
                </label>

                <label className="radio-card">
                  <input
                    type="radio"
                    name="gameFormat"
                    value="6"
                    checked={format === 6}
                    onChange={() => setFormat(6)}
                  />
                  <div>
                    <div style={{ fontWeight: 700 }}>6-Player (2v2v2)</div>
                    <div className="hint">3 teams of 2 per table</div>
                  </div>
                </label>
              </div>
            </fieldset>

            <div className="field">
              <label htmlFor="max-rounds">Maximum Rounds</label>
              <span id="max-rounds-hint" className="hint">
                Upper cap on rounds (1–50). Schedule stops early once everyone shares a table if enabled below.
              </span>
              <input
                id="max-rounds"
                name="maxRounds"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                required
                aria-describedby="max-rounds-hint"
                className="input"
                placeholder="e.g. 6"
                value={maxRoundsText}
                onChange={(e) => {
                  const digitsOnly = e.target.value.replace(/[^0-9]/g, '').slice(0, 2);
                  setMaxRoundsText(digitsOnly);
                  setCreateError(null);
                }}
              />
            </div>

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={stopOnFullInteraction}
                onChange={(e) => setStopOnFullInteraction(e.target.checked)}
              />
              <div>
                <div style={{ fontWeight: 700, fontSize: '0.92rem' }}>
                  Stop early at 100% player interaction
                </div>
                <div className="hint">
                  Ends the schedule as soon as every player has shared a table with everyone else.
                  Turn off for small single-table groups (4 or 6 players) to play multiple rounds with unique partners.
                </div>
              </div>
            </label>

            {createError && (
              <div className="alert alert-error" role="alert">
                <AlertTriangle size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
                <span>{createError}</span>
              </div>
            )}

            <button
              type="submit"
              className="btn btn-gold btn-block"
              disabled={creating}
            >
              {creating ? 'Creating Room...' : 'Create Tournament & Get Code'}
              <ArrowRight size={18} aria-hidden="true" />
            </button>
          </form>
        </section>
      </div>

      {/* Late-Arrival Host-Created Guest Takeover Confirmation Dialog */}
      <ModalDialog
        open={Boolean(pendingTakeover)}
        title="Take Over Guest Seat?"
        onClose={() => {
          if (!takingOver) setPendingTakeover(null);
        }}
        lightDismiss={false}
      >
        {pendingTakeover && (
          <div className="stack">
            <div className="alert alert-info">
              <UserCheck size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
              <div>
                <strong>{pendingTakeover.tournamentName}</strong> is already in progress!
              </div>
            </div>
            <p style={{ margin: 0 }}>
              The host created a guest seat for{' '}
              <strong>{pendingTakeover.candidatePlayer.name}</strong>. Would you like to take over{' '}
              <strong>{pendingTakeover.candidatePlayer.name}</strong>&apos;s seat on this device?
            </p>
            <div className="row-wrap" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-secondary"
                autoFocus
                disabled={takingOver}
                onClick={() => setPendingTakeover(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={takingOver}
                onClick={handleConfirmTakeover}
              >
                <UserCheck size={16} aria-hidden="true" />
                {takingOver ? 'Connecting...' : `Yes, Take Over ${pendingTakeover.candidatePlayer.name}`}
              </button>
            </div>
          </div>
        )}
      </ModalDialog>

      {/* Firebase / Demo Info Modal */}
      <ModalDialog
        open={showSetupInfo}
        title="Backend Mode & Firebase Spark Setup"
        onClose={() => setShowSetupInfo(false)}
      >
        <div className="stack">
          <p style={{ margin: 0 }}>
            This app runs 100% on the <strong>Firebase Free Tier (Spark Plan)</strong> using
            Firebase Hosting, Anonymous Authentication, and Cloud Firestore — zero Cloud Functions
            or paid compute required.
          </p>

          {isFirebaseConfigured ? (
            <div className="stack">
              <div className="alert alert-info">
                Firebase credentials are configured! You can switch between Firebase Live and Local
                Demo Mode below for testing.
              </div>
              <div className="row-wrap">
                <button
                  type="button"
                  className={`btn btn-sm ${mode === 'firebase' ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => onModeChange('firebase')}
                >
                  Use Firebase Live
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${mode === 'demo' ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => onModeChange('demo')}
                >
                  Use Local Demo Mode
                </button>
              </div>
            </div>
          ) : (
            <div className="stack">
              <div className="alert alert-warn">
                No Firebase environment variables detected yet. Copy <code>.env.example</code> to{' '}
                <code>.env.local</code>, add your Firebase Web App keys, enable Anonymous Auth and
                Firestore in your Firebase project, and deploy rules with{' '}
                <code>npx -y firebase-tools@latest deploy --only firestore,hosting</code>.
              </div>
              <p className="hint" style={{ margin: 0 }}>
                While in Local Multi-Tab Demo Mode, all tournaments sync in real time across tabs in
                this browser via <code>BroadcastChannel</code> and <code>localStorage</code>.
              </p>
            </div>
          )}
        </div>
      </ModalDialog>
    </div>
  );
}
