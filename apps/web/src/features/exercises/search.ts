import type { ExerciseSummary } from '@topgym/shared';

export interface ExerciseFilter {
  text: string;
  /** Null for any. */
  muscle: string | null;
  equipment: string | null;
}

/** An exercise that a program or a workout can have; those measured by distance come in phase 2. */
export const isOffered = ({ measure }: ExerciseSummary): boolean => measure !== 'distance_time';

/** Letters without accents and capitals, words apart by one space. */
const plain = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** One name of an exercise, ready to be compared. */
interface Phrase {
  text: string;
  /** Its words, and each two that follow each other as one: "pullup" is found in "pull up". */
  words: string[];
}

function phraseOf(name: string): Phrase {
  const text = plain(name);
  const words = text.split(' ');
  return { text, words: [...words, ...words.slice(1).map((word, at) => words[at] + word)] };
}

const phrases = new WeakMap<ExerciseSummary, { name: Phrase; others: Phrase[] }>();

function phrasesOf(exercise: ExerciseSummary) {
  let known = phrases.get(exercise);
  if (!known) {
    const { nameEn, nameRo, aliases } = exercise;
    known = { name: phraseOf(nameEn), others: [...(nameRo ? [nameRo] : []), ...aliases].map(phraseOf) };
    phrases.set(exercise, known);
  }
  return known;
}

/** How well an exercise fits what was typed, 0 being best; null if it does not. */
function rank(exercise: ExerciseSummary, text: string, tokens: string[]): number | null {
  const { name, others } = phrasesOf(exercise);
  const has = ({ words }: Phrase, all: string[]) =>
    all.every((token) => words.some((word) => word.startsWith(token)));
  const fits = (phrase: Phrase) => has(phrase, tokens) || has(phrase, [tokens.join('')]);
  if (name.text === text) return 0;
  if (others.some((other) => other.text === text)) return 1;
  if (name.text.startsWith(text)) return 2;
  if (others.some((other) => other.text.startsWith(text))) return 3;
  if (fits(name)) return 4;
  return others.some(fits) ? 5 : null;
}

/** What fits, best first; equally good ones stay in the order of the list. */
export function searchExercises(list: ExerciseSummary[], { text, muscle, equipment }: ExerciseFilter): ExerciseSummary[] {
  const filtered = list.filter(
    (exercise) =>
      isOffered(exercise) &&
      (!muscle || exercise.primaryMuscles.includes(muscle)) &&
      (!equipment || exercise.equipment.includes(equipment)),
  );
  const wanted = plain(text);
  if (!wanted) return filtered;
  // Someone looking for "curls" means "curl", too.
  const tokens = wanted.split(' ').map((word) => (word.length > 2 ? word.replace(/s$/, '') : word));
  return filtered
    .flatMap((exercise) => {
      const found = rank(exercise, wanted, tokens);
      return found === null ? [] : [{ exercise, found }];
    })
    .sort((a, b) => a.found - b.found)
    .map(({ exercise }) => exercise);
}
