import { useId, useState, type FormEvent } from 'react';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { formatScore, parseCanastaScore } from '../engine/scoring';
import type { Player, TableAssignment, TableScore } from '../types/tournament';

interface ScoreEntryFormProps {
  table: TableAssignment;
  players: Player[];
  initialScore?: TableScore | null;
  submitLabel?: string;
  onSubmit: (scores: number[]) => Promise<void>;
  onCancel?: () => void;
}

export function ScoreEntryForm({
  table,
  players,
  initialScore,
  submitLabel = 'Submit Table Score',
  onSubmit,
  onCancel,
}: ScoreEntryFormProps) {
  const formId = useId();
  const playerMap = new Map(players.map((p) => [p.id, p.name]));

  const [rawValues, setRawValues] = useState<string[]>(() =>
    table.teams.map((_, idx) =>
      initialScore && initialScore.scores[idx] !== undefined
        ? String(initialScore.scores[idx])
        : '',
    ),
  );
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const parsed = rawValues.map((v) => parseCanastaScore(v));
  const allValid = parsed.every((p) => p.valid && p.value !== null);

  let previewText: string | null = null;
  let previewIsTie = false;
  if (allValid) {
    const nums = parsed.map((p) => p.value!);
    const max = Math.max(...nums);
    const winners = nums
      .map((s, idx) => ({ s, idx }))
      .filter((x) => x.s === max)
      .map((x) => x.idx);

    if (winners.length > 1) {
      previewIsTie = true;
      previewText = `Exact first-place tie at ${formatScore(max)} — awards a Split Win with 0 MOV.`;
    } else {
      const winnerIdx = winners[0];
      const runnerUp = Math.max(...nums.filter((_, i) => i !== winnerIdx));
      const mov = max - runnerUp;
      const names = table.teams[winnerIdx].playerIds
        .map((id) => playerMap.get(id) ?? 'Player')
        .join(' & ');
      previewText = `${names} win with +${formatScore(mov)} Margin of Victory.`;
    }
  }

  const toggleNegative = (idx: number) => {
    setRawValues((prev) => {
      const next = prev.slice();
      const cur = next[idx].trim();
      if (!cur) {
        next[idx] = '-';
      } else if (cur.startsWith('-')) {
        next[idx] = cur.slice(1);
      } else {
        next[idx] = `-${cur}`;
      }
      return next;
    });
    setError(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const validated: number[] = [];
    for (let i = 0; i < rawValues.length; i++) {
      const res = parseCanastaScore(rawValues[i]);
      if (!res.valid || res.value === null) {
        setError(`Team ${i + 1}: ${res.error}`);
        return;
      }
      validated.push(res.value);
    }

    setSubmitting(true);
    try {
      await onSubmit(validated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save score.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form className="stack" onSubmit={handleSubmit} noValidate>
      <p className="hint" style={{ margin: 0 }}>
        Enter each partnership&apos;s final Canasta score. Tap <strong>+/−</strong> for negative scores (e.g. -200).
      </p>

      {table.teams.map((team, idx) => {
        const inputId = `${formId}-team-${idx}`;
        const teamLabel = team.playerIds
          .map((id) => playerMap.get(id) ?? 'Player')
          .join(' & ');
        const isNegative = rawValues[idx].trim().startsWith('-');

        return (
          <div className="field" key={team.teamIndex}>
            <label htmlFor={inputId}>
              Team {idx + 1}: {teamLabel}
            </label>
            <div className="score-input-row">
              <button
                type="button"
                className="sign-toggle-btn"
                aria-pressed={isNegative}
                aria-label={`Toggle negative score for Team ${idx + 1}`}
                onClick={() => toggleNegative(idx)}
              >
                +/−
              </button>
              <input
                id={inputId}
                name={`team_${idx}_score`}
                type="text"
                inputMode="numeric"
                pattern="-?\d+"
                required
                placeholder="e.g. 5200 or -200"
                className="input input-score"
                value={rawValues[idx]}
                onChange={(e) => {
                  const clean = e.target.value.replace(/[^0-9-]/g, '');
                  // Keep at most one leading minus sign
                  const normalized = clean.startsWith('-')
                    ? `-${clean.slice(1).replace(/-/g, '')}`
                    : clean.replace(/-/g, '');
                  setRawValues((prev) => {
                    const next = prev.slice();
                    next[idx] = normalized;
                    return next;
                  });
                  setError(null);
                }}
              />
            </div>
          </div>
        );
      })}

      {previewText && (
        <div
          className={`alert ${previewIsTie ? 'alert-warn' : 'alert-info'}`}
          role="status"
        >
          {previewIsTie ? (
            <AlertTriangle size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
          ) : (
            <CheckCircle2 size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
          )}
          <span>{previewText}</span>
        </div>
      )}

      {error && (
        <div className="alert alert-error" role="alert">
          <AlertTriangle size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
          <span>{error}</span>
        </div>
      )}

      <div className="row-wrap" style={{ justifyContent: 'flex-end' }}>
        {onCancel && (
          <button type="button" className="btn btn-secondary" onClick={onCancel}>
            Cancel
          </button>
        )}
        <button type="submit" className="btn btn-primary" disabled={submitting}>
          {submitting ? 'Saving...' : submitLabel}
        </button>
      </div>
    </form>
  );
}
