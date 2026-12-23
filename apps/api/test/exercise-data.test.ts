import { readFileSync } from 'node:fs';
import { MEASURES, type ExerciseFacts } from '@topgym/shared';
import { overlayGaps, toDataFile } from '../src/exercises/build-data';

const read = (name: string) => readFileSync(new URL(`../data/${name}`, import.meta.url), 'utf8');

const movekitText = read('movekit.json');
const movekit = JSON.parse(movekitText) as { exercises: Array<{ slug: string; equipment: string[] }> };
const overlay = JSON.parse(read('overlay.json')) as Record<string, ExerciseFacts>;

const slugsWhere = (matches: (facts: ExerciseFacts, slug: string) => boolean) =>
  Object.entries(overlay)
    .filter(([slug, facts]) => matches(facts, slug))
    .map(([slug]) => slug);

describe('exercise data files', () => {
  it('hold the same 711 slugs', () => {
    const slugs = movekit.exercises.map((exercise) => exercise.slug);
    expect(new Set(slugs).size).toBe(711);
    expect(Object.keys(overlay).sort()).toEqual([...slugs].sort());
    expect(slugs).toHaveLength(711);
  });

  it('contain no link to MoveKit media', () => {
    expect(movekitText).not.toContain('previews.movekit.com');
    expect(movekitText).not.toMatch(/"(preview|poster|url)":/);
    expect(movekitText).not.toMatch(/\.(mp4|webp|webm|gif|jpe?g|png)/i);
  });

  it('carry the credit the licence asks for', () => {
    expect(movekitText).toContain('Exercise data by MoveKit (https://movekit.com), CC BY 4.0.');
  });
});

describe('overlay', () => {
  it('gives every exercise a valid measure and two flags, and nothing else', () => {
    for (const [slug, facts] of Object.entries(overlay)) {
      expect(MEASURES, slug).toContain(facts.measure);
      expect(facts, slug).toEqual({
        measure: facts.measure,
        takesAddedWeight: expect.any(Boolean),
        weightIsAssistance: expect.any(Boolean),
      });
    }
  });

  it.each<[string, Partial<ExerciseFacts>]>([
    ['barbell-bench-press', { measure: 'weight_reps' }],
    ['hang-clean', { measure: 'weight_reps' }], // MoveKit calls it static
    ['pull-ups', { measure: 'bodyweight_reps', takesAddedWeight: true }],
    ['parralel-bar-dips', { measure: 'bodyweight_reps', takesAddedWeight: true }],
    ['push-up', { measure: 'bodyweight_reps', takesAddedWeight: true }],
    ['wide-push-up', { measure: 'bodyweight_reps', takesAddedWeight: true }],
    ['incline-push-up', { measure: 'bodyweight_reps', takesAddedWeight: false }], // rarely loaded
    ['l-sit-pull-up', { measure: 'bodyweight_reps', takesAddedWeight: false }],
    ['band-row', { measure: 'bodyweight_reps', takesAddedWeight: false }],
    ['band-assisted-pull-up', { measure: 'bodyweight_reps', takesAddedWeight: false, weightIsAssistance: false }],
    ['suspension-row', { measure: 'bodyweight_reps', takesAddedWeight: false }],
    ['suspension-feet-elevated-push-up', { measure: 'bodyweight_reps', takesAddedWeight: false }],
    ['machine-assisted-pull-up', { measure: 'weight_reps', weightIsAssistance: true }],
    ['assisted-dip-machine', { measure: 'weight_reps', weightIsAssistance: true }],
    ['foot-assisted-pull-up', { measure: 'bodyweight_reps', weightIsAssistance: false }],
    ['inverted-row', { measure: 'bodyweight_reps', takesAddedWeight: true }], // the barbell is only hung from
    ['barbell-spinal-jefferson-curl', { measure: 'weight_reps' }], // MoveKit calls it a stretch
    ['front-plank', { measure: 'duration' }],
    ['dumbbell-side-plank', { measure: 'duration', takesAddedWeight: true }],
    ['single-leg-balance', { measure: 'duration' }],
    ['dead-hang', { measure: 'duration' }],
    ['dumbbell-farmer-carry', { measure: 'duration', takesAddedWeight: true }], // MoveKit calls it static
    ['jump-rope', { measure: 'duration' }],
    ['burpee', { measure: 'bodyweight_reps' }],
    ['mountain-climber', { measure: 'bodyweight_reps' }],
    ['treadmill-run', { measure: 'distance_time' }],
    ['rowing-machine-steady-state', { measure: 'distance_time' }],
  ])('%s is %o', (slug, facts) => {
    expect(overlay[slug]).toMatchObject(facts);
  });

  it('marks only the two assisted machines as assistance', () => {
    expect(slugsWhere((facts) => facts.weightIsAssistance)).toEqual([
      'assisted-dip-machine',
      'machine-assisted-pull-up',
    ]);
  });

  it('adds weight only to exercises that can be done without it', () => {
    expect(
      slugsWhere(
        (facts) => facts.takesAddedWeight && (facts.measure === 'weight_reps' || facts.measure === 'distance_time'),
      ),
    ).toEqual([]);
  });

  it('never adds weight to band and suspension exercises', () => {
    const resisted = new Set(
      movekit.exercises
        .filter(({ equipment }) => equipment.includes('Band') || equipment.includes('Suspension Straps'))
        .map(({ slug }) => slug),
    );
    expect(resisted.size).toBeGreaterThan(0);
    expect(slugsWhere((facts, slug) => facts.takesAddedWeight && resisted.has(slug))).toEqual([]);
  });
});

describe('building movekit.json', () => {
  const exercise = {
    id: '1',
    slug: 'moon-step',
    name: 'Moon Step',
    aliases: ['Lunar Step'],
    primaryMuscles: ['Core'],
    secondaryMuscles: [],
    equipment: ['Bodyweight'],
    implementsNeeded: null,
    movementPattern: ['Core'],
    difficulty: 'beginner',
    durationSeconds: 8,
    packs: ['Complete Pack'],
    met: 3,
    mechanic: null,
    forceType: 'static',
    isUnilateral: false,
  };
  const links = {
    url: 'https://example.com/exercises/moon-step',
    poster: 'https://media.example.com/moon-step/poster.webp',
    preview: 'https://media.example.com/moon-step/video.mp4',
  };

  it('drops the links and keeps the rest, one exercise per line', () => {
    const text = toDataFile({ count: 1, about: 'on media.example.com', exercises: [{ ...exercise, ...links }] });
    expect(JSON.parse(text).exercises).toEqual([exercise]);
    expect(text).not.toContain('example.com');
    expect(text.split('\n').filter((line) => line.includes('"slug"'))).toHaveLength(1);
  });

  it('refuses a field it does not know, which could be another link', () => {
    expect(() => toDataFile({ count: 1, exercises: [{ ...exercise, ...links, thumbnail: links.poster }] })).toThrow();
  });

  it('refuses a list that is not complete', () => {
    expect(() => toDataFile({ count: 2, exercises: [{ ...exercise, ...links }] })).toThrow(/2/);
  });

  it('says which exercises the overlay lacks and which it has too many of', () => {
    expect(overlayGaps(['moon-step', 'sun-step'], { 'sun-step': {}, 'old-step': {} })).toEqual({
      missing: ['moon-step'],
      unknown: ['old-step'],
    });
  });
});
