import { EXERCISES, exercise, PULL_UP, RIDE } from '../../test/fixtures';
import { searchExercises } from './search';

const [bench, plank] = EXERCISES;
const inclineBench = exercise('barbell-incline-bench-press', 'Barbell Incline Bench Press', {
  aliases: ['Incline BB Bench Press'],
  primaryMuscles: ['Chest'],
  equipment: ['Barbell', 'Bench'],
});
const benchDips = exercise('bench-dips', 'Bench Dips', { primaryMuscles: ['Triceps'], equipment: ['Bench'] });
const benchPull = exercise('bench-pull', 'Bench Pull', { nameRo: 'Ramat la bancă înclinată', primaryMuscles: ['Back'] });
const LIST = [benchDips, benchPull, inclineBench, bench, plank, PULL_UP, RIDE];

const find = (text: string, more: { muscle?: string; equipment?: string } = {}) =>
  searchExercises(LIST, { text, muscle: null, equipment: null, ...more });

describe('searchExercises', () => {
  it.each(['bb bench', 'flat bench press', 'bench press', 'BENCH  press ', 'barbell bench press'])(
    'finds Barbell Bench Press first with "%s"',
    (text) => expect(find(text)[0]).toBe(bench),
  );

  it('finds words in any order, by how they begin', () => {
    expect(find('press incl')).toEqual([inclineBench]);
  });

  it.each(['ramat la banca', 'RAMAT înclinată', 'inclinata'])('does not mind accents or capitals: "%s"', (text) => {
    expect(find(text)).toEqual([benchPull]);
  });

  it.each(['pull-up', 'pull up', 'pullup', 'Pull-Ups', 'pullups'])('finds Pull-Up with "%s"', (text) => {
    expect(find(text)).toEqual([PULL_UP]);
  });

  it('puts an exact name before the names that only contain it', () => {
    const press = exercise('press', 'Press');
    expect(searchExercises([bench, press], { text: 'press', muscle: null, equipment: null })).toEqual([press, bench]);
    // Then names that begin with it.
    expect(find('bench').slice(0, 2)).toEqual([benchDips, benchPull]);
  });

  it('never has an exercise measured by distance and time', () => {
    expect(find('')).toEqual(LIST.filter((one) => one !== RIDE));
    expect(find('ride')).toEqual([]);
    expect(find('', { equipment: 'Bicycle' })).toEqual([]);
  });

  it('keeps to the muscle and the equipment', () => {
    expect(find('', { muscle: 'Chest' })).toEqual([inclineBench, bench]);
    expect(find('', { equipment: 'Bench' })).toEqual([benchDips, inclineBench, bench]);
    expect(find('bench', { muscle: 'Triceps', equipment: 'Bench' })).toEqual([benchDips]);
    expect(find('plank', { muscle: 'Chest' })).toEqual([]);
  });
});
