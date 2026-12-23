import { ASSISTED_DIP, EXERCISES, exercise, PULL_UP, reps } from '../../test/fixtures';
import { formOf, readForm, type BlockForm } from './blockForm';
import { newBlock, newDraft, type DraftBlock } from './draft';

const [bench, plank] = EXERCISES;
const pushUp = exercise('push-up', 'Push-Up', { measure: 'bodyweight_reps' });
const blockOf = (facts = bench, more: Partial<DraftBlock> = {}) => ({ ...newBlock(newDraft('Day A'), facts), ...more });
const read = (typed: Partial<BlockForm>, block = blockOf(), facts = bench) =>
  readForm({ ...formOf(block, facts), ...typed }, block, facts);

describe('the fields of a block', () => {
  it.each([bench, plank, PULL_UP, pushUp, ASSISTED_DIP])('give back what they were filled with: $nameEn', (facts) => {
    const block = blockOf(facts);
    expect(readForm(formOf(block, facts), block, facts)).toEqual({ block });
  });

  it('keep the weight in grams, typed with a comma or a dot', () => {
    expect(read({ weight: '62,5', step: '1.25' }).block).toMatchObject({ stepG: 1250, values: { weightG: 62_500 } });
    expect(read({ weight: ' ' }).block?.values.weightG).toBeNull();
    expect(read({ weight: '0' }).block?.values.weightG).toBe(0);
  });

  it('have one number of reps when weight is added every time', () => {
    expect(read({ rule: 'weight_every_time', low: '5', high: 'x' }).block?.values).toEqual(reps(3, 5, 5, null));
  });

  it('have no step with reps only', () => {
    expect(read({ repsOnly: true, step: 'x' }, blockOf(PULL_UP), PULL_UP).block?.stepG).toBe(0);
  });

  it.each<[Partial<BlockForm>, string, string]>([
    [{ sets: '0' }, 'sets', 'Enter a whole number from 1 to 20.'],
    [{ sets: '21' }, 'sets', 'Enter a whole number from 1 to 20.'],
    [{ sets: '2,5' }, 'sets', 'Enter a whole number from 1 to 20.'],
    [{ low: '' }, 'low', 'Enter a whole number from 1 to 100.'],
    [{ high: '101' }, 'high', 'Enter a whole number from 1 to 100.'],
    [{ low: '10', high: '8' }, 'high', 'Cannot be less than “Reps from”.'],
    [{ weight: '1000,5' }, 'weight', 'Enter 0 to 1000 kg, or leave it empty.'],
    [{ weight: 'heavy' }, 'weight', 'Enter 0 to 1000 kg, or leave it empty.'],
    [{ step: '0' }, 'step', 'Enter more than 0, up to 50 kg.'],
    [{ step: '' }, 'step', 'Enter more than 0, up to 50 kg.'],
    [{ step: '51' }, 'step', 'Enter more than 0, up to 50 kg.'],
    [{ rest: '601' }, 'rest', 'Enter a whole number from 0 to 600.'],
  ])('refuse %o', (typed, field, text) => {
    expect(read(typed)).toEqual({ errors: { [field]: text } });
  });

  it('refuse a hold that is too short or too long', () => {
    for (const seconds of ['4', '3601']) {
      expect(read({ seconds }, blockOf(plank), plank).errors).toEqual({ seconds: 'Enter a whole number from 5 to 3600.' });
    }
  });

  it('take a number past its limit only if the saved program has it, whatever the block has now', () => {
    const known = [reps(3, 99, 103, 1_002_500)];
    const typed = { low: '99', high: '103', weight: '1002,5' };
    const readKnown = (more: Partial<BlockForm>) => {
      const block = blockOf();
      return readForm({ ...formOf(block, bench), ...typed, ...more }, block, bench, known);
    };
    expect(readKnown({}).block?.values).toEqual(known[0]);
    expect(readKnown({ high: '104' }).errors).toHaveProperty('high');
    expect(read(typed).errors).toEqual({
      high: 'Enter a whole number from 1 to 100.',
      weight: 'Enter 0 to 1000 kg, or leave it empty.',
    });
  });
});
