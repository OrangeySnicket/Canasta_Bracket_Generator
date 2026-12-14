import {
  generateTournamentSchedule,
  type BracketGenerationOptions,
} from './bracketGenerator';
import type { SecretSchedule } from '../types/tournament';

let nextRequestId = 1;

/**
 * Runs bracket generation in a Web Worker so mobile browser UIs remain responsive,
 * falling back to synchronous execution if Web Workers are unavailable.
 */
export function generateTournamentScheduleAsync(
  options: BracketGenerationOptions,
): Promise<SecretSchedule> {
  if (typeof Worker === 'undefined') {
    return Promise.resolve(generateTournamentSchedule(options));
  }

  return new Promise<SecretSchedule>((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('./bracketWorker.ts', import.meta.url), {
        type: 'module',
      });
    } catch {
      resolve(generateTournamentSchedule(options));
      return;
    }

    const id = nextRequestId++;
    const timeout = window.setTimeout(() => {
      worker.terminate();
      // Fallback safely instead of hanging forever
      try {
        resolve(generateTournamentSchedule({ ...options, timeBudgetMs: 180 }));
      } catch (err) {
        reject(err);
      }
    }, 3000);

    worker.onmessage = (
      event: MessageEvent<{ id: number; schedule?: SecretSchedule; error?: string }>,
    ) => {
      if (event.data.id !== id) return;
      window.clearTimeout(timeout);
      worker.terminate();
      if (event.data.error || !event.data.schedule) {
        reject(new Error(event.data.error ?? 'Bracket generation failed.'));
      } else {
        resolve(event.data.schedule);
      }
    };

    worker.onerror = () => {
      window.clearTimeout(timeout);
      worker.terminate();
      try {
        resolve(generateTournamentSchedule(options));
      } catch (err) {
        reject(err);
      }
    };

    worker.postMessage({ id, options });
  });
}
