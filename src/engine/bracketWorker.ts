import {
  generateTournamentSchedule,
  type BracketGenerationOptions,
} from './bracketGenerator';
import type { SecretSchedule } from '../types/tournament';

interface WorkerRequest {
  id: number;
  options: BracketGenerationOptions;
}

interface WorkerResponse {
  id: number;
  schedule?: SecretSchedule;
  error?: string;
}

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const { id, options } = event.data;
  try {
    const schedule = generateTournamentSchedule(options);
    const response: WorkerResponse = { id, schedule };
    self.postMessage(response);
  } catch (err) {
    const response: WorkerResponse = {
      id,
      error: err instanceof Error ? err.message : 'Failed to generate bracket schedule.',
    };
    self.postMessage(response);
  }
};
