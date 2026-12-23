import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

/**
 * Run by hand, only to move to another release of MoveKit's dataset: `pnpm --filter api build-data`.
 * It downloads the list and writes `data/movekit.json`. `data/overlay.json` is kept by hand; this
 * script only says where the two differ.
 */
const RELEASE = 'v1.0.20261222';
const SOURCE = `https://raw.githubusercontent.com/movekit-dev/exercise-database/${RELEASE}/data/exercises.json`;

const dataFile = (name: string) => fileURLToPath(new URL(`../../data/${name}`, import.meta.url));

const words = z.array(z.string().min(1));

/** Strict, so that a new field, which could hold another link to MoveKit's media, stops the build. */
const downloadedExercise = z.strictObject({
  id: z.string(),
  slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  name: z.string().min(1),
  aliases: words,
  primaryMuscles: words.min(1),
  secondaryMuscles: words,
  equipment: words.min(1),
  implementsNeeded: z.number().nullable(),
  movementPattern: words,
  difficulty: z.string(),
  durationSeconds: z.number(),
  packs: words,
  url: z.string(),
  poster: z.string(),
  preview: z.string(),
  met: z.number().nullable(),
  mechanic: z.string().nullable(),
  forceType: z.string(),
  isUnilateral: z.boolean(),
});

const downloadedList = z.object({ count: z.number(), exercises: z.array(downloadedExercise) });

/** The text of movekit.json: the downloaded list without its links, one exercise per line. */
export function toDataFile(downloaded: unknown): string {
  const { count, exercises } = downloadedList.parse(downloaded);
  if (count !== exercises.length) {
    throw new Error(`The list says it has ${count} exercises but has ${exercises.length}`);
  }
  const lines = exercises.map(({ url: _url, poster: _poster, preview: _preview, ...kept }) => JSON.stringify(kept));
  return `{
"credit": "Exercise data by MoveKit (https://movekit.com), CC BY 4.0.",
"license": "https://creativecommons.org/licenses/by/4.0/",
"release": ${JSON.stringify(RELEASE)},
"changes": "Links to MoveKit's pages, posters and previews removed.",
"exercises": [
${lines.join(',\n')}
]
}
`;
}

/** Exercises the overlay lacks, and those it has that are not in the list. */
export function overlayGaps(slugs: string[], overlay: object): { missing: string[]; unknown: string[] } {
  const listed = new Set(slugs);
  return {
    missing: slugs.filter((slug) => !Object.hasOwn(overlay, slug)),
    unknown: Object.keys(overlay).filter((slug) => !listed.has(slug)),
  };
}

async function buildData(): Promise<void> {
  const response = await fetch(SOURCE);
  if (!response.ok) throw new Error(`${SOURCE} answered ${response.status}`);
  const text = toDataFile(await response.json());
  writeFileSync(dataFile('movekit.json'), text);

  const slugs = (JSON.parse(text) as { exercises: Array<{ slug: string }> }).exercises.map(({ slug }) => slug);
  const { missing, unknown } = overlayGaps(slugs, JSON.parse(readFileSync(dataFile('overlay.json'), 'utf8')));
  console.log(`Wrote ${slugs.length} exercises.`);
  if (missing.length > 0) console.log(`Add these to overlay.json: ${missing.join(', ')}`);
  if (unknown.length > 0) console.log(`In overlay.json but no longer in the list: ${unknown.join(', ')}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await buildData();
