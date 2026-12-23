import { PROGRAM_LIMITS } from '@topgym/shared';
import i18n from '../../i18n';
import type { Draft } from './draft';

const LETTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
const DAY_NAMES = () => LETTERS.map((letter) => i18n.t('editor.dayName', { letter }));

export const firstDayName = (): string => DAY_NAMES()[0];

const isFree = (draft: Draft) => (name: string) => !draft.plannedWorkouts.some((planned) => planned.name === name);

/** "Day A", then "Day B" and so on. A program has fewer planned workouts than there are letters. */
export const nextDayName = (draft: Draft): string => DAY_NAMES().find(isFree(draft))!;

/** For a copy: "Push" gives "Push 2", and "Day A" the next day. */
export function copyName(draft: Draft, name: string): string {
  if (DAY_NAMES().includes(name)) return nextDayName(draft);
  // With room for the number.
  const base = name.replace(/ \d+$/, '').slice(0, PROGRAM_LIMITS.nameLength.max - 4).trim();
  for (let number = 2; ; number += 1) {
    if (isFree(draft)(`${base} ${number}`)) return `${base} ${number}`;
  }
}

/** "Push, Pull and Legs" */
export const listNames = (names: string[]): string => new Intl.ListFormat(i18n.language).format(names);
