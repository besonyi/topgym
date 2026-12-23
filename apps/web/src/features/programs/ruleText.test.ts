import type { SetRule, TargetValues } from '@topgym/shared';
import { ASSISTED_DIP, EXERCISES, exercise, PULL_UP, reps } from '../../test/fixtures';
import { ruleText } from './ruleText';

const [bench, plank] = EXERCISES;
const pushUp = exercise('push-up', 'Push-Up', { measure: 'bodyweight_reps' });
const text = (values: TargetValues, facts = bench, rule: SetRule = 'reps_then_weight', stepG = 2500) =>
  ruleText({ rule, stepG, values }, facts);

describe('ruleText', () => {
  it.each([
    ['adds reps, then weight', text(reps(3, 8, 12, 60_000)), 'Do 12 reps in all 3 sets: next time 2.5 kg more, from 8 reps again.'],
    ['does so without a weight yet', text(reps(3, 8, 12, null)), 'Do 12 reps in all 3 sets: next time 2.5 kg more, from 8 reps again.'],
    ['adds weight every time', text(reps(5, 5, 5, 80_000), bench, 'weight_every_time', 5000), 'Do 5 reps in all 5 sets: next time 5 kg more.'],
    ['needs no "all sets" for one', text(reps(1, 1, 1, 80_000), bench, 'weight_every_time'), 'Do 1 rep: next time 2.5 kg more.'],
    ['adds weight to a bodyweight exercise', text(reps(3, 5, 8, null), PULL_UP), 'Do 8 reps in all 3 sets: next time 2.5 kg more, from 5 reps again.'],
    ['adds only reps with a step of 0', text(reps(3, 5, 8, null), PULL_UP, 'reps_then_weight', 0), 'Do 8 reps in all 3 sets: next time 6–9 reps.'],
    ['adds only reps where there is no weight', text(reps(3, 10, 10, null), pushUp), 'Do 10 reps in all 3 sets: next time 11 reps.'],
    ['takes help away', text(reps(3, 8, 12, 20_000), ASSISTED_DIP), 'Do 12 reps in all 3 sets: next time 2.5 kg less help, from 8 reps again.'],
    ['takes help away that is not chosen yet', text(reps(3, 8, 8, null), ASSISTED_DIP), 'Do 8 reps in all 3 sets: next time 2.5 kg less help.'],
    ['adds reps once there is no help', text(reps(3, 8, 12, 0), ASSISTED_DIP), 'Do 12 reps in all 3 sets: next time 9–13 reps.'],
    ['adds seconds to a hold', text({ kind: 'hold', sets: 3, seconds: 30, weightG: null }, plank), 'Hold 30 s in all 3 sets: next time 35 s.'],
  ])('%s', (_name, said, expected) => expect(said).toBe(expected));
});
