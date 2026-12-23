import { createContext, use } from 'react';

/** What one tap adds to a rest, or takes off it. */
export const REST_STEP_S = 15;

export interface Rest {
  workoutId: string;
  /** A moment, not a countdown, so that it is still right after the phone was locked. */
  endsAt: number;
  /** Its end was noticed, with or without a sound. */
  isOver: boolean;
}

export const remainingSeconds = (endsAt: number, now: number): number => Math.max(0, Math.ceil((endsAt - now) / 1000));

interface RestControls {
  rest?: Rest;
  /** Replaces the rest before. */
  start: (workoutId: string, seconds: number) => void;
  /** Taking off more than is left ends it. */
  add: (seconds: number) => void;
  stop: () => void;
  /** Ends it if it is one of this workout. */
  stopFor: (workoutId: string) => void;
  /** To call on any tap: only then may a page start to make sounds. */
  wakeBell: () => void;
}

export const RestContext = createContext<RestControls | null>(null);

export function useRest(): RestControls {
  const controls = use(RestContext);
  if (!controls) throw new Error('There is no RestProvider');
  return controls;
}
